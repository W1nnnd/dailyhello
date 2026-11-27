FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

# Install dependencies listed in pyproject.toml (runtime + dev) before copying code,
# so the layer is cached until dependencies change.
COPY pyproject.toml .
RUN python -c "import tomllib; p = tomllib.load(open('pyproject.toml', 'rb'))['project']; \
print('\n'.join(p['dependencies'] + p['optional-dependencies']['dev']))" > /tmp/requirements.txt \
    && pip install --no-cache-dir -r /tmp/requirements.txt

COPY . .
EXPOSE 8000
# Migrations run as the owner role (DATABASE_OWNER_URL); the app itself connects as the runtime role (DATABASE_URL).
# With DEMO_MODE on (the deployed demo), the demo centre is built if there is none; with it off, nothing is seeded.
CMD ["sh", "-c", "alembic upgrade head && python -m app.seed.reset_demo --if-missing --if-demo-mode && uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT:-8000}"]
