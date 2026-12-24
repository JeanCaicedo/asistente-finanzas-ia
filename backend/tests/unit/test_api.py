"""Tests de la API completa con una BD temporal: arranque, reset e importación."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import clock, config
from app.db import get_connection
from app.main import app
from app.repositories import transactions as tx_repo


@pytest.fixture()
def db_path(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "GEMINI_API_KEY", "")


def _count(client) -> int:
    return len(client.get("/transactions").json())


def _row(**changes) -> dict:
    return {
        "type": "expense", "amount_minor": 1000, "currency": "COP",
        "date": "2026-07-01", "description": "Uber", **changes,
    }


def test_reset_survives_restart(db_path):
    with TestClient(app) as client:  # primer arranque: siembra
        assert _count(client) > 0
        assert client.post("/admin/reset").status_code == 200
    with TestClient(app) as client:  # reinicio: sigue vacía
        assert _count(client) == 0
        assert client.post("/admin/reseed").status_code == 200
        assert _count(client) > 0


def test_existing_database_is_not_reseeded_after_reset(db_path):
    # BD creada antes de que existiera la marca: tiene datos, pero no marca.
    with TestClient(app) as client:
        before = _count(client)
        conn = get_connection()
        conn.execute("DELETE FROM app_meta")
        conn.close()
    with TestClient(app) as client:
        assert _count(client) == before
        client.post("/admin/reset")
    with TestClient(app) as client:
        assert _count(client) == 0


def test_import_commit_keeps_type_and_file_row(db_path):
    with TestClient(app) as client:
        client.post("/admin/reset")
        rows = [
            _row(row_index=3),
            _row(row_index=5, type="income", description="Reembolso Uber"),
            _row(row_index=8),
        ]
        result = client.post("/import/commit", json={"rows": rows}).json()
        assert (result["created_count"], result["skipped_count"]) == (2, 1)
        assert result["skipped"][0]["row_index"] == 8
        by_type = {t["type"]: t for t in client.get("/transactions").json()}
        assert by_type["expense"]["category_status"] == "ai_suggested"
        # Un ingreso no se guarda en una categoría de gasto como Transporte.
        assert by_type["income"]["category_id"] is None


def test_import_commit_is_all_or_nothing(db_path, monkeypatch):
    original = tx_repo.create

    def fail_on_second(conn, **fields):
        if fields["description"] == "falla":
            raise RuntimeError("disco lleno")
        return original(conn, **fields)

    with TestClient(app, raise_server_exceptions=False) as client:
        client.post("/admin/reset")
        monkeypatch.setattr(tx_repo, "create", fail_on_second)
        rows = [_row(), _row(description="falla")]
        assert client.post("/import/commit", json={"rows": rows}).status_code == 500
        assert _count(client) == 0


@pytest.mark.parametrize("bad_date", ["2026-02-30", "20260701", "ayer"])
def test_invalid_dates_are_rejected(db_path, bad_date):
    with TestClient(app) as client:
        client.post("/admin/reset")
        assert client.post("/import/commit", json={"rows": [_row(date=bad_date)]}).status_code == 422
        assert client.post("/transactions", json=_row(date=bad_date)).status_code == 422
        assert _count(client) == 0


def test_invalid_budget_month_is_rejected(db_path):
    with TestClient(app) as client:
        category_id = client.get("/categories").json()[0]["id"]
        for year_month in ("2026-13", "julio", "2026-7"):
            body = {
                "category_id": category_id, "year_month": year_month,
                "limit_minor": 1000, "currency": "COP",
            }
            assert client.post("/budgets", json=body).status_code == 422


def test_today_uses_user_timezone(monkeypatch):
    class FakeDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            # 1 de agosto, 00:30 UTC = 31 de julio, 7:30 p. m. en Colombia.
            return datetime(2026, 8, 1, 0, 30, tzinfo=timezone.utc).astimezone(tz)

    monkeypatch.setattr(clock, "datetime", FakeDatetime)
    monkeypatch.setattr(config, "TIMEZONE", "America/Bogota")
    assert clock.today_iso() == "2026-07-31"
