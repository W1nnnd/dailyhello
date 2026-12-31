# One disposable classroom instance. Build from the repository root.
FROM node:22 AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/public public
COPY frontend/src src
RUN VITE_CLASSROOM=true npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN mkdir -p /etc/postgresql-common && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
    && apt-get update && apt-get install -y --no-install-recommends postgresql tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/core
COPY services/core-api/pyproject.toml /deps/core.toml
COPY services/hawker-directory/pyproject.toml /deps/directory.toml
RUN python -c 'from pathlib import Path; import tomllib; print(*sorted({d for f in Path("/deps").glob("*.toml") for d in tomllib.loads(f.read_text())["project"]["dependencies"]}), sep="\n")' > /deps/runtime.txt \
    && pip install --no-cache-dir -r /deps/runtime.txt
COPY services/hawker-directory/app /srv/directory/app
COPY services/hawker-directory/data /srv/directory/data
COPY services/core-api/alembic.ini ./
COPY services/core-api/migrations migrations
COPY services/core-api/app app
COPY deploy/classroom/*.py ./
COPY --from=web /web/dist /srv/web
USER postgres
EXPOSE 10000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python", "start.py"]
