<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# MERAGLYM: project notes for coding agents

There are no LLM calls in this codebase. It is a job queue: `POST /api/jobs`
(`src/app/api/jobs/route.ts`, validation in `src/lib/jobAdapters.ts`) inserts a
row in the `Job` table, and the Python worker (`python/meraglym/etl/worker.py`)
claims it, runs one OSINT adapter from `python/meraglym/osint/` and stores the
results in `Entity` and `Job.result`.

- **What is true is the code and the tests.** `docs/archive/` holds reports an
  earlier autonomous agent wrote about its own work; several of their claims
  are false. Do not cite them as the current state.
- **Adapter list lives in two places.** `ALL_ADAPTER_IDENTIFIERS` in
  `python/meraglym/osint/__init__.py` and `JOB_ADAPTERS` in
  `src/lib/jobAdapters.ts` must match; `python/tests/test_adapter_contract.py`
  fails when they drift.
- **Where a fact came from.** Each adapter result is stored as an `Observation`
  (entity, `Source` = adapter id, time, payload with `job_id`, confidence,
  metadata). An entity's own confidence is the highest any observation gave.
  A job's entities and observations are committed together with its COMPLETED
  status; a failed job leaves none. `CorrelationEngine` is not wired in (see
  its docstring).
- **Errors.** Only messages starting with a prefix in
  `_util.PERMANENT_ERROR_PREFIXES` (e.g. `INVALID_INPUT:`) fail a job at once;
  everything else is retried and keeps its traceback. Prefix deliberate
  bad-input errors; don't rely on a bare `ValueError`.
- **Entities are unique on `(type, value)`.** `EntityResolutionEngine.insert_or_resolve`
  upserts on that key. An adapter that emits an ambiguous type such as `Person`
  must put a record-unique part in `value` (see `mvd.py`, which appends the card
  path), or two different people with the same name become one entity.
- **Access control.** Every protected route calls `requireRole(request, "<ROLE>")`
  (`src/lib/auth.ts`); ownership and validation rules are pure functions in
  `src/lib/roles.ts` (tested in `tests/roles.test.ts`). Anything that changes
  or reveals personal data writes an `AuditLog` entry with `writeAudit`, in the
  same transaction as the change where there is one. Audit entries name
  objects by id; do not put targets or results in them.
- **Retention.** `purge_expired` (worker) clears finished jobs' payload/result/
  error after `DATA_RETENTION_DAYS` and deletes old observations, orphaned
  entities and audit entries. New tables holding personal data need a rule there.
- **Lost jobs are reaped.** A RUNNING job heartbeats while its worker is alive;
  without a heartbeat for `WORKER_STALE_AFTER` seconds it returns to `RETRY` or
  `FAILED` (`reap_stale_jobs`). Settings are in `python/README.md`.
- **Tests.** Web: `npm run lint && npm test`. Python: `cd python && uv run ruff check . && uv run pytest`;
  set `TEST_DATABASE_URL` to a disposable PostgreSQL to also run
  `tests/test_pg_integration.py` (CI does).
- **Schema changes need a migration.** Edit `prisma/schema.prisma`, then
  `npx prisma migrate dev --name <change>`; CI applies `prisma/migrations` to an
  empty database and fails if the result differs from the schema. Keep the
  table DDL in `python/tests/test_pg_integration.py` in step.
- **Personal data.** Job payloads, results and entities can contain personal
  data. Do not commit tool outputs or reports about real people, and do not
  paste them into issues or PRs.
- Third-party tool sources (formerly `staging_archives/`) and tool outputs are
  git-ignored; keep them outside the repository.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
