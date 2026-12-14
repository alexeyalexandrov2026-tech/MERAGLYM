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

## Install on Android or iPhone

The web app installs on a phone like a normal app (a PWA): its own icon on the
home screen, full screen without the address bar, no app store needed. It
updates itself together with the site and shows an offline page when there is
no connection.

- **Android (Chrome, Edge, Samsung Internet):** open
  https://meraglym.gorgona-one.com and press **INSTALL** on the home screen
  card, or browser menu (⋮) → **Install app** / **Add to Home screen**.
- **iPhone / iPad (Safari):** open the site, tap **Share** (the square with an
  arrow) → **Add to Home Screen** → **Add**.

### Установка на телефон (по-русски)

- **Android (Chrome, Edge, Samsung Internet):** откройте
  https://meraglym.gorgona-one.com и нажмите **УСТАНОВИТЬ** в карточке на главной
  или меню браузера (⋮) → «Установить приложение» / «Добавить на главный экран».
- **iPhone / iPad (Safari):** откройте сайт, нажмите «Поделиться» (квадрат со
  стрелкой) → «На экран „Домой“» → «Добавить».

Files: `src/app/manifest.ts` (app manifest), `public/sw.js` (service worker:
caches static files and the offline page, never `/api/*`), `public/offline.html`,
`public/icons/`, `src/components/InstallApp.tsx` (install card; hidden in the
desktop build and once installed).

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

## Cloudflare Containers (job worker)

`workers/job-runner` runs the Python worker image (`python/Dockerfile`) on
Cloudflare Containers. A cron trigger fires every minute; one container runs
`python -m meraglym.etl.worker --once`, which reaps lost jobs, runs every job
that is runnable now and exits. The pass at minute 0 (UTC) also purges expired
data. A job therefore starts up to a minute after it is queued.

The `Deploy job runner` workflow deploys it on pushes to `main` that touch
`python/` or `workers/job-runner/` (building the image needs Docker). It needs
the repository secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts and Containers:
Edit) and `CLOUDFLARE_ACCOUNT_ID`, and is skipped without them. Set the Worker
secrets once:

```bash
npx wrangler secret put DATABASE_URL -c workers/job-runner/wrangler.jsonc
npx wrangler secret put RU_PROXY_URL -c workers/job-runner/wrangler.jsonc   # optional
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

## Tool catalog (imported lists)

`data/catalog/catalog.json` is the full catalog: the OSINT Framework tree
(`public/arf.json`) plus ~26k tools from 46 awesome lists and the curated
CIS/OSINT catalog (`data/sources/cis-osint-71.md`). Every tool carries a short
description, a 1-3 step instruction and a PowerShell command; GitHub projects
also carry stars, last activity and an archived flag. Archived projects and
projects with no activity for 3 years are hidden in a category unless the
reader ticks "show archived and abandoned".

Rebuild it with the scripts in `scripts/catalog/` (Python 3.11+, stdlib only;
`gh` signed in for the GitHub API). `W` is any work folder:

```bash
python -I scripts/catalog/fetch_lists.py $W/awesome                     # README of every list in LISTS (GITHUB_TOKEN helps)
python -I scripts/catalog/parse_lists.py $W/awesome $W/raw.jsonl
python -I scripts/catalog/build_catalog.py urls $W                      # GitHub URLs already in the tree
python -I scripts/catalog/github_meta.py $W/raw.jsonl $W/github_meta.json
python -I scripts/catalog/github_meta.py $W/extra.jsonl $W/github_meta.json
python -I scripts/catalog/registry_match.py $W/github_meta.json $W/registry.json
python -I scripts/catalog/winget_index.py <winget-pkgs checkout> $W/winget.json
python -I scripts/catalog/build_catalog.py build $W
```

The winget index needs only the locale manifests: `git clone --depth 1
--filter=blob:none --no-checkout https://github.com/microsoft/winget-pkgs`, then
`git sparse-checkout set --no-cone '/manifests/**/*.locale.en-US.yaml'` and
`git checkout`. A winget command is used only when a package's `PackageUrl` is
the tool's own URL; a pip/npm/cargo command only when the package names the
tool's repository as its source.

Load it into a database with the `ingest_arf` job (`file_path` set to the raw
GitHub URL of `data/catalog/catalog.json`) or locally with
`python -m meraglym.etl.ingest_arf --file data/catalog/catalog.json`. The
desktop seed database is built from it. Ingesting the plain OSINT Framework
tree later keeps the install fields and ratings.

**Weekly refresh.** `.github/workflows/catalog-refresh.yml` runs these steps
every Monday at 01:00 UTC (or on demand) and publishes `catalog.json` and the
registry matches to the `catalog-data` branch, never to `main`; it refuses to
publish a catalogue with fewer than 20,000 tools. The job runner has
`CATALOG_URL` pointing at that file: from Monday 06:00 UTC, the first worker
pass that finds no ingest of it since then queues one (only if the file is
reachable). New tools appear and stars, activity and archived flags update;
tools dropped from a list stay until removed by hand. Remove `CATALOG_URL`
from `workers/job-runner/wrangler.jsonc` to stop the weekly ingest.

## OSINT jobs (web UI + API)

The **Jobs** panel queues OSINT adapter runs for the Python worker
(`python -m meraglym.etl.worker`), which polls the `Job` table.

Every job belongs to a **case**: an investigation with a title and the legal
basis for collecting data about its subject. Who queued a job, who opened its
result, and every change to cases and accounts is written to the `AuditLog`
table. Personal data is deleted after `DATA_RETENTION_DAYS` (see
`python/README.md`).

**Sign-in** (`AUTH_MODE`):

- `token` (default; always in the desktop app): one shared admin token,
  `JOBS_ADMIN_TOKEN` (>= 16 chars), sent as `x-admin-token`, acts as ADMIN.
  Without it the jobs API is disabled (503). Repeated wrong tokens are locked
  out for 10 minutes per client IP.
- `supabase`: people sign in with Supabase Auth (email and password, or an
  email link) in the Jobs panel. Set `SUPABASE_URL` and
  `SUPABASE_PUBLISHABLE_KEY` (the public anon/publishable key) on the server,
  and `AUTH_BOOTSTRAP_ADMIN_EMAIL` for the first administrator. Turn on email
  confirmation in the Supabase project, and add the site's URL (e.g.
  `https://meraglym.gorgona-one.com`) under Authentication → URL Configuration
  → Redirect URLs, or email sign-in links will not return to the site. Use
  asymmetric JWT signing keys (the default for new projects): the server then
  verifies sessions locally; with the legacy shared secret every API request
  asks Supabase Auth. The page's Content-Security-Policy allows
  `https://*.supabase.co`; a self-hosted or custom-domain project must have
  `SUPABASE_URL` set at build time so its origin is allowed too. A new account is a VIEWER (catalog
  only); an ADMIN makes it an ANALYST (own cases and jobs) or ADMIN in the
  Users list. The admin token is not accepted in this mode.

API:

- `POST /api/cases` `{"title", "legalBasis"}` opens a case (ANALYST);
  `GET /api/cases` lists your cases (all for ADMIN);
  `PATCH /api/cases/<id>` `{"status": "CLOSED" | "OPEN"}`.
- `POST /api/jobs` `{"adapter": "<identifier>", "target": "<value>", "caseId": <id>}`
  creates a `PENDING` job in an open case of yours (with the admin token
  `caseId` may be left out). Adapters and input validation live in
  `src/lib/jobAdapters.ts`. Rate limits: `JOBS_RATE_PER_MINUTE` (default 10,
  global) and `JOBS_MAX_QUEUED` (default 50).
- `GET /api/jobs` returns `{"counts": {...}, "jobs": [...]}`: counts by status
  for everyone; for an ANALYST or ADMIN also the latest 50 jobs they may see,
  without results (`jobs` is `null` otherwise).
- `GET /api/jobs/<id>` returns one job with its result and logs the read.
- `GET/PATCH /api/admin/users` (ADMIN): roles and blocking.
- `DELETE /api/entities/<id>` (ADMIN) erases an entity with its observations.
- `POST /api/refresh` (ADMIN) reloads the catalog tree.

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
