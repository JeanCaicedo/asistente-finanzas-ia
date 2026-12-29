"""Tests de la demo pública: aislamiento entre visitas, límites y archivos."""
from __future__ import annotations

import importlib
import io
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook

from app import config, demo, main
from app.services.importer import ImportFormatError


@pytest.fixture()
def client(tmp_path, monkeypatch):
    shared = tmp_path / "compartida.db"
    monkeypatch.setattr(config, "DEMO_MODE", True)
    monkeypatch.setattr(config, "DB_PATH", shared)
    demo._hits.clear()
    # El modo se decide al crear la app, así que se crea otra solo para estas pruebas.
    with TestClient(importlib.reload(main).app) as test_client:
        yield test_client
    assert not shared.exists()  # la demo nunca toca la base compartida
    monkeypatch.undo()
    importlib.reload(main)


def _visitor(ip: str = "190.0.0.1") -> dict:
    return {"X-Demo-Visitor": str(uuid4()), "X-Forwarded-For": ip}


def _descriptions(client, headers) -> list[str]:
    return [t["description"] for t in client.get("/transactions", headers=headers).json()]


def _add(client, headers, description="Solo mía", **options):
    body = {
        "type": "expense", "amount_minor": 1000, "currency": "COP",
        "date": "2026-07-01", "description": description,
    }
    return client.post("/transactions", json=body, headers=headers, **options)


def test_each_visitor_has_its_own_seeded_data(client):
    ana, luis = _visitor(), _visitor()
    months = client.get("/reports/monthly", headers=ana).json()
    assert len(months) == 6 and all(m["income_minor"] for m in months)

    assert _add(client, ana).status_code == 201
    assert "Solo mía" in _descriptions(client, ana)
    assert "Solo mía" not in _descriptions(client, luis)

    client.post("/admin/reset", headers=ana)
    assert _descriptions(client, ana) == []
    assert _descriptions(client, luis)
    client.post("/admin/reseed", headers=ana)
    assert _descriptions(client, ana) == _descriptions(client, luis)


@pytest.mark.parametrize("bad", [None, "", "1", "../finanzas", "0" * 32, "g" * 36])
def test_without_a_valid_visitor_there_is_no_data(client, bad):
    headers = {} if bad is None else {"X-Demo-Visitor": bad}
    for path in ("/health", "/status"):
        assert client.get(path, headers=headers).status_code == 200
    for path in ("/transactions", "/categories", "/goals", "/reports/monthly"):
        assert client.get(path, headers=headers).status_code == 400
    assert _add(client, headers).status_code == 400


def test_data_expires(client, monkeypatch):
    ana = _visitor()
    _add(client, ana)
    monkeypatch.setattr(demo, "LIFETIME_SECONDS", -1)
    assert "Solo mía" not in _descriptions(client, ana)


def test_one_ip_cannot_push_out_other_visitors(client):
    ana = _visitor("190.0.0.1")
    _add(client, ana)
    for _ in range(demo.MAX_VISITORS + 5):
        client.get("/goals", headers=_visitor("190.0.0.2"))
    assert len(demo._visits) == demo.MAX_VISITORS_PER_IP + 1
    assert "Solo mía" in _descriptions(client, ana)


def test_total_visitors_are_capped(client):
    first = _visitor("190.0.1.0")
    _add(client, first)
    for n in range(demo.MAX_VISITORS):
        assert client.get("/goals", headers=_visitor(f"190.0.2.{n}")).status_code == 200
    assert len(demo._visits) == demo.MAX_VISITORS
    assert "Solo mía" not in _descriptions(client, first)


def test_writes_are_limited_per_ip(client):
    ana, luis = _visitor("190.0.0.1"), _visitor("190.0.0.2")
    codes = {_add(client, ana).status_code for _ in range(demo.PER_MINUTE["write"])}
    assert codes == {201}
    blocked = _add(client, {**ana, "Origin": config.CORS_ORIGINS[0]})
    assert blocked.status_code == 429
    # Sin esta cabecera el navegador no dejaría leer el mensaje.
    assert blocked.headers["access-control-allow-origin"] == config.CORS_ORIGINS[0]
    assert _add(client, luis).status_code == 201
    assert client.get("/goals", headers=ana).status_code == 200


def test_a_made_up_forwarded_ip_does_not_avoid_the_limit(client):
    # El cliente puede inventar X-Forwarded-For, pero no la cabecera que pone Cloudflare.
    codes = [
        _add(client, {**_visitor(f"190.0.3.{n}"), "CF-Connecting-IP": "190.0.0.1"}).status_code
        for n in range(demo.PER_MINUTE["write"] + 1)
    ]
    assert codes[-1] == 429


def test_body_and_database_size_are_limited(client, monkeypatch):
    ana = _visitor()
    assert _add(client, ana, "x" * demo.MAX_BODY_BYTES).status_code == 413
    monkeypatch.setattr(demo, "MAX_DB_BYTES", 1000)
    full = _add(client, ana)
    assert (full.status_code, full.json()["error"]["code"]) == (413, "demo_full")
    assert client.post("/admin/reset", headers=ana).status_code == 200  # siempre hay salida


def _xlsx(cells: dict) -> bytes:
    book = Workbook()
    for cell, value in cells.items():
        book.active[cell] = value
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def test_import_stays_in_the_visitor_database(client):
    ana, luis = _visitor(), _visitor()
    files = {"file": ("m.csv", "fecha,descripcion,monto\n2026-07-01,Peluquería,-30000\n")}
    rows = client.post("/import/preview", files=files, headers=ana).json()["valid_rows"]
    assert client.post("/import/commit", json={"rows": rows}, headers=ana).status_code == 200
    assert "Peluquería" in _descriptions(client, ana)
    assert "Peluquería" not in _descriptions(client, luis)

    files = {"file": ("m.csv", b"a" * (demo.MAX_FILE_BYTES + 1))}
    assert client.post("/import/preview", files=files, headers=ana).status_code == 415
    # Sin pasar por la vista previa tampoco entran más filas.
    too_many = {"rows": rows * (demo.MAX_ROWS + 1)}
    assert client.post("/import/commit", json=too_many, headers=ana).status_code == 413


def test_files_that_would_fill_the_memory_are_rejected():
    demo.check_import("bien.csv", b"fecha,monto\n" + b"2026-07-01,1\n" * demo.MAX_ROWS)
    demo.check_import("bien.xlsx", _xlsx({"A1": "fecha", "B1": "monto", "B501": 1}))
    for name, content in {
        "filas.csv": b"fecha,monto\n" + b"2026-07-01,1\n" * (demo.MAX_ROWS + 1),
        "columnas.csv": b"a" + b"," * 5000 + b"\n" + b"x\n" * 100,
        # Pocos bytes, pero pandas reservaría la hoja completa hasta esa celda.
        "lejos.xlsx": _xlsx({"A1": "fecha", "A900000": 1}),
        "ancho.xlsx": _xlsx({"A1": "fecha", "XFD2": 1}),
        "bomba.xlsx": _xlsx({f"A{n}": "x" * 30000 for n in range(1, 200)}),
        "roto.xlsx": b"no es un zip",
    }.items():
        with pytest.raises(ImportFormatError):
            demo.check_import(name, content)
