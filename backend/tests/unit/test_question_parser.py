"""Tests de la lectura de montos y periodos en las preguntas del chat."""
from __future__ import annotations

import pytest

from app.services import question_parser as qp
from app.text import normalize


@pytest.mark.parametrize(
    "question, pesos",
    [
        ("¿Me alcanza para un carro de 5 millones?", 5_000_000),
        ("¿puedo gastar 50 mil en comida?", 50_000),
        ("¿puedo comprar 1 portátil de 50.000.000?", 50_000_000),
        ("¿puedo comprar un iPhone 15 de $4.500.000?", 4_500_000),
        ("¿me alcanza para un viaje de 1,5 millones?", 1_500_000),
        ("¿me alcanza para un viaje de un millón y medio?", 1_500_000),
        ("¿me alcanza para una moto de 2 millones 500 mil?", 2_500_000),
        ("¿me alcanza para una moto de un millón y 200 mil?", 1_200_000),
        ("¿me alcanza para una cena para dos de 200 mil?", 200_000),
        ("¿me alcanza para una casa de 1.200 millones de pesos?", 1_200_000_000),
        ("¿puedo permitirme medio millón?", 500_000),
        ("¿puedo permitirme un gasto de 300000 este mes?", 300_000),
        ("¿puedo permitirme un gasto de 800.000 en noviembre de 2025?", 800_000),
        ("¿puedo permitirme un gasto de 800.000 en 2026?", 800_000),
        ("¿puedo permitirme un gasto de 500?", 500),
        ("¿puedo gastar $2.000?", 2_000),
        ("¿puedo gastar 2000 pesos el 15/07/2026?", 2_000),
    ],
)
def test_detect_amount(question, pesos):
    assert qp.detect_amount(normalize(question)) == pesos * 100


@pytest.mark.parametrize(
    "question",
    [
        "¿puedo permitirme este gasto?",
        "¿puedo comprar 1 portátil?",
        "¿puedo comprar un iPhone 15?",
        "¿puedo comprar un carro modelo 2026?",
        "¿puedo permitirme un viaje en noviembre de 2025?",
        "¿puedo gastar cinco millones?",
        "¿puedo gastar un millón doscientos mil?",
        "¿puedo gastar un millón doscientos?",
        "Gano 3 millones, ¿me alcanza para algo de 2 millones?",
        "¿puedo comprar 2 entradas de 80 mil?",
        "¿puedo gastar entre 100 mil y 200 mil?",
        "¿puedo gastar entre 100 y 200 mil?",
        "¿puedo gastar de 1 a 2 millones?",
        "¿puedo comprar cuatro libros de 50.000 cada uno?",
        "¿puedo comprar cuatro libros de 50.000?",
        "¿puedo comprar dos entradas VIP de 80 mil?",
        "¿puedo comprar libros de $50.000 c/u?",
        "¿puedo comprar algo de 100 dólares?",
    ],
)
def test_ambiguous_amount_is_not_guessed(question):
    assert qp.detect_amount(normalize(question)) is None


@pytest.mark.parametrize(
    "question, current, expected",
    [
        ("¿cuánto gasté?", "2026-07", []),
        ("¿cuánto gasté este mes?", "2026-07", ["2026-07"]),
        ("¿cuánto gasté el mes pasado?", "2026-07", ["2026-06"]),
        ("¿cuánto gasté el mes pasado?", "2026-01", ["2025-12"]),
        ("¿cuánto gasté en noviembre?", "2026-12", ["2026-11"]),
        ("¿cuánto gasté en noviembre?", "2026-07", ["2025-11"]),
        ("¿cuánto gasté en marzo de 2024?", "2026-07", ["2024-03"]),
        ("¿cuánto gasté en marzo del año pasado?", "2026-07", ["2025-03"]),
        ("¿cuál fue mi mayor gasto?", "2026-07", []),
        ("gastos de 2026-05", "2026-07", ["2026-05"]),
        ("¿gasté más en mayo o en junio?", "2026-07", ["2026-05", "2026-06"]),
    ],
)
def test_detect_periods(question, current, expected):
    assert qp.detect_periods(normalize(question), current) == expected


_FACTS = "En 2026-07: ingresos 1.022.767,35 COP, gastos 500.000,00 COP, neto 522.767,35 COP."


@pytest.mark.parametrize(
    "draft, ok",
    [
        ("En julio de 2026 ingresaste 1.022.767,35 COP.", True),
        ("Ingresaste $1.022.767 y gastaste 500 mil.", True),
        ("Ingresaste cerca de 1,02 millones.", True),
        ("Gastaste el 49% de tus ingresos en 3 compras.", True),
        ("Ingresaste 1.022.767,99 COP.", False),
        ("Ingresaste 2 millones.", False),
        ("Ingresaste 1 millón.", False),
        ("Te quedan $600.000.", False),
        ("Gastaste 800 COP.", False),
    ],
)
def test_draft_amounts_must_match_facts(draft, ok):
    assert qp.amounts_match(normalize(draft), normalize(_FACTS)) is ok
