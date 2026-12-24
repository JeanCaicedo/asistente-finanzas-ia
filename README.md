# Asistente de Finanzas IA (Demo)

[![CI](https://github.com/JeanCaicedo/asistente-finanzas-ia/actions/workflows/ci.yml/badge.svg)](https://github.com/JeanCaicedo/asistente-finanzas-ia/actions/workflows/ci.yml)

Demo de finanzas personales de un solo usuario (sin login) con datos de ejemplo
precargados (~3 meses). **Backend Python/FastAPI + SQLite** concentra TODA la lógica de
cálculo financiero (totales, presupuestos, metas) de forma determinista y con tests en
pytest; la IA (**Google Gemini**, clave por entorno) solo sugiere categorías y redacta las
respuestas del chat — **nunca calcula cifras**. Frontend en **React + Vite + TypeScript**
con Recharts. Degradación controlada si Gemini falla o no hay clave.

Especificación completa en [`specs/001-finance-assistant/`](specs/001-finance-assistant/)
(spec, plan, contratos OpenAPI, data-model, quickstart).

![Dashboard con ingresos, gastos y neto del mes](docs/capturas/dashboard.png)

<details>
<summary>Más capturas: importación y chat</summary>

![Vista previa de una importación CSV](docs/capturas/importacion.png)
![Chat en modo degradado, sin clave de IA](docs/capturas/chat.png)

</details>

## Características

- Registro, listado, edición y borrado de transacciones con datos de ejemplo precargados.
- Categorización automática con IA (con confianza) y **fallback determinista por palabras
  clave**; la corrección del usuario siempre prevalece.
- Dashboard con gasto por categoría, ingresos vs gastos y tendencia del neto; cada cifra
  es **trazable** (drill-down a las transacciones que la componen) y la suma por categoría
  cuadra con el total.
- Presupuestos mensuales con alertas (cerca del 80% / excedido) y metas de ahorro con
  aportes manuales.
- Chat en lenguaje natural con las mismas cifras del dashboard y sus fuentes. Entiende montos
  como "5 millones" o "50 mil" y un mes a la vez ("el mes pasado", "en noviembre"); si algo es
  ambiguo, pregunta. Si la IA redacta un monto que no se calculó (solo se le permite redondear
  menos de 1 % al decir "mil" o "millones"), se descarta su texto y se muestra el calculado.
- Importación CSV/Excel (`.xlsx`) con detección automática de columnas, validación fila a fila y
  aviso de duplicados.
- Precisión exacta de dinero: montos como **enteros en unidades menores (céntimos)**, nunca
  `float`. El frontend nunca hace aritmética; solo formatea.

### Cómo se leen los archivos importados

- Las columnas se detectan por el nombre del encabezado (`fecha`, `descripción`, `monto`,
  `tipo`…); no se pueden reasignar a mano.
- CSV separado por coma, punto y coma o tabulación, en UTF-8 o Windows-1252 (Excel en español).
- `45.000` y `1.234.567` son miles; `45,50` son decimales. Un formato dudoso se rechaza.
- **Ingreso o gasto**: manda la columna `tipo` (ingreso/gasto, crédito/débito) si existe. Si no,
  y el archivo trae montos negativos, los negativos son gastos y los positivos ingresos. Si todo
  es positivo, entra como gasto. El tipo de cada fila se puede cambiar en la vista previa.

## Requisitos

- Python 3.11+ (probado con 3.14)
- Node.js 18+
- (Opcional) Clave gratis de Gemini: https://aistudio.google.com/apikey — sin ella la app
  funciona igual (categorización por fallback y chat en modo degradado).

## Arranque (dos comandos)

### 1) Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # opcional: pon GEMINI_API_KEY
uvicorn app.main:app --reload --port 8000
```

Al primer arranque la BD (`backend/data/finanzas.db`) se crea y **se siembra
automáticamente** con ~3 meses de datos de ejemplo. Solo ocurre una vez: después de
"Empezar de cero", la app sigue vacía aunque se reinicie el backend.

### 2) Frontend (otra terminal)

```bash
cd frontend
npm install
cp .env.example .env        # VITE_API_BASE_URL=http://localhost:8000
npm run dev
```

Abre el frontend (Vite suele servir en http://localhost:5173).

## Variables de entorno

`backend/.env`:

| Variable | Descripción | Por defecto |
|----------|-------------|-------------|
| `GEMINI_API_KEY` | Clave de Gemini (vacío ⇒ chat degradado + fallback de categorías) | — |
| `GEMINI_MODEL` | Modelo de Gemini | `gemini-2.5-flash` |
| `DEFAULT_CURRENCY` | Moneda única de la demo (ISO 4217) | `COP` |
| `TIMEZONE` | Zona horaria que define "hoy" y el mes actual | `America/Bogota` |
| `DB_PATH` | Ruta del archivo SQLite | `backend/data/finanzas.db` |

`frontend/.env`: `VITE_API_BASE_URL` (URL del backend).

## Pruebas

```bash
cd backend && pytest -q
```

Cubre utilidades de dinero, cálculos financieros (totales, presupuestos, metas), reportes,
fallback de categorización, importación, chat, API y privacidad de logs. La IA se prueba solo con
respuestas simuladas: los tests nunca llaman a Gemini.

## Sembrar / reiniciar datos

```bash
cd backend && python -m scripts.seed          # siembra datos de ejemplo
cd backend && python -m scripts.seed --reset  # borra datos de usuario y re-siembra
```

Desde la UI: **"Recargar datos de ejemplo"** y **"Empezar de cero"** (en Transacciones).

## Arquitectura

```
backend/app/
  money.py, text.py, clock.py, config.py, db.py, schemas.py, errors.py, logging_util.py
  repositories/   # acceso a datos (SQL explícito, sin ORM)
  services/       # finance.py (CÁLCULOS puros y testeados), reports, categorize, chat, question_parser, importer, seed
  llm/gemini.py   # adaptador de IA (degrada sin lanzar)
  routers/        # endpoints FastAPI
frontend/src/
  api/client.ts, lib/format.ts (solo presentación), types.ts
  pages/          # Dashboard, Transactions, Budgets, ImportPage, Chat
```

Separación deliberada de cálculo (`services/finance.py`), acceso a datos (`repositories/`)
e IA (`llm/gemini.py`) para cumplir precisión y testabilidad.

## Prototipo previo (Node.js)

La carpeta `legacy-node/` conserva el prototipo Node original (adaptador `llm.js` y
`categorizar.js`, con su propio `package.json`) como referencia histórica; no se extiende.
El backend activo es Python.

## Licencia

[MIT](LICENSE)
