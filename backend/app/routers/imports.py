"""Endpoints de importación CSV/Excel (preview + commit)."""
from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from .. import config, demo
from ..db import get_db
from ..errors import error_body
from ..repositories import transactions as tx_repo
from ..schemas import ImportCommit, ImportPreview, ImportResult, ImportRow
from ..services import categorize, importer
from ..repositories import categories as cat_repo

router = APIRouter(tags=["imports"])


@router.post("/import/preview", response_model=ImportPreview)
def import_preview(
    file: UploadFile = File(...), conn: sqlite3.Connection = Depends(get_db)
):
    content = file.file.read()
    try:
        if config.DEMO_MODE:
            demo.check_import(file.filename or "", content)
        return importer.preview(conn, file.filename or "", content)
    except importer.ImportFormatError as exc:
        raise HTTPException(
            status_code=415, detail=error_body("unsupported", str(exc))
        )


def _is_skipped(conn: sqlite3.Connection, body: ImportCommit, row: ImportRow) -> bool:
    if not body.skip_duplicates:
        return False
    dup_id = tx_repo.find_exact_duplicate(
        conn,
        type=row.type,
        date=row.date,
        amount_minor=row.amount_minor,
        description=row.description,
    )
    return dup_id is not None


def _insert(conn: sqlite3.Connection, row: ImportRow, suggestion: dict) -> None:
    cat = None
    if suggestion["category_name"]:
        cat = cat_repo.get_by_name(conn, suggestion["category_name"])
        # Un ingreso no puede quedar en una categoría de gasto, ni al revés.
        if cat and cat["kind"] not in (row.type, "both"):
            cat = None

    tx_repo.create(
        conn,
        type=row.type,
        amount_minor=row.amount_minor,
        currency=row.currency,
        date=row.date,
        description=row.description,
        category_id=cat["id"] if cat else None,
        category_status=suggestion["status"] if cat else "uncategorized",
        ai_confidence=suggestion["confidence"] if cat else None,
        source="imported",
    )


@router.post("/import/commit", response_model=ImportResult)
def import_commit(body: ImportCommit, conn: sqlite3.Connection = Depends(get_db)):
    if config.DEMO_MODE and len(body.rows) > demo.MAX_ROWS:
        raise HTTPException(
            413, error_body("too_large", "Eso es demasiado grande para la demo.")
        )

    # Primero se categoriza (IA/fallback), como en la creación manual. Va fuera de la
    # transacción porque la IA puede tardar y dejaría la base bloqueada.
    suggestions: dict[str | None, dict] = {}
    for row in body.rows:
        if row.description not in suggestions and not _is_skipped(conn, body, row):
            suggestions[row.description] = categorize.suggest(row.description)

    created = 0
    skipped: list[dict] = []
    # Todo o nada: si una fila falla, no queda media importación guardada.
    conn.execute("BEGIN IMMEDIATE")
    try:
        for idx, row in enumerate(body.rows):
            if _is_skipped(conn, body, row):
                skipped.append(
                    {
                        "row_index": idx if row.row_index is None else row.row_index,
                        "reason": "Duplicado (tipo+fecha+monto+descripción).",
                    }
                )
                continue
            _insert(conn, row, suggestions[row.description])
            created += 1
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise

    return {"created_count": created, "skipped_count": len(skipped), "skipped": skipped}
