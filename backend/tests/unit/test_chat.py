"""Tests del chat: cifra == reporte, cita fuentes, degradado, needs_input.

Se fuerza la ausencia de IA para probar el pipeline determinista (degradado).
"""
from __future__ import annotations

import pytest

import app.services.chat as chat
from app.llm import gemini
from app.repositories import categories as cat_repo
from app.repositories import transactions as tx_repo
from app.services import reports


@pytest.fixture(autouse=True)
def _no_ai(monkeypatch):
    monkeypatch.setattr(gemini, "is_available", lambda: False)


def _exp(conn, cat_id, amount, date):
    return tx_repo.create(
        conn, type="expense", amount_minor=amount, currency="COP", date=date,
        description=None, category_id=cat_id, category_status="user_confirmed",
        ai_confidence=None,
    )


def test_category_spend_matches_report(seeded_conn):
    comida = cat_repo.get_by_name(seeded_conn, "Comida")["id"]
    _exp(seeded_conn, comida, 3000, "2026-07-01")
    _exp(seeded_conn, comida, 2000, "2026-07-02")
    period = "2026-07"

    report = reports.by_category(seeded_conn, period)
    report_amount = next(i["amount_minor"] for i in report["items"] if i["category_id"] == comida)

    result = chat.answer(seeded_conn, "cuánto gasté en comida en 2026-07")
    assert result["degraded"] is True  # sin IA
    cite = result["citations"][0]
    assert cite["amount_minor"] == report_amount == 5000
    assert cite["category_id"] == comida
    assert cite["period"] == period


def test_net_question_cites_period(seeded_conn):
    tx_repo.create(
        seeded_conn, type="income", amount_minor=100000, currency="COP",
        date="2026-07-01", description=None, category_id=None,
        category_status="uncategorized", ai_confidence=None,
    )
    result = chat.answer(seeded_conn, "¿cuál es mi neto en 2026-07?")
    assert result["citations"][0]["amount_minor"] == 100000


def test_affordability_needs_input(seeded_conn):
    result = chat.answer(seeded_conn, "¿puedo permitirme este gasto?")
    assert result["needs_input"] is not None
    assert result["citations"] == []


def test_affordability_with_amount(seeded_conn):
    tx_repo.create(
        seeded_conn, type="income", amount_minor=500000, currency="COP",
        date="2026-07-01", description=None, category_id=None,
        category_status="uncategorized", ai_confidence=None,
    )
    result = chat.answer(seeded_conn, "¿puedo permitirme un gasto de 1000 en 2026-07?")
    assert result["needs_input"] is None
    assert result["citations"]  # cita el neto del mes


def test_degraded_answer_contains_figures(seeded_conn):
    # Sin IA, la respuesta es el texto de cifras deterministas (no vacío).
    result = chat.answer(seeded_conn, "neto de 2026-07")
    assert result["degraded"] is True
    assert result["answer"]


# --- Montos y periodos en lenguaje natural ---
@pytest.fixture()
def december(seeded_conn, monkeypatch):
    """Hoy es 2026-12-10; hay gastos de comida en noviembre y diciembre."""
    monkeypatch.setattr(chat, "today_iso", lambda: "2026-12-10")
    comida = cat_repo.get_by_name(seeded_conn, "Comida")["id"]
    _exp(seeded_conn, comida, 700000, "2026-11-05")
    _exp(seeded_conn, comida, 100000, "2026-12-05")
    tx_repo.create(
        seeded_conn, type="income", amount_minor=400000000, currency="COP",
        date="2026-12-01", description=None, category_id=None,
        category_status="uncategorized", ai_confidence=None,
    )
    return seeded_conn


@pytest.mark.parametrize(
    "question, period, amount",
    [
        ("¿cuánto gasté en comida este mes?", "2026-12", 100000),
        ("¿cuánto gasté en comida el mes pasado?", "2026-11", 700000),
        ("¿cuánto gasté en comida en noviembre?", "2026-11", 700000),
        ("¿cuánto gasté en comida en noviembre de 2025?", "2025-11", 0),
    ],
)
def test_natural_periods(december, question, period, amount):
    cite = chat.answer(december, question)["citations"][0]
    assert (cite["period"], cite["amount_minor"]) == (period, amount)


def test_affordability_reads_millions(december):
    result = chat.answer(december, "¿me alcanza para un carro de 5 millones?")
    assert "5.000.000,00 COP" in result["answer"]
    assert "no alcanza" in result["answer"]


@pytest.mark.parametrize(
    "question",
    [
        "¿qué hora es?",  # no es de finanzas
        "¿cuánto ganó mi negocio de Barranquilla ayer?",  # "ocio" en "negocio" y día suelto
        "¿cuánto gasté en comida en 2025?",
        "¿cuánto gasté en comida los últimos 3 meses?",
        "¿gasté más en comida en octubre o en noviembre?",
        "¿cuánto gasté en comida el mes antepasado?",
        "¿cuánto gastaré en comida el próximo mes?",
        "¿me alcanza para un gasto de 100 mil el próximo mes?",
        "¿puedo gastar 100 mil el mes que viene?",
        "¿puedo gastar 100 mil este mes o el mes siguiente?",
    ],
)
def test_unsupported_questions_say_so(december, question):
    result = chat.answer(december, question)
    assert result["needs_input"]
    assert result["citations"] == []


# --- Redacción con una IA simulada (nunca se llama a Gemini) ---
def _fake_ai(monkeypatch, text):
    monkeypatch.setattr(gemini, "is_available", lambda: True)
    monkeypatch.setattr(
        gemini, "redactar_texto", lambda **_: gemini.LLMResult(ok=True, datos=text)
    )


def test_ai_draft_with_right_amount_is_used(december, monkeypatch):
    _fake_ai(monkeypatch, "En noviembre gastaste $7.000 en comida.")
    result = chat.answer(december, "¿cuánto gasté en comida el mes pasado?")
    assert result["answer"] == "En noviembre gastaste $7.000 en comida."
    assert result["degraded"] is False


def test_ai_draft_with_invented_amount_is_discarded(december, monkeypatch):
    _fake_ai(monkeypatch, "En noviembre gastaste $9.000 en comida.")
    result = chat.answer(december, "¿cuánto gasté en comida el mes pasado?")
    assert result["answer"] == "Gasto en Comida en 2026-11: 7.000,00 COP."
    assert result["degraded"] is True
