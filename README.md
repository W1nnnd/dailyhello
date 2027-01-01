# DailyHello

A care check-in platform for one Active Ageing Centre in Singapore. Seniors who live alone check in each morning;
a missed check-in is passed to their family and then to centre staff. Seniors can also order a hawker meal, and
donors pledge goods that the centre gives out. This is a coursework prototype: every person and record in it is fictional.

- Design: [docs/原型设计.md](docs/原型设计.md)
- Development plan: [docs/开发计划.md](docs/开发计划.md)

## Classroom build and current source

The [classroom build](https://github.com/W1nnnd/dailyhello/tree/7ec343e4a3a62a856e4616a9dac512fc15a130dd) runs in a
[single Docker service](deploy/classroom/README.md) with separate credentials and fictional records.
The sample resets when the service restarts. Staff advance its clock to trigger checks.
No scheduled job or outbound SMS is required.

The current source accepts a family reply only for an open case with a family notice on the current
Singapore date. After midnight an old tab asks the relative to contact the centre. Staff can still
follow up the previous case. See the [API tests](services/core-api/tests/api/test_family_day.py)
and [family page tests](frontend/src/pages/FamilyPage.test.tsx).

## CN7021 rehearsal

Use Docker with a current Compose plugin (2.24.4 or newer for YAML overrides). Run from this directory.

```bash
./rehearse.sh
```

Open [the rehearsal page](http://127.0.0.1:5175/demo) at that exact address. Each of the five links opens a separate sign-in tab.
Use the [demo credentials](#demo-data). The links fill in fictional identifiers only. The role appears in the
tab title after sign-in. This launcher is available only in the opt-in Vite development environment.

The separate `dailyhello-rehearsal` project exposes only the frontend and [core API](http://127.0.0.1:8102/api/health)
on loopback. On startup, the script checks the frontend and the database-backed centre list. From inside
the core container it checks the demo date and looks for an available lunch menu using the directory token.
Repeat with **`./rehearse.sh check`** while the services are running. This command makes no changes.
An unavailable service or missing menu gives a non-zero exit code. A different opening scene gives a warning
so you can continue a previous rehearsal. The check samples Tan, Lim and Rajan, and does not test sign-in or stock.
Use the lunch option printed by the command if the usual centre is closed. `./rehearse.sh logs` shows startup problems.
`./rehearse.sh stop` stops the rehearsal services. Use `./rehearse.sh resume` to restart existing containers without
a rebuild. Prepare with an internet connection first. Matching dependencies are reused on restart.
Both startup commands keep the previous rehearsal.
**Only when ready to discard that run**, use `./rehearse.sh reset` with the services running. It rebuilds the rehearsal
centre, including all its accounts and history. Close the old role tabs and sign in again. The development database
on the standard stack is separate.

### Optional free SMS test

The app keeps its simulated outbox and in-app alerts. Only a presenter running
[`scripts/demo_sms.py`](scripts/demo_sms.py) in a separate terminal can request one real test.
The script uses Python 3.9+ and its standard library. The demo clock, web app, seed and scheduler cannot send SMS.

1. Preview the generic English message offline with `python3 scripts/demo_sms.py`.
2. During the 10:00 scene, before Mei Ling responds, run `python3 scripts/demo_sms.py --check`.
   Enter the [demo family password](#demo-data) when prompted. This checks the demo API only.
3. Only if you want to receive the test on your **own** Singapore mobile, run
   `python3 scripts/demo_sms.py --send` against the same API. Confirm at the prompt.
   [Textbelt](https://textbelt.com/) receives that number and the fixed test text. No case data is sent.

The script uses the public `textbelt` key and has no automatic retries or paid fallback.
Delivery depends on provider coverage and quota. Check your carrier terms before sending.
You can complete the whole rehearsal using the simulated outbox.
One request attempt per project copy per actual Singapore date is recorded by an empty file in
`output/demo-sms/`, including when the outcome is unknown. The script never marks a message as delivered.
Run its offline tests separately with `python3 -m unittest discover -s scripts -p 'test_demo_sms.py'`.

## Parts

| Part | Folder | Host port | What it does |
|---|---|---|---|
| frontend | `frontend/` | 5174 | React single-page app |
| core-api | `services/core-api/` | 8100 | FastAPI; all business rules, permissions and the only database access |
| hawker-directory | `services/hawker-directory/` | 8101 | FastAPI; nearest-hawker lookup, called only by core-api with a service token |

The database (`db`) publishes no host port.

## Run locally for development

You only need Docker.

```bash
docker compose up --build
```

- Frontend: http://localhost:5174
- core-api: http://localhost:8100/api/health
- hawker-directory: http://localhost:8101/health

## Demo data

A fresh `docker compose up` migrates the database and, if there is no demo centre yet, builds one
(`python -m app.seed.reset_demo --if-missing`). `docker-compose.yml` sets `DEMO_MODE: "true"`, which enables the
reset route described under Deploy. **For the isolated rehearsal on port 5175 use only `./rehearse.sh reset`.**
The following command deletes and rebuilds the demo centre on the **regular development stack**.

```bash
docker compose exec core-api python -m app.seed.reset_demo
```

It runs as the database owner, deletes only the demo centre and everything in it (other centres are never touched),
rebuilds it, and sets the demo clock to about 08:00 Singapore time today (nearest minute offset). It prints the logins:

| Who | Login | Secret |
|---|---|---|
| Staff | `staff@example.com`, `staff2@example.com` | password `demo-pass-2026` |
| Volunteers | `ahmad@example.com` (Ahmad Ismail), `weijie@`, `siti@`, `kumar@example.com` | password `demo-pass-2026` |
| Family | `meiling@example.com` (Lim Mei Ling, Mr Lim's daughter), `weiming@`, `rachel@`, ... `huimin@example.com` (Ng Hui Min, Ng Poh Choo's family contact, reads Chinese) | password `demo-pass-2026` |
| Donors | `donor@example.com`, `donor2@example.com` | password `demo-pass-2026` |
| Seniors | `+6580000001` (Mdm Tan Ah Mei) ... `+6580000008` (Ng Poh Choo, reads Chinese); Mr Lim Boon Huat is `+6580000002` | PIN `246810` |

Today is nearly empty, so the demo script can run from the start: everyone except Mdm Tan and Mr Lim has already
checked in (Chen Mei Hua is away in hospital), Mr Goh answered "not good" so there is one call-back for staff, one
case from an earlier day is open (Rajan Pillai's, from yesterday; he has no family contact) and no meal is ordered.
The 28 days before it hold check-ins, past cases, delivered meals and donation stock.
The secrets in the table are for the demo only. The code has them in one place, the seed file
(`services/core-api/app/seed/demo.py`); no test or other source file repeats them. They are written out here and
in the development plan (`docs/开发计划.md`).

### The demo clock

For a rehearsal or a recording, staff can move the demo centre's clock from the bar at the top of staff pages:
08:30 (Mdm Tan checks in), 10:00 (Mr Lim's daughter is told), 11:00 (the centre is alerted after an hour of silence)
and 12:00 (lunch delivery). Real time restores the actual clock. No clock button undoes transactions.
Select each time in sequence. Jumping straight to 11:00 sends the first family notice at 11:00.

The board, task list, donation records, messages and other role views reload on focus. In the isolated rehearsal,
a successful business change also signals other tabs of the same origin to refetch, even on a split screen.
Only a timestamp crosses tabs. Authentication stays in each tab's session storage. Clients on different devices
do not receive this signal.

### Optional Chrome acceptance test

The browser test creates an order, visits, a pledge and stock movements in a **fresh rehearsal**. Run it before
preparing the five recording tabs. It needs Node 22, Google Chrome and Playwright. The commands below keep the
optional browser tooling in a temporary directory and leave the app's dependencies alone.

```bash
tools_dir=$(mktemp -d)
npm install --prefix "$tools_dir" --no-save playwright@1.62.1
NODE_PATH="$tools_dir/node_modules" node scripts/check-rehearsal.cjs
```

It uses only the isolated local address, opens the five links, submits the real sign-in forms and checks the
handover, lunch, activity log and the donor's view. It never resets data. After a successful test, reset
the rehearsal centre as described above before recording. To capture 23 steps at three widths, use
`scripts/inspect-rehearsal.cjs` **in place of** `scripts/check-rehearsal.cjs` in the command. It runs the same scenario
and saves screenshots and measurements in `output/playwright/story/`.

### Recording the demo in English

The date fields (away dates, a donor's drop-off and expiry dates) are the browser's own date control, so their format
and an empty field's placeholder follow the browser's language, not the app's. On a computer set to another language,
an empty "Expiry date" shows that language's placeholder inside the English page. For an all-English recording, start
the browser in English. On macOS, quit Google Chrome fully first (Chrome → Quit Google Chrome, or Cmd+Q; closing the
windows is not enough), then start it with (macOS Chrome ignores `--lang`):

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" -AppleLanguages "(en-SG)"
```

This sets the language for that Chrome process only; no system setting is changed.

## Languages

The app reads in English and in Simplified Chinese (Singapore usage). Both are complete: every page, every message and
every error. The two demo accounts that read Chinese are Ng Poh Choo and Ng Hui Min, in the demo table above; the
others read English.

- **Where the choice is stored.** A signed-in person's choice is `users.language` (`en` or `zh`, default `en`),
  changed with `PATCH /api/auth/me`. A visitor who has not signed in has it in the browser (`localStorage`, key
  `dh_lang`); a first visit follows the browser's language. Once signed in, the account's language wins.
- **Whose language each sentence follows.** A page and an error follow the reader: the page's language, and for an
  error the first tag of the request's `Accept-Language` header. A text message or an in-app message follows its
  recipient's `users.language`, at the moment it is sent. Away reasons are stored in English and shown in the
  reader's language. Chinese stall and dish names are stored with the English ones (`name_zh` in hawker-directory;
  `dish_name_zh` and `stall_name_zh` on a meal order).
- **Where the words are.** The page: `frontend/src/i18n/en.ts` and `zh.ts` (`zh.ts` must have exactly the keys of
  `en.ts`; the type checker fails otherwise). The server: the catalogue in `services/core-api/app/i18n.py`, one
  entry per sentence with an `en` and a `zh` text.
- **Adding a language.** Write a new dictionary file beside `en.ts`, and give every catalogue entry in `i18n.py` a
  text for it. Then name the language in every place that lists or branches on the pair `en`/`zh`. The list comes
  from searching `frontend/src`, `services/core-api/app` and `services/hawker-directory/app` (not the tests, not
  the dictionaries) for `"zh"` compared with `==`, `===`, `!=` or `!==`, `Record<Lang`, `: Lang`, `: Language`,
  `lang ==`, `name_zh` and `_zh`, and for `"en"` branches. It holds what that search shows, no more.
  - **Types and lists of languages.** Frontend: `Lang`, `LANGS` and `DICTIONARIES` in `frontend/src/i18n/index.tsx`,
    and `Language` in `frontend/src/api/types.ts`. core-api: `Lang` in `app/i18n.py` and `Language` in
    `app/schemas.py`. The language switch and the language fields read `LANGS`, so they need nothing more.
  - **Tables keyed by language.** `SWITCH_TO` in `frontend/src/components/LanguageSwitch.tsx`; `LIST_COMMA` in
    `frontend/src/pages/staff/AuditPage.tsx`; `COMMA` in `frontend/src/pages/staff/TasksPage.tsx`; `MARKS` in
    `frontend/src/pages/staff/TodayPage.tsx`. TypeScript fails to compile until each has the new language.
  - **Branches on one language.** These fall back to English for a language they do not name, and the compiler
    does not warn:
    - frontend: `tidyChinese` in `translate`, `localName`, the saved-value check `isLang` and the browser-language
      detection `browserLang` (all in `i18n/index.tsx`); the `?lang=` check in `frontend/src/main.tsx`; the date
      and time wording in `frontend/src/utils/time.ts`; the line-break helpers in
      `frontend/src/components/Keep.tsx`; the space after the comma in `TodayPage.tsx` (`lang === "en"`).
    - core-api: `request_lang`, `_date` and the spacing rule in `app/i18n.py`; `meal_label` in
      `app/services/meals.py`; the validation-error wording in `app/errors.py` (English is FastAPI's own answer,
      every other language is translated).
  - **Database.** The check constraint `ck_users_language` (`app/models.py`) needs a new migration that widens
    it. A stall's or a dish's name in the new language needs one more column each: `name_zh` in
    hawker-directory (`data/stalls.json`, `app/schemas.py`, `app/main.py`) and its copies on a meal order
    (`stall_name_zh`, `dish_name_zh`: `app/models.py`, `app/schemas.py`, `app/services/meals.py`,
    `app/services/today.py`, the frontend's `api/types.ts` and `localName`), and the demo seed.

  This is more than a dictionary, a catalogue column and a `LANGS` entry.

## Run all tests

```bash
./run_tests.sh
```

It builds the images, starts a test database, applies the migrations to an empty database and checks that the
models match them (`alembic check`), runs the core-api tests (domain coverage at least 80%) and the
hawker-directory tests, then type-checks, tests and builds the frontend. The last line is `ALL TESTS PASSED`
when everything passes. Tests run in their own Docker Compose project (`dailyhello-test`), so they never touch
your local data.

### Replay the volunteer lookup tests

With Node 22, installed frontend dependencies (`cd frontend && npm ci`) and a full clone, run
`bash scripts/replay-dh01.sh` from the repository root. The script extracts two historical versions
into a temporary directory and runs the same three frontend tests against each version. It prints
the directory containing the results. The original build (`c9f4984`) passes routine dispatch and
fails both recovery tests. The classroom build (`7ec343e`) passes all three. These comparisons
use mock responses and run separately from the current regression suite.

## Deployment plan

The following sections describe an **optional alternative** with three Render services and a Neon
database. The live classroom uses [one service](deploy/classroom/README.md). Skip this Blueprint, the database
setup and the scheduled workflows for the classroom. Applying them would create additional resources.
Review plans, quota, access controls and seed credentials before considering a separate deployment.

### 1. Neon database

1. Create a Neon project in **AWS Asia Pacific (Singapore)**. The region cannot be changed later.
2. Create the runtime role with SQL, in Neon's **SQL Editor**, signed in as the owner role. Name it exactly
   `dailyhello_app`: the migrations grant permissions to this name. Choose a password and keep it for step 3.

   ```sql
   CREATE ROLE dailyhello_app LOGIN PASSWORD '<a password you choose>';
   GRANT CONNECT ON DATABASE <database> TO dailyhello_app;
   GRANT USAGE ON SCHEMA public TO dailyhello_app;
   ```

   `<database>` is the database name in the connection string (Neon's first database is `neondb`).

   Do not create this role with the console's "New role" button. A role made there is a member of
   `neon_superuser`, which may write every table, so taking UPDATE and DELETE on the audit log away from it would
   have no effect. A role made with `CREATE ROLE` has only what it is granted. Nothing else is granted by hand: as
   on a local database, the first migration gives `dailyhello_app` read and write on the tables and their sequences
   (also for tables added later) and then takes UPDATE, DELETE and TRUNCATE on `audit_entries` away from it. The two
   `GRANT` lines above are PostgreSQL's defaults, written out so the setup does not depend on them.
3. Two connection strings go to Render. Take the owner's from the Neon console, change its prefix from
   `postgresql://` to `postgresql+psycopg://` and keep `?sslmode=require` (and anything else Neon puts after the `?`):
   - the owner role (for example `neondb_owner`) → `DATABASE_OWNER_URL`
   - the same string with the user and password replaced by `dailyhello_app` and the password from step 2 →
     `DATABASE_URL`

Render's own free PostgreSQL is not used: it expires 30 days after creation.

### 2. Render services

1. Push this repository to GitHub, then in Render choose **New → Blueprint** and select it. Render reads `render.yaml`
   and creates `dailyhello-core-api`, `dailyhello-hawker-directory`, `dailyhello-frontend` and the environment group
   `dailyhello-shared`.
2. When asked, enter `DATABASE_URL` and `DATABASE_OWNER_URL`. Render generates `SECRET_KEY` and `SERVICE_TOKEN`.
   Render also asks for the three URLs in step 3; enter the expected ones shown there (core-api does not start
   without `HAWKER_DIRECTORY_URL`), and correct them in step 3 if Render gave a service a different address.
   `DEMO_MODE` is already `true` in `render.yaml`, so on its first start core-api runs the migrations and builds the
   demo centre.
3. After the first deploy, open each service's **Environment** tab and check or set:
   - core-api `HAWKER_DIRECTORY_URL` = the hawker-directory URL, for example `https://dailyhello-hawker-directory.onrender.com`
   - core-api `FRONTEND_ORIGIN` = the frontend URL, for example `https://dailyhello-frontend.onrender.com`
   - frontend `VITE_API_BASE_URL` = the core-api URL, for example `https://dailyhello-core-api.onrender.com`,
     then redeploy the frontend (the value is read at build time)
4. If Render does not offer Singapore for free services, choose the nearest region it offers and note it here.

Deploys run automatically when `main` changes and CI has passed (`autoDeployTrigger: checksPass`).

core-api's start command runs the migrations, then the demo seed, then the server. If the first deploy fails its
health check, look in the core-api log for the migration or seed step.

### 3. GitHub repository secrets

In the GitHub repository, open **Settings → Secrets and variables → Actions** and add:

- `CORE_API_URL` = the core-api URL with no trailing slash, for example `https://dailyhello-core-api.onrender.com`
- `SERVICE_TOKEN` = the value of `SERVICE_TOKEN` in Render's `dailyhello-shared` environment group

Until both are set, the two scheduled workflows below print a message and stop without error.

The repository review on 3 December 2026 found both scheduled workflows disabled. Check the Actions tab before
relying on either one. Enable them only for a dedicated demo whose data can be replaced each morning.
Local rehearsals use the staff clock and need neither GitHub scheduling nor an external deployment.

### 4. Reset the demo data once

In the GitHub repository, open **Actions → Reset demo data → Run workflow**. This rebuilds the demo centre and sets
its clock to 08:00 Singapore time today. The same can be done from a terminal:

```bash
curl -fsS -X POST "https://dailyhello-core-api.onrender.com/api/internal/reset-demo" -H "X-Service-Token: <SERVICE_TOKEN>"
```

It returns `{"status":"reset"}`. The route only exists while `DEMO_MODE` is on; otherwise it returns 404.

### 5. Check

```bash
curl https://dailyhello-core-api.onrender.com/api/health
```

```bash
curl https://dailyhello-hawker-directory.onrender.com/health
```

Both return `{"status":"ok"}`. Then open the frontend URL and sign in as `staff@example.com`.

Check once that the audit log is protected on the deployed database: connect as the runtime role and try to change
it. Use the `dailyhello_app` connection string with the plain `postgresql://` prefix:

```bash
psql "postgresql://dailyhello_app:<password>@<host>/<database>?sslmode=require" -c "UPDATE audit_entries SET action = action WHERE false"
```

It must answer `ERROR:  permission denied for table audit_entries`. (The statement would change no row even if it
were allowed.) If it answers `UPDATE 0` instead, the role has more rights than it should: it was probably created in
the console. Drop it, create it again with the SQL under "1. Neon database", and then run, as the owner, the grant
and revoke statements at the end of `upgrade()` in the first migration
(`services/core-api/migrations/versions/0001_accounts.py`): a migration that has already run is not run again.

Free services sleep after 15 minutes without traffic; the first request after that can take up to a minute.
Render counts free instance hours per workspace, so they are shared with any other free service in the same
workspace (for example another coursework project).
Open the site a few minutes before a demo or recording.

If the SPA rewrite in `render.yaml` is not applied (refreshing `/staff/outbox` gives a 404), add a rewrite rule
`/*` → `/index.html` under the frontend's **Redirects/Rewrites** settings.

## The scheduled tick and the nightly reset

These workflows are for the optional deployment. They are not configured for the classroom origin.

Two GitHub Actions workflows call core-api with the `X-Service-Token` header:

| Workflow | File | When (UTC) | Singapore time | What it does |
|---|---|---|---|---|
| Tick | `.github/workflows/tick.yml` | `*/10 0-7 * * *` | every 10 minutes, 08:00 to 15:59 | `POST /api/internal/tick`: tells family about a missed check-in, alerts the centre when family has not replied in 60 minutes, opens a case for a missed check-in of the last three days that no run reached, voids stale pledges |
| Reset demo data | `.github/workflows/reset-demo.yml` | `55 23 * * *` | 07:55 every day | `POST /api/internal/reset-demo`: rebuilds the demo centre with its clock at 08:00 |

When enabled and successful, the nightly reset rebuilds the sample with only Mdm Tan and Mr Lim still to
check in. Scheduled runs may be late. Both workflows can also be started by hand once enabled.

The plan says the tick runs every 10 minutes. It is limited to these hours because every Actions run is billed as at
least one minute: 48 tick runs and 1 reset a day is about 1,470 minutes a month, inside the 2,000 free minutes a month of a
private repository, which leaves about 530 minutes for CI runs; a public repository is not charged. Running all day would also keep the free Render
service awake all day.

Limits:

- A check-in window that ends after the last run of the day (15:50 Singapore time) gets no alert that day, and
  neither does any missed check-in on a day the scheduler does not run. The next run, normally 08:00 the next
  morning, opens that day's case and alerts the centre directly, naming the day; the family is not asked a day late.
  The case shows on the board as "Open from an earlier day". A run looks back three days, so a missed check-in is
  dropped only if no tick runs for more than three days after it.
- A family that is asked in the last hour of the tick's day (a window ending between 14:50 and 15:50) and does not
  reply is not followed by the centre's alert message that day: no run is left to send it. The case stays open and
  is on the next morning's board as "Open from an earlier day".
- GitHub may start scheduled runs several minutes late. The tick is safe to run late or twice: a case never gets a
  second family message or a second centre alert.
- In a public repository, GitHub turns off scheduled workflows when the repository has had no activity for 60 days.
  If that happens during the marking period, switch each one back on: Actions tab → the workflow → Enable.

A real deployment would run the tick all day (`*/10 * * * *`) or use a proper scheduler, and would turn `DEMO_MODE`
off and remove the reset workflow.

## Data sources

- Hawker centres: NEA dataset "Hawker Centres", id `d_4a086da0a5553be1d89383cd90d07ecd`, from data.gov.sg.
- Closure dates: NEA dataset "Dates of Hawker Centres Closure", id `d_bda4baa634dd1cc7a6c7cad5f19e2d68`, from data.gov.sg.
- Snapshot taken on 2026-11-26, under the [Singapore Open Data Licence v1.0](https://data.gov.sg/open-data-licence).
  Details: `services/hawker-directory/data/SOURCE.md`.
- Stalls, dishes and prices are simulated; they are not NEA data.
- Staff see simulated SMS in **Outbox → Sent texts** and their own in-app alerts in **Outbox → My notices**. The [optional SMS test](#optional-free-sms-test) is separate and does not change these records.

## Privacy

- Care records include contact details, family contacts, check-ins, meals and requests.
- Volunteer addresses are shown on current assignments only. New task notifications omit addresses. The API masks
  the old English and Chinese assignment formats on read. Previously stored originals remain in the database.
- Donor counts use **Allocated** for goods already reserved or delivered. Allocation alone does not prove delivery.
- The staff register (`GET /api/seniors`) returns only the ID, name, phone, address, check-in start and end,
  dietary flags and contact count. It omits coordinates, weekly credit, consent time and both kinds of notes.
  Opening a full record (`GET /api/seniors/{id}`) writes an audit entry. Staff can retry a failed volunteer
  lookup in Follow up without fetching the profile again.
- Mood and staff notes are for centre staff only; volunteers, family and donors never see them.

## Known limits

- One centre only.
- Text messages are simulated (see the Outbox).
- A senior's SVY21 coordinates are typed in by hand, from OneMap.
- When enabled, the scheduled checks run every ten minutes from 08:00 through 15:50 Singapore time.
- A family contact cannot be removed or replaced once added. A contact linked by mistake keeps seeing that senior's
  check-ins until the link is deleted in the database.
- Chinese uses the device's own fonts; no Chinese font is downloaded, so the shapes of the characters differ a
  little from one device to another.
- A message that was already sent stays in the language it was written in. The Outbox shows what was sent, so a
  person who changes language later still reads older messages in the old one.
- Hawker centre names are not translated: a Chinese reader sees them as NEA publishes them. Anything a person typed
  (a name, a note, an address) is shown as it was typed.
- The Chinese wording was written without a review by a second reader.
- Activity searches only the rows currently loaded by displayed name or action. It starts with 50 entries.
  Show more extends the search to at most 200. Older history requires a separate retrieval tool.
