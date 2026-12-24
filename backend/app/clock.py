"""Utilidades de fecha/hora. Timestamps en UTC; "hoy", en la zona del usuario."""
from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from . import config


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def today_iso() -> str:
    # En UTC el mes cambiaría a las 7 p. m. del último día en Colombia.
    return datetime.now(ZoneInfo(config.TIMEZONE)).strftime("%Y-%m-%d")


def year_month(date_iso: str) -> str:
    """Extrae 'YYYY-MM' de una fecha 'YYYY-MM-DD'."""
    return date_iso[:7]
