#!/usr/bin/env bash
# A private copy of the demo centre. Never operate on the regular development project.
set -euo pipefail
cd "$(dirname "$0")"
compose() {
  docker compose -p dailyhello-rehearsal -f docker-compose.yml -f compose.rehearsal.yaml "$@"
}
check_rehearsal() {
  curl -fsS --max-time 3 http://127.0.0.1:5175/demo | grep -q '<title>DailyHello</title>' ||
    { echo "Cannot load the DailyHello frontend on port 5175." >&2; return 1; }
  # Unlike /api/health, the public centre list queries PostgreSQL.
  curl -fsS --max-time 3 http://127.0.0.1:8102/api/centres >/dev/null ||
    { echo "The core API could not list centres. Check core-api and db." >&2; return 1; }
  compose exec -T core-api python -m app.seed.preflight || return 1
  echo "Open http://127.0.0.1:5175/demo"
}
case "${1:-up}" in
  up|resume)
    if [[ "${1:-up}" == "resume" ]]; then
      compose start
    else
      compose up -d --build
    fi
    deadline=$((SECONDS + 180))
    while (( SECONDS < deadline )); do
      if result=$(check_rehearsal 2>&1); then
        echo "$result"
        exit 0
      fi
      sleep 2
    done
    echo "$result" >&2
    echo "Rehearsal unavailable. Check ./rehearse.sh logs" >&2
    exit 1 ;;
  check) check_rehearsal ;;
  reset)
    compose exec -T core-api python -m app.seed.reset_demo
    echo "Reopen the five tabs and sign in again. Old sessions belong to the previous demo." ;;
  stop) compose stop ;;
  logs) compose logs --tail=30 ;;
  *) echo "Usage: ./rehearse.sh [up|resume|check|reset|stop|logs]" >&2; exit 2 ;;
esac
