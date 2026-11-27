#!/usr/bin/env bash
# 一条命令跑完全部测试。电脑上只需要装好 Docker。
set -euo pipefail
cd "$(dirname "$0")"
# A separate compose project, so tests never touch (or stop) your local development stack and its data.
export COMPOSE_PROJECT_NAME=dailyhello-test
trap 'docker compose down -v >/dev/null 2>&1' EXIT
docker compose build core-api hawker-directory
docker compose up -d --wait db
# The migrations apply to an empty database, and the models match them: a model changed without its migration
# (or the other way round) stops the run here.
docker compose run --rm --no-deps core-api sh -c "alembic upgrade head && alembic check"
# Business rules (app/domain) must stay at least 80% covered.
docker compose run --rm --no-deps core-api sh -c "pytest --cov=app --cov-report=term-missing && coverage report --include='app/domain/*' --fail-under=80"
docker compose run --rm --no-deps hawker-directory pytest
docker compose run --rm --no-deps frontend sh -c "npm ci && npm run typecheck && npm test -- --run && npm run build"
echo "ALL TESTS PASSED"
