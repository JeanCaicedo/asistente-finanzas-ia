"""Tests del importador: mapeo, filas inválidas, duplicados, archivo corrupto."""
from __future__ import annotations

import io
from datetime import datetime

import openpyxl
import pytest

from app.repositories import transactions as tx_repo
from app.services import importer

_CSV = (
    "fecha,descripcion,monto\n"
    "2026-07-01,Mercado supermercado,50000\n"
    "2026-07-02,Uber al trabajo,15000\n"
    "no-fecha,Fila mala,abc\n"          # inválida: fecha y monto
    "2026-07-03,Sin monto,\n"           # inválida: monto vacío
)


def test_mapping_and_valid_rows(conn):
    preview = importer.preview(conn, "movimientos.csv", _CSV.encode("utf-8"))
    assert preview["proposed_mapping"]["date"] == "fecha"
    assert preview["proposed_mapping"]["amount"] == "monto"
    assert preview["proposed_mapping"]["description"] == "descripcion"
    assert len(preview["valid_rows"]) == 2
    assert preview["valid_rows"][0]["amount_minor"] == 5000000  # 50000 * 100


def test_invalid_rows_reported(conn):
    preview = importer.preview(conn, "movimientos.csv", _CSV.encode("utf-8"))
    assert len(preview["invalid_rows"]) == 2
    idxs = {r["row_index"] for r in preview["invalid_rows"]}
    assert idxs == {2, 3}


def test_duplicate_detection(conn):
    # Inserta una transacción que coincide exactamente con la primera fila del CSV.
    tx_repo.create(
        conn, type="expense", amount_minor=5000000, currency="COP",
        date="2026-07-01", description="Mercado supermercado",
        category_id=None, category_status="uncategorized", ai_confidence=None,
    )
    preview = importer.preview(conn, "movimientos.csv", _CSV.encode("utf-8"))
    assert len(preview["possible_duplicates"]) == 1
    assert preview["possible_duplicates"][0]["row_index"] == 0


def test_corrupt_file_rejected(conn):
    with pytest.raises(importer.ImportFormatError):
        importer.preview(conn, "archivo.xlsx", b"esto no es un excel valido")


def test_unsupported_extension(conn):
    with pytest.raises(importer.ImportFormatError):
        importer.preview(conn, "archivo.txt", b"cualquier cosa")


def test_dd_mm_yyyy_dates(conn):
    csv = "fecha,descripcion,monto\n01/07/2026,Cine,20000\n"
    preview = importer.preview(conn, "f.csv", csv.encode("utf-8"))
    assert preview["valid_rows"][0]["date"] == "2026-07-01"


# --- Montos en formato colombiano y CSV de Excel en español ---
def _preview(conn, csv: str, encoding: str = "utf-8") -> dict:
    return importer.preview(conn, "f.csv", csv.encode(encoding))


def test_column_with_only_thousands_is_not_read_as_float(conn):
    # Con "45.000" en todas las filas pandas convertía la columna a 45.0.
    preview = _preview(conn, "fecha,descripcion,monto\n2026-07-01,Mercado,45.000\n")
    assert preview["valid_rows"][0]["amount_minor"] == 4500000


def test_thousands_separator_is_not_a_decimal(conn):
    preview = _preview(
        conn, "fecha,descripcion,monto\n2026-07-01,Mercado,45.000\n2026-07-02,Arriendo,1.234.567\n"
    )
    assert [r["amount_minor"] for r in preview["valid_rows"]] == [4500000, 123456700]


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "cp1252"])
def test_spanish_excel_csv(conn, encoding):
    preview = _preview(
        conn, "Fecha;Descripción;Monto\n01/07/2026;Café;45,50\n02/07/2026;Peña;1.234.567,89\n", encoding
    )
    assert preview["invalid_rows"] == []
    assert [r["description"] for r in preview["valid_rows"]] == ["Café", "Peña"]
    assert [r["amount_minor"] for r in preview["valid_rows"]] == [4550, 123456789]


def test_unquoted_decimal_comma_is_rejected(conn):
    # "45,50" sin comillas en un CSV con comas son dos columnas: no se adivina.
    with pytest.raises(importer.ImportFormatError):
        _preview(conn, "monto,fecha\n45,50,2026-07-01\n")


def test_excel_keeps_text_and_numeric_amounts(conn):
    book = openpyxl.Workbook()
    for row in (["Fecha", "Detalle", "Valor"], [datetime(2026, 7, 1), "Texto", "45.000"], [datetime(2026, 7, 2), "Número", 45000]):
        book.active.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    preview = importer.preview(conn, "f.xlsx", buffer.getvalue())
    assert [(r["date"], r["amount_minor"]) for r in preview["valid_rows"]] == [
        ("2026-07-01", 4500000),
        ("2026-07-02", 4500000),
    ]


# --- Ingreso o gasto ---
def _types(preview: dict) -> list[tuple[str, int]]:
    return [(r["type"], r["amount_minor"]) for r in preview["valid_rows"]]


def test_all_positive_amounts_are_expenses(conn):
    preview = _preview(conn, "fecha,monto\n2026-07-01,100\n2026-07-02,200\n")
    assert _types(preview) == [("expense", 10000), ("expense", 20000)]


def test_sign_decides_type_when_there_are_negatives(conn):
    preview = _preview(
        conn,
        "fecha;monto\n2026-07-01;-45.000\n2026-07-02;3.500.000\n2026-07-03;(1.000)\n"
        "2026-07-04;-$ 2.000\n2026-07-05;3.000-\n",
    )
    assert _types(preview) == [
        ("expense", 4500000), ("income", 350000000), ("expense", 100000),
        ("expense", 200000), ("expense", 300000),
    ]


def test_dash_as_empty_amount_is_not_a_negative(conn):
    preview = _preview(conn, "fecha,monto\n2026-07-01,-\n2026-07-02,200\n")
    assert len(preview["invalid_rows"]) == 1
    assert _types(preview) == [("expense", 20000)]


def test_type_column_wins_over_sign(conn):
    preview = _preview(
        conn, "fecha,tipo,monto\n2026-07-01,Crédito,100\n2026-07-02,Débito,200\n2026-07-03,?,300\n"
    )
    assert preview["proposed_mapping"]["type"] == "tipo"
    assert _types(preview) == [("income", 10000), ("expense", 20000), ("expense", 30000)]


def test_row_index_matches_duplicates_after_invalid_rows(conn):
    tx_repo.create(
        conn, type="expense", amount_minor=20000, currency="COP", date="2026-07-02",
        description="Cine", category_id=None, category_status="uncategorized", ai_confidence=None,
    )
    preview = _preview(
        conn, "fecha,descripcion,monto\nmala,X,1\n2026-07-01,Bus,100\n2026-07-02,Cine,200\n"
    )
    assert [r["row_index"] for r in preview["valid_rows"]] == [1, 2]
    assert [d["row_index"] for d in preview["possible_duplicates"]] == [2]


def test_same_amount_with_opposite_sign_is_not_duplicate(conn):
    tx_repo.create(
        conn, type="expense", amount_minor=10000, currency="COP", date="2026-07-01",
        description="Traslado", category_id=None, category_status="uncategorized", ai_confidence=None,
    )
    preview = _preview(
        conn, "fecha,descripcion,monto\n2026-07-01,Traslado,100\n2026-07-02,Otro,-5\n"
    )
    assert preview["possible_duplicates"] == []
