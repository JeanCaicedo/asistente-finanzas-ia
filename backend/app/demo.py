"""Demo pública (DEMO_MODE=true): una base SQLite temporal por visita y límites de uso.

La app no tiene login. En la demo el navegador inventa un identificador al azar y lo
manda en cada petición: con él se llega a la base propia, sembrada con datos
inventados. Sin un identificador válido no se responde con datos de nadie.
"""
from __future__ import annotations

import io
import re
import shutil
import sqlite3
import threading
import time
import zipfile
from collections import Counter, OrderedDict
from contextlib import contextmanager, suppress
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Iterator, NamedTuple
from uuid import uuid4

from fastapi import HTTPException, Request
from starlette.datastructures import Headers
from starlette.responses import JSONResponse

from .clock import today_iso
from .db import get_connection, init_schema, mark_seeded
from .errors import error_body
from .services import seed
from .services.importer import ImportFormatError

VISITOR_HEADER = "x-demo-visitor"
_VISITOR_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

LIFETIME_SECONDS = 4 * 3600
MAX_VISITORS = 100
MAX_VISITORS_PER_IP = 10
MAX_DB_BYTES = 1_000_000
MAX_BODY_BYTES = 256_000
MAX_FILE_BYTES = 100_000
MAX_UNZIPPED_BYTES = 5_000_000
MAX_ROWS = 500
MAX_COLUMNS = 50
# Importar 500 filas ocupa la CPU varios segundos: con más de 6 por minuto, una sola IP
# dejaría esperando a las demás visitas.
PER_MINUTE = {"read": 300, "write": 40, "import": 6}


# --- Una base por visita ---
class _Visit(NamedTuple):
    path: Path
    ip: str
    created: float


_dir: Path
_visits: OrderedDict[str, _Visit] = OrderedDict()  # de la menos usada a la más reciente
_lock = threading.Lock()


@contextmanager
def storage() -> Iterator[None]:
    """Carpeta temporal con las bases. Al apagarse el servicio se borra todo."""
    global _dir
    with TemporaryDirectory(prefix="finanzas-demo-", ignore_cleanup_errors=True) as folder:
        _dir = Path(folder)
        _visits.clear()
        _template()
        yield


def _template() -> Path:
    """Base recién sembrada que se copia a cada visita; una por día, por las fechas."""
    path = _dir / f"plantilla-{today_iso()}.db"
    if not path.exists():
        conn = get_connection(path)
        conn.execute("PRAGMA synchronous = OFF")
        init_schema(conn)
        seed.generate(conn)
        mark_seeded(conn)
        conn.close()
    return path


def _drop(visitor: str) -> None:
    # Windows no borra un archivo abierto; ese se va con la carpeta temporal.
    with suppress(PermissionError):
        _visits.pop(visitor).path.unlink()


def _connect(visitor: str, ip: str) -> sqlite3.Connection:
    with _lock:
        now = time.monotonic()
        for key, visit in list(_visits.items()):
            if now - visit.created > LIFETIME_SECONDS:
                _drop(key)
        if visitor not in _visits:
            same_ip = [key for key, visit in _visits.items() if visit.ip == ip]
            # Quien abre muchas visitas pierde las suyas, no las de los demás.
            if len(same_ip) >= MAX_VISITORS_PER_IP:
                _drop(same_ip[0])
            elif len(_visits) >= MAX_VISITORS:
                _drop(next(iter(_visits)))
            # El identificador nunca toca el disco: el nombre del archivo es otro.
            path = _dir / f"{uuid4().hex}.db"
            shutil.copyfile(_template(), path)
            _visits[visitor] = _Visit(path, ip, now)
        _visits.move_to_end(visitor)
        conn = get_connection(_visits[visitor].path)
    # Son datos desechables: no vale la pena esperar al disco en cada escritura.
    conn.execute("PRAGMA synchronous = OFF")
    return conn


def _used_bytes(conn: sqlite3.Connection) -> int:
    pages, free, size = (
        conn.execute(f"PRAGMA {name}").fetchone()[0]
        for name in ("page_count", "freelist_count", "page_size")
    )
    return (pages - free) * size


def get_db(request: Request) -> Iterator[sqlite3.Connection]:
    """Reemplaza a db.get_db en la demo: abre la base de quien hace la petición."""
    visitor = request.headers.get(VISITOR_HEADER, "")
    if not _VISITOR_ID.fullmatch(visitor):
        raise HTTPException(
            400, error_body("demo_visitor", "No se reconoció tu visita. Recarga la página.")
        )
    conn = _connect(visitor, _client_ip(request.scope))
    try:
        adds = request.method in ("POST", "PATCH") and not request.url.path.startswith("/admin/")
        if adds and _used_bytes(conn) > MAX_DB_BYTES:
            raise HTTPException(
                413,
                error_body(
                    "demo_full",
                    "Llegaste al máximo de datos de la demo. Borra movimientos o recarga "
                    "los datos de ejemplo.",
                ),
            )
        yield conn
    finally:
        conn.close()


# --- Límites por IP y tamaño de cada petición ---
def _client_ip(scope) -> str:
    # Detrás del proxy la conexión siempre es del proxy. Se prefiere la cabecera que
    # Cloudflare reescribe: el inicio de X-Forwarded-For lo puede inventar el cliente.
    headers = Headers(scope=scope)
    forwarded = headers.get("cf-connecting-ip") or headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip() or scope["client"][0]


_hits: Counter[tuple[str, str]] = Counter()
_minute = 0


def _allowed(ip: str, kind: str) -> bool:
    global _minute
    minute = int(time.monotonic() // 60)
    if minute != _minute:
        _minute = minute
        _hits.clear()
    _hits[ip, kind] += 1
    return _hits[ip, kind] <= PER_MINUTE[kind]


class Limits:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] in ("/health", "/status"):
            return await self.app(scope, receive, send)

        if scope["method"] in ("GET", "HEAD"):
            kind = "read"
        else:
            kind = "import" if scope["path"].startswith("/import/") else "write"
        if not _allowed(_client_ip(scope), kind):
            body = error_body(
                "rate_limited",
                "Hiciste muchas acciones seguidas. Espera un minuto y vuelve a intentarlo.",
            )
            response = JSONResponse(body, 429, headers={"Retry-After": "60"})
            return await response(scope, receive, send)

        received = 0

        async def limited_receive():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > MAX_BODY_BYTES:
                raise HTTPException(
                    413, error_body("too_large", "Eso es demasiado grande para la demo.")
                )
            return message

        await self.app(scope, limited_receive, send)


# --- Archivos importados ---
def check_import(filename: str, content: bytes) -> None:
    """Rechaza archivos grandes antes de abrirlos con pandas (hay poca memoria)."""
    too_big = ImportFormatError(
        f"En la demo el archivo puede tener hasta {MAX_ROWS} filas, {MAX_COLUMNS} columnas "
        f"y {MAX_FILE_BYTES // 1000} KB."
    )
    if len(content) > MAX_FILE_BYTES:
        raise too_big
    if filename.lower().endswith(".xlsx"):
        try:
            fits = _xlsx_fits(content)
        except Exception as exc:
            raise ImportFormatError("El archivo está corrupto o no se pudo leer.") from exc
    else:
        lines = content.splitlines()
        fits = len(lines) <= MAX_ROWS + 1 and all(
            max(map(line.count, (b",", b";", b"\t"))) < MAX_COLUMNS for line in lines
        )
    if not fits:
        raise too_big


def _xlsx_fits(content: bytes) -> bool:
    from openpyxl import load_workbook

    # Un .xlsx es un zip: uno de 100 KB puede ocupar cientos de MB al abrirse.
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        if sum(entry.file_size for entry in archive.infolist()) > MAX_UNZIPPED_BYTES:
            return False
    sheet = load_workbook(io.BytesIO(content), read_only=True, data_only=True).worksheets[0]
    sheet.reset_dimensions()  # el tamaño que declara el archivo puede ser falso
    return all(
        number <= MAX_ROWS + 1 and len(row) <= MAX_COLUMNS
        for number, row in enumerate(sheet.iter_rows(max_row=MAX_ROWS + 2), start=1)
    )
