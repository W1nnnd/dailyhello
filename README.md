# DailyHello

A care platform for an Active Ageing Centre in Singapore that looks after seniors living alone:
daily check-in with escalation, meals from the nearest hawker centre, and in-kind donations.
This is a coursework prototype.

- Design: [docs/原型设计.md](docs/原型设计.md)
- Development plan: [docs/开发计划.md](docs/开发计划.md)

## Parts

| Part | Folder | Host port | What it does |
|---|---|---|---|
| frontend | `frontend/` | 5174 | React single-page app |
| core-api | `services/core-api/` | 8100 | FastAPI; all business rules, permissions and the only database access |
| hawker-directory | `services/hawker-directory/` | 8101 | FastAPI; nearest-hawker lookup, called only by core-api with a service token |

The database (`db`) publishes no host port.

## Run locally

You only need Docker.

```bash
docker compose up --build
```

- Frontend: http://localhost:5174
- core-api: http://localhost:8100/api/health
- hawker-directory: http://localhost:8101/health

## Run all tests

```bash
./run_tests.sh
```

It builds the images, starts a test database, runs the core-api tests (domain coverage at least 80%) and the
hawker-directory tests, then type-checks, tests and builds the frontend. The last line is `ALL TESTS PASSED`
when everything passes. Tests run in their own Docker Compose project (`dailyhello-test`), so they never touch
your local data.
