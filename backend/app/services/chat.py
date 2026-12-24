"""Chat anclado a datos reales (Principio I y IV).

Pipeline: (1) detectar intención y periodo, (2) CALCULAR cifras con finance.py,
(3) construir contexto mínimo + citations, (4) pedir a Gemini SOLO que redacte.
Las cifras del texto provienen del cálculo: si la redacción trae otro monto, se
descarta y se responde con el texto calculado. Sin IA → degradado.
"""
from __future__ import annotations

import re
import sqlite3
from typing import Optional

from .. import config, logging_util
from ..clock import today_iso
from ..llm import gemini
from ..money import format_minor
from ..repositories import budgets as bud_repo
from ..repositories import categories as cat_repo
from ..text import contains_word, normalize
from . import finance, question_parser


_AFFORDABILITY = re.compile(
    r"\bpuedo (?:permitirme|gastar\w*|comprar\w*)|\bme alcanza\b|\balcanza para\b"
)
_TOTALS = re.compile(
    r"\b(?:neto|balance|resumen|queda|gast\w*|egres\w*|ingres\w*|gan[aeo]\w*|ahorr\w*)\b"
)
_NET = re.compile(
    r"\b(?:neto|cuanto me queda|balance|ahorre|cuanto gane|cuanto ingrese)\b"
)

_ASK_AMOUNT = (
    "¿De qué monto sería el gasto que quieres evaluar? Repite la pregunta con la "
    'cifra total, por ejemplo: "¿puedo permitirme un gasto de $500.000?".'
)
_ASK_PERIOD = (
    "Solo puedo calcular un mes a la vez. Indica cuál, por ejemplo: "
    '"este mes", "el mes pasado" o "noviembre de 2025".'
)
_ASK_INTENT = (
    "No entendí la pregunta. Puedo decirte cuánto gastaste en una categoría, tus "
    "ingresos, gastos y neto de un mes, o si te alcanza para un gasto."
)


def _current_month() -> str:
    return today_iso()[:7]


def _detect_category(conn: sqlite3.Connection, norm: str) -> Optional[dict]:
    matches = [
        cat for cat in cat_repo.list_all(conn) if contains_word(norm, normalize(cat["name"]))
    ]
    # Gana el nombre más largo: "Comida rápida" antes que "Comida".
    return max(matches, key=lambda cat: len(cat["name"]), default=None)


def _resolve(conn: sqlite3.Connection, question: str) -> dict:
    """Detecta intención y periodo y calcula. Si falta algo, devuelve `needs_input`."""
    norm = normalize(question)
    current = _current_month()
    periods = question_parser.detect_periods(norm, current)
    category = _detect_category(conn, norm)

    if len(periods) > 1 or question_parser.mentions_other_month(norm):
        return {"needs_input": _ASK_PERIOD}
    period = periods[0] if periods else current

    if _AFFORDABILITY.search(norm):
        return _resolve_affordability(conn, norm, period, category)
    if category is None and not _TOTALS.search(norm):
        return {"needs_input": _ASK_INTENT}
    if not periods and question_parser.mentions_unsupported_period(norm):
        return {"needs_input": _ASK_PERIOD}
    if category is None or category["kind"] == "income" or _NET.search(norm):
        return _resolve_net(conn, period)
    return _resolve_category_spend(conn, period, category)


def answer(conn: sqlite3.Connection, question: str) -> dict:
    """Resuelve la pregunta de forma determinista y (si hay IA) la redacta."""
    payload = _resolve(conn, question)

    # needs_input corta el pipeline: no se llama a la IA.
    if payload.get("needs_input"):
        return {
            "answer": payload["needs_input"],
            "degraded": not gemini.is_available(),
            "citations": [],
            "needs_input": payload["needs_input"],
        }

    facts_text = payload["facts_text"]
    citations = payload["citations"]

    # Redacción con IA (solo redacta). Degradación explícita si no hay clave/falla.
    drafted = _draft(question, facts_text)
    if drafted is None:
        return {
            "answer": facts_text,
            "degraded": True,
            "citations": citations,
            "needs_input": None,
        }
    return {
        "answer": drafted,
        "degraded": False,
        "citations": citations,
        "needs_input": None,
    }


def _resolve_category_spend(conn, period, category) -> dict:
    from . import reports

    report = reports.by_category(conn, period)
    item = next((i for i in report["items"] if i["category_id"] == category["id"]), None)
    amount = item["amount_minor"] if item else 0
    tx_ids = item["transaction_ids"] if item else []
    facts = f"Gasto en {category['name']} en {period}: {format_minor(amount, config.DEFAULT_CURRENCY)}."
    return {
        "facts_text": facts,
        "citations": [
            {
                "label": f"Gasto en {category['name']}, {period}",
                "amount_minor": amount,
                "period": period,
                "category_id": category["id"],
                "transaction_ids": tx_ids,
            }
        ],
    }


def _resolve_net(conn, period) -> dict:
    totals = finance.monthly_totals(conn, period)
    facts = (
        f"En {period}: ingresos {format_minor(totals['income_minor'], config.DEFAULT_CURRENCY)}, "
        f"gastos {format_minor(totals['expense_minor'], config.DEFAULT_CURRENCY)}, "
        f"neto {format_minor(totals['net_minor'], config.DEFAULT_CURRENCY)}."
    )
    return {
        "facts_text": facts,
        "citations": [
            {
                "label": f"Neto del mes, {period}",
                "amount_minor": totals["net_minor"],
                "period": period,
                "category_id": None,
                "transaction_ids": [],
            }
        ],
    }


def _resolve_affordability(conn, norm, period, category) -> dict:
    amount = question_parser.detect_amount(norm)
    if amount is None:
        return {"needs_input": _ASK_AMOUNT}

    totals = finance.monthly_totals(conn, period)
    net = totals["net_minor"]
    citations = [
        {
            "label": f"Neto del mes, {period}",
            "amount_minor": net,
            "period": period,
            "category_id": None,
            "transaction_ids": [],
        }
    ]

    budget_note = ""
    if category is not None:
        budgets = bud_repo.list_for_month(conn, period)
        budget = next((b for b in budgets if b["category_id"] == category["id"]), None)
        if budget is not None:
            spent = finance.spent_for_category(conn, category["id"], period)
            remaining = budget["limit_minor"] - spent
            budget_note = (
                f" Presupuesto restante en {category['name']}: "
                f"{format_minor(remaining, config.DEFAULT_CURRENCY)}."
            )
            citations.append(
                {
                    "label": f"Presupuesto restante en {category['name']}, {period}",
                    "amount_minor": remaining,
                    "period": period,
                    "category_id": category["id"],
                    "transaction_ids": [],
                }
            )

    verdict = "sí" if amount <= net else "no"
    facts = (
        f"Gasto evaluado: {format_minor(amount, config.DEFAULT_CURRENCY)}. "
        f"Neto disponible del mes ({period}): {format_minor(net, config.DEFAULT_CURRENCY)}.{budget_note} "
        f"Según el neto disponible, {verdict} alcanza."
    )
    return {"facts_text": facts, "citations": citations}


def _draft(question: str, facts_text: str) -> Optional[str]:
    """Pide a Gemini redactar en lenguaje natural usando SOLO las cifras dadas."""
    if not gemini.is_available():
        return None
    system = (
        "Eres un asistente de finanzas. Redacta una respuesta breve y clara en "
        "español usando EXCLUSIVAMENTE las cifras proporcionadas. No inventes ni "
        "recalcules números. Cita la categoría y el periodo cuando aplique."
    )
    prompt = f"Pregunta del usuario: {question}\nCifras ya calculadas: {facts_text}"
    res = gemini.redactar_texto(system=system, prompt=prompt, max_tokens=250)
    if not res.ok or not isinstance(res.datos, str):
        return None
    # La IA solo redacta: si escribe un monto que no se calculó, se descarta su texto.
    if not question_parser.amounts_match(normalize(res.datos), normalize(facts_text)):
        logging_util.error("chat.draft", "amount_mismatch")
        return None
    return res.datos
