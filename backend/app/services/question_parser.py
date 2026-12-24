"""Extrae montos y periodos de un texto en español (preguntas del chat).

Regla general: ante la duda no se adivina. `detect_amount` devuelve None y el chat
pide el dato, porque evaluar 5 pesos cuando el usuario dijo "5 millones" es peor que
volver a preguntar. Todas las funciones esperan texto normalizado (`text.normalize`).
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Optional

from .. import config
from ..money import MoneyError, _parse_decimal_text, parse_to_minor

# --------------------------------------------------------------------------- #
# Periodos
# --------------------------------------------------------------------------- #
_MONTHS = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
    "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]
_MONTH_NUMBER = {name: i for i, name in enumerate(_MONTHS, start=1)} | {"setiembre": 9}

_ISO_PERIOD = re.compile(r"\b(20\d{2})[-/](0[1-9]|1[0-2])(?:[-/]\d{1,2})?\b")
_NAMED_MONTH = re.compile(
    rf"\b({'|'.join(_MONTH_NUMBER)})\b"
    r"(?:\s+(?:del?\s+)?(?:ano\s+)?(?:(20\d{2})\b|(pasado)\b))?"
)
_LAST_MONTH = re.compile(r"\b(?:mes\s+(?:pasado|anterior)|pasado\s+mes)\b")
_THIS_MONTH = re.compile(r"\b(?:este\s+mes|mes\s+actual)\b")
_OTHER_MONTH = re.compile(
    r"\b(?:mes\s+(?:antepasado|proximo|siguiente|entrante|que\s+(?:viene|entra))"
    r"|(?:antepasado|proximo|siguiente)\s+mes)\b"
)
_UNSUPPORTED_PERIOD = re.compile(
    r"\b(?:hoy|ayer|semanas?|quincenas?|meses|trimestres?|semestres?|anos?|anual|semanal|(?:19|20)\d{2})\b"
)


def detect_periods(text: str, current_month: str) -> list[str]:
    """Meses ('YYYY-MM') mencionados, sin repetir. Vacío si no se menciona ninguno."""
    year, month = int(current_month[:4]), int(current_month[5:7])
    found = [f"{m.group(1)}-{m.group(2)}" for m in _ISO_PERIOD.finditer(text)]

    for m in _NAMED_MONTH.finditer(text):
        number = _MONTH_NUMBER[m.group(1)]
        if m.group(2):
            named_year = int(m.group(2))
        elif m.group(3) and "ano" in m.group(0):  # "noviembre del año pasado"
            named_year = year - 1
        else:  # sin año: la última vez que pasó ese mes
            named_year = year if number <= month else year - 1
        found.append(f"{named_year:04d}-{number:02d}")

    if _LAST_MONTH.search(text):
        found.append(f"{year - 1:04d}-12" if month == 1 else f"{year:04d}-{month - 1:02d}")
    if _THIS_MONTH.search(text):
        found.append(current_month)
    return list(dict.fromkeys(found))


def mentions_other_month(text: str) -> bool:
    """True si pide un mes relativo que no se calcula ("el mes antepasado", "el próximo mes")."""
    return _OTHER_MONTH.search(text) is not None


def mentions_unsupported_period(text: str) -> bool:
    """True si pide una semana, un año o varios meses: el chat solo calcula por mes."""
    return _UNSUPPORTED_PERIOD.search(_NAMED_MONTH.sub(" ", _ISO_PERIOD.sub(" ", text))) is not None


# --------------------------------------------------------------------------- #
# Montos
# --------------------------------------------------------------------------- #
_NUMBER = r"\d+(?:[.,]\d+)*"
_AMOUNT = re.compile(
    r"(?<![\w.,])"
    r"(?P<sign>(?:\$|cop\b)\s*)?"
    rf"(?P<number>{_NUMBER}|(?:un|medio)(?=\s+millon\b))"
    r"(?:\s*(?P<unit>mil\s+millones|millones|millon|mil|k)\b"
    # Solo "un millón y 200 mil" es un monto: "100 mil y 200 mil" son dos.
    rf"(?:\s+y\s+(?P<half>medio)\b"
    rf"|(?:(?<=millon)|(?<=millones))\s+(?:y\s+|con\s+)?(?P<extra>{_NUMBER})\s*mil\b)?)?"
    rf"(?:\s*(?:de\s+)?(?P<currency>pesos?|{re.escape(config.DEFAULT_CURRENCY.lower())})\b)?"
)
_UNITS = {
    "k": 10**3,
    "mil": 10**3,
    "millon": 10**6,
    "millones": 10**6,
    "mil millones": 10**9,
}
_GROUPED = re.compile(r"\d{1,3}(?:[.,]\d{3})+")
_YEAR = re.compile(r"(?:19|20)\d{2}")
_DATE = re.compile(r"(?<![\d.,])\d{1,4}[-/]\d{1,2}(?:[-/]\d{1,4})?(?![.,]?\d)")
_FOREIGN_CURRENCY = re.compile(r"\b(?:dolar(?:es)?|usd|euros?|eur)\b")


@dataclass
class Amount:
    value: Decimal  # en unidades mayores (pesos)
    step: Decimal  # valor de la última cifra escrita: "1,02 millones" → 10.000
    has_unit: bool  # escrito con "mil", "millones"...
    is_money: bool  # False para números sueltos: "1 portatil", "iphone 15", "2026"
    start: int
    end: int


def find_amounts(text: str) -> tuple[list[Amount], str]:
    """Números del texto (sin fechas) y lo que queda al quitarlos."""
    text = _DATE.sub(lambda m: " " * len(m.group(0)), text)
    amounts: list[Amount] = []
    for m in _AMOUNT.finditer(text):
        raw = m.group("number")
        try:
            number = {"un": Decimal(1), "medio": Decimal("0.5")}.get(raw)
            number = _parse_decimal_text(raw) if number is None else number
            unit = _UNITS[" ".join(m.group("unit").split())] if m.group("unit") else 1
            value = number * unit
            if m.group("half"):
                value += Decimal(unit) / 2
            if m.group("extra"):
                value += _parse_decimal_text(m.group("extra")) * 1000
        except MoneyError:
            continue
        marked = bool(m.group("sign") or m.group("unit") or m.group("currency"))
        is_money = marked or bool(_GROUPED.match(raw)) or (value >= 1000 and not _YEAR.fullmatch(raw))
        step = Decimal(unit).scaleb(number.as_tuple().exponent)
        amounts.append(Amount(value, step, unit != 1, is_money, m.start(), m.end()))
    return amounts, _AMOUNT.sub(" ", text)


# Unidad que ningún número explica ("cinco millones", "un millón doscientos mil").
_LOOSE_UNIT = re.compile(r"\b(?:mil|millon|millones)\b")
# Cifra que sigue tras la unidad: "un millón doscientos", "3 millones 200".
_CONTINUES = re.compile(r"\s+(?:y\s+|con\s+)?(?:\d|\w*cient[oa]s\b|quinient[oa]s\b|cien\b|pico\b)")
# Varias unidades de algo: "2 entradas de 80 mil" no dice si 80 mil es el total.
_QUANTITY_WORD = (
    r"dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince"
    r"|dieci\w+|veinte|veinti\w+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien"
)
_SEVERAL = re.compile(
    rf"\b(?:(?:[2-9]|[1-9]\d)\s+[a-z]+|(?:{_QUANTITY_WORD})(?:\s+[a-z]+){{1,3}})"
    r"\s+(?:de|a|por)\s+$"
)
_PER_UNIT = re.compile(r"\bcada\s+un[oa]\b|\bc/u\b")
# Rango con la unidad solo al final: "entre 100 y 200 mil", "de 1 a 2 millones".
_RANGE = re.compile(rf"\b(?:entre\s+\$?{_NUMBER}\s+y|de\s+\$?{_NUMBER}\s+a)\s+$")
# Un número pequeño sin símbolo solo es monto en "gasto de 500" o "gastar 500".
_BEFORE_SMALL = re.compile(r"\b(?:de|por|gastar|gastarme|cuesta|vale)\s+$")
_AFTER_SMALL = re.compile(r"\s*(?:$|[?!.,;)]|(?:en|este|hoy)\b)")


def detect_amount(text: str) -> Optional[int]:
    """Monto del gasto por el que se pregunta, en unidades menores. None si hay duda."""
    if config.DEFAULT_CURRENCY == "COP" and _FOREIGN_CURRENCY.search(text):
        return None
    if _PER_UNIT.search(text):
        return None
    amounts, rest = find_amounts(text)
    if _LOOSE_UNIT.search(rest):
        return None

    candidates = [a for a in amounts if a.is_money]
    if any(a.has_unit and _CONTINUES.match(text, a.end) for a in candidates):
        return None
    if any(_SEVERAL.search(text[: a.start]) or _RANGE.search(text[: a.start]) for a in candidates):
        return None
    if not candidates:
        candidates = [
            a
            for a in amounts
            if a.value < 1000
            and _BEFORE_SMALL.search(text[: a.start])
            and _AFTER_SMALL.match(text, a.end)
        ]
    values = {a.value for a in candidates}
    if len(values) != 1:
        return None
    try:
        return parse_to_minor(values.pop(), config.DEFAULT_CURRENCY)
    except MoneyError:
        return None


def amounts_match(text: str, facts: str) -> bool:
    """True si todo monto de `text` está en `facts` (la redacción de la IA no inventa).

    Se admite omitir los decimales ("1.022.767") y redondear al usar "mil" o
    "millones" ("1,02 millones"), con menos de 1 % de diferencia. Los números que no
    son dinero (años, porcentajes, cantidades) se ignoran.
    """
    expected = [a.value for a in find_amounts(facts)[0] if a.is_money]
    written, rest = find_amounts(text)
    if _LOOSE_UNIT.search(rest):
        return False  # "un millón doscientos mil": no se puede comprobar
    return all(
        any(_is_same_amount(amount, value) for value in expected)
        for amount in written
        if amount.is_money
    )


def _is_same_amount(written: Amount, expected: Decimal) -> bool:
    diff = abs(written.value - expected)
    if diff == 0:
        return True
    if written.has_unit:
        return diff <= written.step / 2 and diff * 100 < expected
    return diff < written.step
