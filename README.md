# Asistente de Finanzas IA (Demo)

[![CI](https://github.com/JeanCaicedo/asistente-finanzas-ia/actions/workflows/ci.yml/badge.svg)](https://github.com/JeanCaicedo/asistente-finanzas-ia/actions/workflows/ci.yml)

Demo de finanzas personales de un solo usuario (sin login) con datos de ejemplo
precargados (~3 meses). **Backend Python/FastAPI + SQLite** concentra TODA la lógica de
cálculo financiero (totales, presupuestos, metas) de forma determinista y con tests en
pytest; la IA (**Google Gemini**, clave por entorno) solo sugiere categorías y redacta las
respuestas del chat — **nunca calcula cifras**. Frontend en **React + Vite + TypeScript**
con Recharts. Si Gemini falla o no hay clave, la app muestra el cálculo exacto y lo dice
("Cálculo exacto, sin IA").

Especificación completa en [`specs/001-finance-assistant/`](specs/001-finance-assistant/)
(spec, plan, contratos OpenAPI, data-model, quickstart).

![Resumen del mes: ingresos menos gastos, gasto por categoría y gráficos de seis meses](docs/capturas/resumen.png)

<details>
<summary>Más capturas: importación y chat</summary>

![Vista previa de una importación CSV](docs/capturas/importacion.png)
![Chat sin clave de IA: cada respuesta trae su cálculo y su fuente](docs/capturas/chat.png)

</details>

Las capturas usan datos inventados.

## Demo en línea

**https://finanzas-jc.onrender.com** (sin registro). Está en el plan gratuito de Render, que apaga
la API cuando nadie la usa: la primera carga puede tardar cerca de un minuto. La página lo avisa y
sigue sola.

Qué cambia frente a la app normal:

- Cada pestaña recibe su propia base SQLite temporal, con seis meses de datos inventados. Nadie ve
  lo que hace otra visita. Se borra a las cuatro horas o antes, si la API se apaga.
- La IA está apagada: las categorías salen de palabras clave y el chat muestra el cálculo exacto.
- Hay límites de uso por IP y de tamaño. Los archivos importados llegan hasta 500 filas y 100 KB, y
  hay uno de ejemplo para no usar datos propios.

Se activa con `DEMO_MODE=true` en el backend ([`demo.py`](backend/app/demo.py)) y
`VITE_DEMO_MODE=true` en el frontend; sin esas variables la app funciona como se describe abajo. El
despliegue está en [`render.yaml`](render.yaml).

## Características

- Registro, listado, edición y borrado de transacciones con datos de ejemplo precargados.
- Categorización automática con IA (con confianza) y **fallback determinista por palabras
  clave**; la corrección del usuario siempre prevalece.
- Resumen del mes con gasto por categoría, ingresos y gastos, y neto de cada mes; cada
  categoría es **trazable** (se abre y muestra los movimientos que la componen) y la suma por categoría
  cuadra con el total.
- Presupuestos mensuales con alertas (cerca del 80% / excedido) y metas de ahorro con
  aportes manuales.
- Chat en lenguaje natural con las mismas cifras del resumen y sus fuentes. Entiende montos
  como "5 millones" o "50 mil" y un mes a la vez ("el mes pasado", "en noviembre"); si algo es
  ambiguo, pregunta. Si la IA redacta un monto que no se calculó (solo se le permite redondear
  menos de 1 % al decir "mil" o "millones"), se descarta su texto y se muestra el calculado.
- Importación CSV/Excel (`.xlsx`) con detección automática de columnas, validación fila a fila y
  aviso de duplicados.
- Precisión exacta de dinero: montos como **enteros en unidades menores (céntimos)**, nunca
  `float`. El frontend no calcula montos; solo los formatea.
- Interfaz adaptable desde 320 px, con tema claro y oscuro, y tipografía servida desde la
  propia app (Commissioner, licencia OFL).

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
- Node.js 18+ (las pruebas del frontend piden 22.18 o superior)
- (Opcional) Clave gratis de Gemini: https://aistudio.google.com/apikey — sin ella la app
  funciona igual (categorías por palabra clave y chat con el cálculo exacto, sin redacción).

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
| `GEMINI_API_KEY` | Clave de Gemini (vacío ⇒ chat sin redacción de IA + categorías por palabra clave) | — |
| `GEMINI_MODEL` | Modelo de Gemini | `gemini-2.5-flash` |
| `DEFAULT_CURRENCY` | Moneda única de la demo (ISO 4217) | `COP` |
| `TIMEZONE` | Zona horaria que define "hoy" y el mes actual | `America/Bogota` |
| `DB_PATH` | Ruta del archivo SQLite | `backend/data/finanzas.db` |
| `CORS_ORIGINS` | Orígenes que pueden llamar a la API, separados por comas | `localhost:5173` |
| `DEMO_MODE` | `true` solo para la demo en línea | apagado |

`frontend/.env`: `VITE_API_BASE_URL` (URL del backend) y `VITE_DEMO_MODE` (solo para la demo en línea).

## Pruebas

```bash
cd backend && pytest -q
cd frontend && npm test
```

El backend cubre utilidades de dinero, cálculos financieros (totales, presupuestos, metas), reportes,
fallback de categorización, importación, chat, API, modo demo y privacidad de logs. La IA se prueba solo con
respuestas simuladas: los tests nunca llaman a Gemini. En el frontend se prueba el formato de
dinero, fechas y ejes, y la espera al servidor de la demo.

## Sembrar / reiniciar datos

```bash
cd backend && python -m scripts.seed          # siembra datos de ejemplo
cd backend && python -m scripts.seed --reset  # borra datos de usuario y re-siembra
```

Desde la UI: **"Recargar datos de ejemplo"** y **"Empezar de cero"** (en Movimientos).

## Arquitectura

```
backend/app/
  money.py, text.py, clock.py, config.py, db.py, schemas.py, errors.py, logging_util.py
  demo.py         # solo demo en línea: base por visita y límites
  repositories/   # acceso a datos (SQL explícito, sin ORM)
  services/       # finance.py (CÁLCULOS puros y testeados), reports, categorize, chat, question_parser, importer, seed
  llm/gemini.py   # adaptador de IA (degrada sin lanzar)
  routers/        # endpoints FastAPI
frontend/src/
  api/client.ts, api/demo.ts (solo demo en línea), lib/format.ts (solo presentación), types.ts, index.css (tokens y estilos)
  components/     # iconos, avisos, diálogos, campos y piezas de los gráficos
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
