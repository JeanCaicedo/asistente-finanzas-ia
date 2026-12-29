# Imagen de la demo pública (render.yaml). En local basta con uvicorn, como dice el README.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app app
# Con 0,1 de CPU, compilar en cada arranque se nota.
RUN python -m compileall -q app && useradd --create-home finanzas
USER finanzas

# El código decide la IP de cada visita (ver demo.py), no uvicorn.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --no-proxy-headers"]
