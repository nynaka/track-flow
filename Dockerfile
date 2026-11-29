# Stage 1: Build Frontend (React + Vite + Tailwind CSS)
FROM node:22-alpine AS frontend-builder

WORKDIR /build/frontend

COPY src/frontend/package.json src/frontend/package-lock.json ./
RUN npm ci

COPY src/frontend/ ./
RUN npm run build


# Stage 2: Runtime (Python + FastAPI + Alembic + built SPA)
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TRACK_FLOW_DATABASE_URL=sqlite:////app/data/track_flow.db \
    TRACK_FLOW_UPLOAD_DIR=/app/data/uploads \
    TRACK_FLOW_FRONTEND_DIST_DIR=/app/static

WORKDIR /app

COPY src/backend/requirements.txt ./src/backend/requirements.txt
RUN pip install --no-cache-dir -r src/backend/requirements.txt

COPY src/backend ./src/backend
COPY --from=frontend-builder /build/frontend/dist ./static

RUN mkdir -p /app/data/uploads

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)" || exit 1

CMD ["sh", "-c", "alembic -c src/backend/alembic.ini upgrade head && exec uvicorn app.main:app --app-dir src/backend --host 0.0.0.0 --port 8000"]
