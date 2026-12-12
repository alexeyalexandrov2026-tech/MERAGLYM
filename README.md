# MERAGLYM

MERAGLYM is an open-source-intelligence (OSINT) terminal: a Next.js 16 web app for
browsing the OSINT framework tree, full-text search, and a job/worker view, backed
by Prisma. It runs in two shapes from the same codebase:

- **Web app** — server-rendered Next.js against PostgreSQL / Supabase.
- **Windows desktop app** — a self-contained `.exe` (Electron) using an embedded
  SQLite database, requiring no Docker, Node.js, Python, or PostgreSQL on the
  end user's machine.

**Open the web app:** https://meraglym.gorgona-one.com (also
https://meraglym.alexey-alexandrov2026.workers.dev)

## Download for Windows

Windows 10 or 11, 64-bit. The app installs for your user only (no administrator
rights), works offline with its built-in OSINT database, and needs nothing else
installed.

### One command (PowerShell)

Open PowerShell (Start menu → type `PowerShell` → Enter) and paste:

```powershell
irm https://raw.githubusercontent.com/alexeyalexandrov2026-tech/MERAGLYM/main/scripts/install-windows.ps1 | iex
```

It downloads the latest release from
[GitHub Releases](https://github.com/alexeyalexandrov2026-tech/MERAGLYM/releases/latest),
checks the SHA-256 of the archive and of the installer inside it, installs
MERAGLYM and starts it. If a check fails it stops before installing anything.
From 0.2.0 on the app updates itself (see [Updates](#updates)); running the
same command again also installs the latest release. The script is
[`scripts/install-windows.ps1`](scripts/install-windows.ps1); read it before
running it if you like. CI runs this exact command on a clean Windows machine
(`.github/workflows/install-script.yml`).

Options (same script):

```powershell
$s = [scriptblock]::Create((irm https://raw.githubusercontent.com/alexeyalexandrov2026-tech/MERAGLYM/main/scripts/install-windows.ps1))
& $s -Version v0.1.3   # a specific release instead of the latest
& $s -KeepFiles        # also save the archive in your Downloads folder, e.g. to pass on
& $s -Interactive      # show the installer window instead of a silent install
& $s -NoLaunch         # do not start MERAGLYM after installing
```

### Manual download

1. Download `MERAGLYM-<version>-windows-x64.zip` from the
   [latest release](https://github.com/alexeyalexandrov2026-tech/MERAGLYM/releases/latest).
   The archive holds the installer, `SHA256SUMS.txt` and `INSTALL.txt`, so it can
   be passed on as one file.
2. Optional check, in PowerShell in the download folder:

   ```powershell
   Invoke-WebRequest https://github.com/alexeyalexandrov2026-tech/MERAGLYM/releases/latest/download/SHA256SUMS.txt -OutFile SHA256SUMS.txt -UseBasicParsing
   Get-Content SHA256SUMS.txt
   Get-FileHash .\MERAGLYM-*-windows-x64.zip -Algorithm SHA256
   ```

   The hash must equal the one listed for the `.zip`.
3. Unzip it and run `MERAGLYM-Setup-<version>.exe` (`MERAGLYM Setup <version>.exe`
   before 0.2.0). If SmartScreen says
   "Windows protected your PC", click **More info** → **Run anyway** (the
   installer is not code-signed).

Installed to `%LOCALAPPDATA%\Programs\meraglym-open-intelligence\`, user data in
`%APPDATA%\meraglym-open-intelligence\`. Uninstall: Settings → Apps → Installed
apps → MERAGLYM → Uninstall.

### Updates

From version 0.2.0 MERAGLYM updates itself; install it once, and there is no
need to reinstall for later versions. On start and every six hours it checks
[GitHub Releases](https://github.com/alexeyalexandrov2026-tech/MERAGLYM/releases),
downloads a newer version in the background (only the parts that changed) and
then asks **Update and restart** / **Later**. One click installs it and reopens
the app; **Later** installs it the next time you quit. **Updates → Check for
updates…** in the menu checks right away.

Your database is kept. If the new version changes its structure, the first
start after the update carries your data over and keeps the previous file as
`%APPDATA%\meraglym-open-intelligence\meraglym.db.before-update.bak`.

Versions up to 0.1.6 cannot update themselves: install 0.2.0 over them once
(one command above, or the archive); your data stays.

### Установка на Windows (по-русски)

Откройте PowerShell (меню «Пуск» → наберите `PowerShell` → Enter) и вставьте
команду:

```powershell
irm https://raw.githubusercontent.com/alexeyalexandrov2026-tech/MERAGLYM/main/scripts/install-windows.ps1 | iex
```

Команда скачает последнюю версию, проверит SHA-256 архива и установщика,
установит MERAGLYM для текущего пользователя (права администратора не нужны) и
запустит программу. Ярлыки появятся на рабочем столе и в меню «Пуск».

Без командной строки: скачайте архив `MERAGLYM-<версия>-windows-x64.zip` со
[страницы последнего выпуска](https://github.com/alexeyalexandrov2026-tech/MERAGLYM/releases/latest),
распакуйте и запустите `MERAGLYM-Setup-<версия>.exe`. Если Windows покажет
«Система Windows защитила ваш компьютер», нажмите «Подробнее» → «Выполнить в
любом случае». Удаление: Параметры → Приложения → MERAGLYM → Удалить.

**Обновления.** Начиная с версии 0.2.0 переустанавливать программу не нужно.
При запуске и раз в шесть часов она сама проверяет новые версии, скачивает
обновление в фоне и предлагает «Обновить и перезапустить» или «Позже». Одно
нажатие ставит обновление и открывает программу заново; «Позже» — обновление
установится при следующем закрытии. Проверить сразу: меню «Обновления» →
«Проверить обновления…». Ваши данные сохраняются; если в новой версии меняется
структура базы, прежний файл остаётся рядом как
`meraglym.db.before-update.bak`. Версии до 0.1.6 включительно обновляться сами
не умеют: один раз установите 0.2.0 поверх (командой выше или из архива).

## Web app (development)

```bash
npm install
npm run prisma:generate      # generates both the Postgres and SQLite clients
# Point DATABASE_URL at Postgres for remote mode, e.g. via docker compose:
cp .env.example .env         # set POSTGRES_PASSWORD (letters and digits)
docker compose up -d db
export DATABASE_URL="postgresql://meraglym:<POSTGRES_PASSWORD>@localhost:5432/meraglym_osint?schema=public"
npx prisma migrate deploy    # create the tables from prisma/migrations
npm run dev
```

Open http://localhost:3000. A fresh database is empty: load the OSINT tree with
`POST /api/refresh` (needs `JOBS_ADMIN_TOKEN`, see below), e.g.
`JOBS_ADMIN_TOKEN=<16+ chars> npm run dev`, then
`curl -X POST -H "x-admin-token: <token>" http://localhost:3000/api/refresh`.

## Database schema changes

The schema lives in `prisma/schema.prisma` and is applied with migrations in
`prisma/migrations` (CI fails when the two disagree). To change it:

```bash
npx prisma migrate dev --name <change>   # against a development database
```

Deploy with `npx prisma migrate deploy`. A database that was created earlier
with `prisma db push` already has the tables: check that it matches, then
record the baseline once, instead of running it (the production Supabase
database already has this baseline, so `migrate deploy` works there):

```bash
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
npx prisma migrate resolve --applied 0_init
```

## Build targets and database modes

`MERAGLYM_TARGET` is read **at build time** (`next.config.ts`):

- **web** (default — `npm run build`, Docker, Cloudflare/OpenNext, CI): PostgreSQL
  only. The SQLite code path is removed as dead code, so web bundles contain no
  SQLite client or native driver. `better-sqlite3` and its Prisma adapter are
  `optionalDependencies`, so installs succeed even where they can't compile.
- **desktop** (`npm run build:next`, used by the Electron build): supports both
  backends, chosen at runtime by `src/lib/prisma.ts`:

| `MERAGLYM_DB_MODE` | Backend | Driver |
| --- | --- | --- |
| `remote` | PostgreSQL / Supabase | `@prisma/adapter-pg` |
| `local` (default) | embedded SQLite file | `@prisma/adapter-better-sqlite3` |

In a desktop build, if `MERAGLYM_DB_MODE` is unset, a `postgres://`/`postgresql://`
`DATABASE_URL` selects `remote`; otherwise `local` is used, with the database file
taken from `MERAGLYM_SQLITE_PATH`.

To use the production database from the desktop app, set `MERAGLYM_DB_MODE=remote`
and a Supabase `DATABASE_URL` in the environment the app is launched with.

## Docker

The whole stack (PostgreSQL, migrations, web app, job worker):

```bash
cp .env.example .env          # set POSTGRES_PASSWORD and JOBS_ADMIN_TOKEN
docker compose up --build
curl -X POST -H "x-admin-token: <token>" http://localhost:3000/api/refresh   # load the tree
```

PostgreSQL is published on 127.0.0.1 only. The worker image (`python/Dockerfile`)
contains no third-party OSINT tools; jobs for adapters that need one fail with
`EXTERNAL_DEPENDENCY_UNAVAILABLE` until it is provided (see `python/README.md`).

The web image alone:

```bash
docker build -t meraglym-web .
docker run -p 3000:3000 -e DATABASE_URL="postgresql://..." meraglym-web
```

Expose the web container through a reverse proxy that sets `X-Forwarded-For`:
outside Cloudflare, the limit on failed admin-token attempts counts per
address from that header's last entry.

The image uses Node 22 (Next.js 16 needs ≥ 20.9; Prisma 7 needs ^20.19/^22.12).

## Cloudflare Workers (web)

The `meraglym` Worker is built with [OpenNext](https://opennext.js.org/cloudflare)
(`open-next.config.ts`, `wrangler.jsonc`). Cloudflare's Git integration deploys
it on every push to `main`: `wrangler deploy` runs the OpenNext build first
(`build.command` in `wrangler.jsonc`). `DATABASE_URL` comes from the Worker's
settings in the Cloudflare dashboard. `keep_vars` stops deploys from overwriting it.

It serves https://meraglym.gorgona-one.com (a Custom Domain in `routes`;
the deploy creates its DNS record and certificate) and
https://meraglym.alexey-alexandrov2026.workers.dev (`workers_dev: true`, which
must stay explicit because wrangler turns workers.dev off when routes exist).

Version URLs are switched off (`preview_urls: false`). Builds of other branches
upload a version of this Worker, and a version runs with the production
database binding and secrets, so a public URL for it would run unreviewed code
against production data. To preview branches, switch the Worker to Worker
Previews in the dashboard (Settings → Builds); Previews use the `previews` block
in `wrangler.jsonc`, which has no database.

```bash
npm run preview:cf   # build and run the Worker locally (needs DATABASE_URL in .dev.vars)
npm run deploy:cf    # build and deploy manually
```

## Windows desktop app

The desktop build wraps the Next.js standalone server in Electron and ships an
embedded SQLite database seeded with the OSINT framework tree
(`public/arf.json`). The database is copied into the user's writable app-data
directory on first launch. After an update whose schema differs, the server
process rebuilds it from the new seed with the user's rows before opening it
(`electron/dbSchema.ts`). Updates come from GitHub Releases through
`electron-updater` (`electron/main.ts`, `publish` in `electron-builder.yml`);
`MERAGLYM_DISABLE_UPDATES=1` turns them off.

### Run in development

```bash
npm run dev:desktop
```

This starts `next dev` and opens an Electron window pointed at it.

### Build the installer locally (on Windows)

Requires Windows with Node.js 22, plus Python and Visual Studio Build Tools
for npm's native-module install step. Nothing is compiled: `better-sqlite3` v13
ships a prebuilt N-API binary for Windows, which loads under Electron without a
rebuild (an npm `overrides` entry makes the Prisma adapter use that same copy).

```bash
npm ci
npm run dist:win
```

The chain (`build:desktop`) runs, in order:
`prisma:generate` → `build:seeddb` (creates `resources/app.db`) →
`build:next` → `assemble:standalone` → `build:electron`, then
`electron-builder --win`.

The installer is written to `release/MERAGLYM-Setup-<version>.exe`, next to
`latest.yml` and its `.blockmap`, which installed apps read to update.

### Build the installer via CI

The `Desktop (Windows installer)` GitHub Actions workflow builds the `.exe` on a
`windows-latest` runner for every pull request that touches the app, then
installs it from the archive on that runner, searches, starts the app, checks
that a database with an older schema is carried over, and uninstalls it. To
publish a release, bump `version` in `package.json`, then run the workflow
manually (workflow_dispatch) with `release_tag` (e.g. `v0.2.0`, matching that
`version`) and the full `release_sha`: it tags that commit, attaches the
installer, its `.blockmap`, `latest.yml`, the install archive and
`SHA256SUMS.txt`, then downloads the published files and checks their hashes.
Installed apps from 0.2.0 on see the new release within six hours (or at their
next start) and offer to update; the one-command install takes it as well.

## Languages and the Russian catalogue

The interface is in English and Russian. A first-time visitor gets the
language of their browser (`Accept-Language`); the choice in the top-right
switch is kept in the `lang` cookie. `/api/nodes` and `/api/search` take
`?lang=ru`.

Category names and every tool's description, "best for", input, output and
OPSEC note are translated in `src/data/osint.ru.json`, keyed by a hash of the
English text (`src/lib/osintI18n.ts`). Tool names are not translated, and any
text without a translation falls back to English, so a tree refresh never
breaks the page. There are no runtime AI calls: the translations are part of
the repository.

After `public/arf.json` changes, add the new strings:

```bash
npm run i18n:ru -- stats                          # coverage per category
npm run i18n:ru -- list > todo.tsv                # "<n>\t<English>" lines
# write done.tsv with "<n>\t<Russian>" lines for the same numbers
npm run i18n:ru -- merge todo.tsv done.tsv
```

`npm test` fails while any catalogue string lacks a translation.

## OSINT jobs (web UI + API)

The **Jobs** panel queues OSINT adapter runs for the Python worker
(`python -m meraglym.etl.worker`), which polls the `Job` table.

- `POST /api/jobs` with body `{"adapter": "<identifier>", "target": "<value>",
  "caseId": <id>}` creates a `PENDING` job (role ANALYST; see *Access control*).
  Adapters and input validation live in `src/lib/jobAdapters.ts`.
- `GET /api/jobs` lists the latest 50 jobs the caller may see, with result
  counts but not the observations; anonymous callers and VIEWERs get queue
  counts only. `GET /api/jobs/<id>` returns one job with its full result and
  writes a `job.result.view` audit entry.
- Rate limits: `JOBS_RATE_PER_MINUTE` (default 10, global) and
  `JOBS_MAX_QUEUED` (default 50).

## Access control and audit

`AUTH_MODE` chooses how callers are identified (`src/lib/auth.ts`):

- **`token`** (default; Docker, desktop): the shared `JOBS_ADMIN_TOKEN`
  (>= 16 chars), sent as `x-admin-token` (or `Authorization: Bearer`). It acts
  as one ADMIN; without it job creation and `/api/refresh` answer 503. Repeated
  wrong tokens are locked out for 10 minutes per client IP. A case is optional
  for jobs queued with the token.
- **`supabase`**: each person signs in with Supabase Auth (email and password,
  through `POST /api/auth/login`; the session lives in httpOnly cookies on this
  site, so the browser never talks to Supabase and the CSP stays `'self'`). API
  clients may send the Supabase access token as `Authorization: Bearer`.
  Tokens are verified against the project's JWKS
  (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`), so the project needs
  asymmetric JWT signing keys (ES256/RS256); legacy HS256 tokens are refused.
  Settings: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`),
  optionally `SUPABASE_JWT_ISSUER` / `SUPABASE_JWKS_URL`, and
  `AUTH_BOOTSTRAP_ADMIN_EMAIL`: that address becomes ADMIN on its first sign-in
  (its email must be confirmed; keep "Confirm email" on in Supabase).

| Role | May |
| --- | --- |
| VIEWER (every new account) | the catalog and search (also open to anonymous visitors) |
| ANALYST | open cases (`/api/cases`), queue jobs in their own open cases, read those jobs' results |
| ADMIN | everything, plus users (`/api/admin/users`), the audit log (`/api/admin/audit`), `/api/refresh` and `DELETE /api/entities/<id>` |

Every job belongs to a **case** with a stated legal basis; a closed case takes
no new jobs. Sign-ins, case changes, job creation, result views, user changes,
deletions and refused requests are written to the `AuditLog` table (actor,
action, object, case, client address). The worker's retention pass clears the
targets and results of finished jobs after `DATA_RETENTION_DAYS` (180) and
deletes audit entries after `AUDIT_RETENTION_DAYS` (730); see
`python/README.md`.

## Intelligence layer (Python)

An optional Python orchestration/ETL layer lives in `python/` (see
`python/README.md`). It is **not** bundled into the desktop app — the ETL that
populates the OSINT tree is ported to TypeScript (`src/lib/etl/ingestArf.ts`) so
the desktop build needs no Python runtime.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/app` | Next.js App Router pages and API routes |
| `src/lib/prisma.ts` | Mode-aware Prisma client (SQLite / Postgres) |
| `src/lib/auth.ts`, `src/lib/roles.ts`, `src/lib/audit.ts` | Sign-in (token or Supabase), roles and permissions, audit log |
| `src/lib/etl/ingestArf.ts` | TypeScript ARF tree ETL |
| `prisma/schema.prisma` | Postgres schema |
| `prisma/schema.sqlite.prisma` | SQLite schema (desktop build) |
| `electron/` | Electron main + preload |
| `scripts/build-seeddb.ts` | Builds the bundled seed SQLite database |
| `scripts/install-windows.ps1` | One-command Windows download, check and install |
| `electron-builder.yml` | Windows packaging config |

## License / Лицензия

MERAGLYM is proprietary software: **all rights reserved** (see [`LICENSE`](LICENSE);
Russian translation in [`LICENSE.ru.md`](LICENSE.ru.md)). You may read the code,
use the website and install the official Windows releases, and pass the
unmodified installer on free of charge. Copying, modifying, running your own
copy, redistributing or building a product on this code, its design or its
Russian translation requires written permission from the copyright holder.

The tool catalogue (`public/arf.json`) comes from
[OSINT Framework](https://github.com/lockfale/OSINT-Framework) and stays under
its MIT License; see [`NOTICE`](NOTICE). The Windows installer also ships
`THIRD_PARTY_LICENSES.txt` with the licenses of the bundled libraries.

MERAGLYM — закрытое программное обеспечение, **все права защищены**. Можно
читать код, пользоваться сайтом, устанавливать официальные выпуски для Windows
и бесплатно передавать неизменённый установщик. Копировать, изменять,
запускать свою копию, распространять или делать на этом коде, дизайне или
русском переводе свой продукт можно только с письменного разрешения
правообладателя. Каталог инструментов взят из OSINT Framework и остаётся под
лицензией MIT (см. `NOTICE`).
