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

## Demo data

A fresh `docker compose up` migrates the database and, if there is no demo centre yet, builds one
(`python -m app.seed.reset_demo --if-missing`). To wipe and rebuild it before a rehearsal or a recording:

```bash
docker compose exec core-api python -m app.seed.reset_demo
```

It runs as the database owner, deletes only the demo centre and everything in it (other centres are never touched),
rebuilds it, and sets the demo clock to 08:00 Singapore time today. It prints the logins:

| Who | Login | Secret |
|---|---|---|
| Staff | `staff@example.com`, `staff2@example.com` | password `demo-pass-2026` |
| Volunteers | `ahmad@example.com` (Ahmad Ismail), `weijie@`, `siti@`, `kumar@example.com` | password `demo-pass-2026` |
| Family | `meiling@example.com` (Lim Mei Ling, Mr Lim's daughter), `weiming@`, `rachel@`, ... `@example.com` | password `demo-pass-2026` |
| Donors | `donor@example.com`, `donor2@example.com` | password `demo-pass-2026` |
| Seniors | `+6580000001` (Mdm Tan Ah Mei) ... `+6580000008`; Mr Lim Boon Huat is `+6580000002` | PIN `246810` |

Today has no check-ins, cases or meal orders, so the demo script can run from the start. The 28 days before it hold
check-ins, past cases, delivered meals, and donation stock. The seed code is `services/core-api/app/seed/demo.py`.

## Run all tests

```bash
./run_tests.sh
```

It builds the images, starts a test database, runs the core-api tests (domain coverage at least 80%) and the
hawker-directory tests, then type-checks, tests and builds the frontend. The last line is `ALL TESTS PASSED`
when everything passes. Tests run in their own Docker Compose project (`dailyhello-test`), so they never touch
your local data.
