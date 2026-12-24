"""Importación CSV/Excel con pandas: detección de columnas, validación fila a fila y
detección de duplicados (FR-023..FR-026). Nunca hay carga parcial silenciosa: el
preview reporta filas inválidas y duplicados; el commit inserta solo lo confirmado.
"""
from __future__ import annotations

import io
import re
import sqlite3
from datetime import date as _date
from typing import Optional

from .. import config
from ..money import MoneyError, parse_to_minor
from ..repositories import transactions as tx_repo
from ..text import normalize

_DATE_HINTS = ["fecha", "date", "dia", "día"]
_DESC_HINTS = ["descripcion", "descripción", "description", "detalle", "concepto", "comercio"]
_AMOUNT_HINTS = ["monto", "amount", "valor", "importe", "cantidad", "total"]
_TYPE_HINTS = ["tipo", "type", "naturaleza"]

# Valores reconocidos en la columna de tipo (sin tildes y en minúsculas).
_INCOME_VALUES = {"ingreso", "ingresos", "income", "credito", "abono", "deposito", "consignacion", "c", "cr"}
_EXPENSE_VALUES = {"gasto", "gastos", "expense", "egreso", "debito", "cargo", "retiro", "compra", "d", "db"}


class ImportFormatError(Exception):
    """Archivo no soportado o corrupto."""


def _read_csv(pd, content: bytes):
    """Lee un CSV como texto: si pandas adivina los tipos, "45.000" se vuelve 45.0."""
    # Excel en español guarda en Windows-1252 y separa con punto y coma.
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            text = content.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    header = next((line for line in text.splitlines() if line.strip()), "")
    sep = max([",", ";", "\t"], key=header.count)
    df = pd.read_csv(io.StringIO(text), sep=sep, dtype=str, keep_default_na=False)
    if not isinstance(df.index, pd.RangeIndex):
        # Sobran columnas (p. ej. "45,50" sin comillas en un CSV separado por comas).
        raise ImportFormatError(
            "Hay filas con más columnas que el encabezado. Si usas coma decimal, "
            "separa las columnas con punto y coma."
        )
    return df


def _read_dataframe(filename: str, content: bytes):
    try:
        import pandas as pd
    except Exception as exc:  # pragma: no cover
        raise ImportFormatError("Dependencia de importación no disponible.") from exc

    name = (filename or "").lower()
    try:
        if name.endswith(".csv"):
            return _read_csv(pd, content)
        if name.endswith(".xlsx"):
            # dtype=object respeta cada celda: el texto sigue texto y el número, número.
            return pd.read_excel(io.BytesIO(content), dtype=object, keep_default_na=False)
    except ImportFormatError:
        raise
    except Exception as exc:
        raise ImportFormatError("El archivo está corrupto o no se pudo leer.") from exc
    raise ImportFormatError("Formato no soportado (usa CSV o Excel .xlsx).")


def _match_column(columns: list[str], hints: list[str]) -> Optional[str]:
    lowered = {c: str(c).strip().lower() for c in columns}
    for col, low in lowered.items():
        if low in hints:
            return col
    for col, low in lowered.items():
        if any(h in low for h in hints):
            return col
    return None


def _normalize_date(value) -> Optional[str]:
    text = str(value).strip()
    if not text or text.lower() in {"nan", "nat", "none"}:
        return None
    # ISO directo
    try:
        return _date.fromisoformat(text[:10]).isoformat()
    except ValueError:
        pass
    # dd/mm/yyyy o dd-mm-yyyy
    for sep in ("/", "-"):
        parts = text.split(sep)
        if len(parts) == 3:
            try:
                d, m, y = (int(p) for p in parts)
                if y < 100:
                    y += 2000
                return _date(y, m, d).isoformat()
            except ValueError:
                continue
    return None


def _split_sign(value) -> tuple[bool, object]:
    """Separa el signo del monto: "-45.000", "45.000-" y "(45.000)" son negativos."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value < 0, abs(value)
    text = str(value).strip().replace("\u2212", "-")
    if not re.search(r"\d", text):  # vacío o solo un guion: lo rechaza parse_to_minor
        return False, text
    if re.fullmatch(r"[^\d(]*\([^)]*\d[^)]*\)\D*", text):
        return True, text
    match = re.fullmatch(r"([^\d-]*)-(.*)|(.*\d[^\d-]*)-", text)
    if match is None:
        return False, text
    return True, (match.group(1) or "") + (match.group(2) or "") + (match.group(3) or "")


def _type_from_value(value) -> Optional[str]:
    """Traduce el valor de la columna de tipo; None si no se reconoce."""
    text = normalize(str(value))
    if text in _INCOME_VALUES:
        return "income"
    if text in _EXPENSE_VALUES:
        return "expense"
    return None


def preview(conn: sqlite3.Connection, filename: str, content: bytes) -> dict:
    """Analiza el archivo y produce el preview (sin insertar nada)."""
    df = _read_dataframe(filename, content)
    columns = [str(c) for c in df.columns]
    df.columns = columns

    mapping = {
        "date": _match_column(columns, _DATE_HINTS),
        "description": _match_column(columns, _DESC_HINTS),
        "amount": _match_column(columns, _AMOUNT_HINTS),
        "type": _match_column(columns, _TYPE_HINTS),
    }

    valid_rows: list[dict] = []
    invalid_rows: list[dict] = []
    possible_duplicates: list[dict] = []

    if not mapping["date"] or not mapping["amount"]:
        # Sin columnas mínimas no se puede construir ninguna fila válida.
        return {
            "columns": columns,
            "proposed_mapping": mapping,
            "valid_rows": [],
            "invalid_rows": [
                {"row_index": -1, "reason": "No se detectaron columnas de fecha y monto."}
            ],
            "possible_duplicates": [],
        }

    signed = [_split_sign(value) for value in df[mapping["amount"]]]
    # Solo si el archivo trae negativos el signo distingue ingresos de gastos. Si todo
    # es positivo se asume gasto y el usuario puede cambiarlo en la vista previa.
    has_negatives = any(negative for negative, _ in signed)

    for row_index, (_, raw) in enumerate(df.iterrows()):
        negative, amount = signed[row_index]
        date_iso = _normalize_date(raw[mapping["date"]])
        if date_iso is None:
            invalid_rows.append({"row_index": row_index, "reason": "Fecha inválida o vacía."})
            continue
        try:
            amount_minor = parse_to_minor(amount, config.DEFAULT_CURRENCY)
        except MoneyError as exc:
            invalid_rows.append({"row_index": row_index, "reason": str(exc)})
            continue

        description = None
        if mapping["description"]:
            d = str(raw[mapping["description"]]).strip()
            description = d if d and d.lower() not in {"nan", "none"} else None

        tx_type = _type_from_value(raw[mapping["type"]]) if mapping["type"] else None
        if tx_type is None:
            tx_type = "income" if has_negatives and not negative else "expense"

        row = {
            "row_index": row_index,
            "type": tx_type,
            "amount_minor": amount_minor,
            "currency": config.DEFAULT_CURRENCY,
            "date": date_iso,
            "description": description,
            "category_id": None,
        }
        dup_id = tx_repo.find_exact_duplicate(
            conn,
            type=tx_type,
            date=date_iso,
            amount_minor=amount_minor,
            description=description,
        )
        if dup_id is not None:
            possible_duplicates.append(
                {"row_index": row_index, "existing_transaction_id": dup_id}
            )
        valid_rows.append(row)

    return {
        "columns": columns,
        "proposed_mapping": mapping,
        "valid_rows": valid_rows,
        "invalid_rows": invalid_rows,
        "possible_duplicates": possible_duplicates,
    }
