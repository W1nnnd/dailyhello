# DailyHello

A care check-in platform for one Active Ageing Centre in Singapore. Seniors who live alone check in each morning;
a missed check-in is passed to their family and then to centre staff. Seniors can also order a hawker meal, and
donors pledge goods that the centre gives out. This is a coursework prototype: every person and record in it is fictional.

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
(`python -m app.seed.reset_demo --if-missing`). `docker-compose.yml` also sets `DEMO_MODE: "true"`, as the deployed
demo does, which turns on the reset route described under Deploy. To wipe and rebuild it before a rehearsal or a recording:

```bash
docker compose exec core-api python -m app.seed.reset_demo
```

It runs as the database owner, deletes only the demo centre and everything in it (other centres are never touched),
rebuilds it, and sets the demo clock to 08:00 Singapore time today. It prints the logins:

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
08:30 (Mdm Tan checks in), 10:00 (Mr Lim's daughter is told), 11:00 (the centre is alerted), and Real time to go back.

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

## Deploy (cost: zero)

Everything runs on free plans: three Render services (from `render.yaml`) and one Neon database. Keep them running
until at least 28 February 2027 (submission, Q&A and the marking period).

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

Both scheduled workflows are switched off in GitHub until the app is deployed. Once the secrets are set, switch each
back on: **Actions → Tick → Enable workflow**, and the same for **Reset demo data**. From a terminal:
`gh workflow enable tick.yml` and `gh workflow enable reset-demo.yml`.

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

Two GitHub Actions workflows call core-api with the `X-Service-Token` header:

| Workflow | File | When (UTC) | Singapore time | What it does |
|---|---|---|---|---|
| Tick | `.github/workflows/tick.yml` | `*/10 0-7 * * *` | every 10 minutes, 08:00 to 15:59 | `POST /api/internal/tick`: tells family about a missed check-in, alerts the centre when family has not replied in 60 minutes, opens a case for a missed check-in of the last three days that no run reached, voids stale pledges |
| Reset demo data | `.github/workflows/reset-demo.yml` | `55 23 * * *` | 07:55 every day | `POST /api/internal/reset-demo`: rebuilds the demo centre with its clock at 08:00 |

So each morning the demo starts again at 08:00 with only Mdm Tan and Mr Lim still to check in, and a visitor during
the day sees the alerts arrive in real time. Both can also be started by hand from the Actions tab.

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
- Text messages are simulated: nothing is really sent. Staff see every message in the Outbox.

## Privacy

- Only what the centre needs to look after a senior is stored: contact details, family contacts, check-ins, meals and requests.
- Every time staff open a senior's record, it is written to the audit log.
- Mood and staff notes are for centre staff only; volunteers, family and donors never see them.

## Known limits

- One centre only.
- Text messages are simulated (see the Outbox).
- A senior's SVY21 coordinates are typed in by hand, from OneMap.
- The scheduled tick runs only from 08:00 to 16:00 Singapore time (see above).
- A family contact cannot be removed or replaced once added. A contact linked by mistake keeps seeing that senior's
  check-ins until the link is deleted in the database.
- Chinese uses the device's own fonts; no Chinese font is downloaded, so the shapes of the characters differ a
  little from one device to another.
- A message that was already sent stays in the language it was written in. The Outbox shows what was sent, so a
  person who changes language later still reads older messages in the old one.
- Hawker centre names are not translated: a Chinese reader sees them as NEA publishes them. Anything a person typed
  (a name, a note, an address) is shown as it was typed.
- The Chinese wording was written without a review by a second reader.
- The activity log shows the latest 200 entries only, and cannot be filtered by senior or by action. A centre with
  many seniors fills that in less than a day.
