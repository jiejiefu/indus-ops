# 第一階段：建置前端。API 位址留空，代表與網頁同一個來源。
FROM node:22-slim AS frontend
WORKDIR /build
RUN npm install -g pnpm@12.29.0
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN VITE_API_BASE_URL= pnpm exec vite build --base=/

# 第二階段：Python API，同時提供建置好的網頁。
FROM python:3.12-slim
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src/ src/
RUN pip install --no-cache-dir -e ".[server]"
COPY data/synthetic/ data/synthetic/
COPY --from=frontend /build/dist /app/static
RUN useradd --create-home app && mkdir /app/db && chown app /app/db
USER app
ENV INDUS_OPS_STATIC=/app/static \
    INDUS_OPS_DB=/app/db/indus-ops.sqlite3 \
    INDUS_OPS_HOST=0.0.0.0 \
    MPLCONFIGDIR=/tmp/matplotlib
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health')"
CMD ["indus-ops-api"]
