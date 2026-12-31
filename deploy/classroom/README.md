# Temporary classroom deployment

The classroom Dockerfile runs a single web service. Build from the repository root with
`docker build -f deploy/classroom/Dockerfile -t dailyhello-classroom .`.
The repository's top-level `render.yaml` describes a separate multi-service option.
Do not apply that Blueprint to this instance.

| Setting | Classroom selection |
|---|---|
| Runtime | Docker, context `.`, Dockerfile `deploy/classroom/Dockerfile` |
| Plan and location | Free web service, Singapore, manual deploys |
| Public routes | Compiled React app and core API on the same HTTPS origin |
| Health | `/readyz` checks the sample centre in PostgreSQL. `/api/health` checks the API process. |
| Internal services | Hawker directory over authenticated loopback HTTP. PostgreSQL through a private Unix socket. |

Set three private runtime values in the service environment. Use a distinct `CLASSROOM_PASSWORD` of 16–128
characters, a new six-digit `CLASSROOM_PIN` and an independent random `SERVICE_TOKEN` of at least 32 characters.
Keep the service token with the operator. Do not put any of these values in Git or Vite variables. The local
seed credentials cannot be used as classroom defaults. Sign in at `/login` with the assigned sample accounts.
Self-registration is disabled. Use only fictional information.

Each boot migrates a fresh database, creates the 08:00 Singapore sample and starts both API processes. A restart,
redeploy or idle shutdown loses changes and ends sessions. The staff clock runs check-in rules when advanced.
There is no scheduled job, paid disk, external database or SMS provider in this image. Close the family page
after the demo so it stops polling. [Render's free limits](https://render.com/docs/free) apply across the workspace.

Before a presentation, sign in as staff and inspect Today, then use a separate tab to sign in as a senior and
load the lunch menu. A healthy core API alone cannot prove the menu works. A temporary directory request failure
blocks the order. If a server process exits, the supervisor ends the instance and a restart restores the sample.
For a rollback, redeploy a previously tested revision. No previous sample edits can be recovered.
