# Manual checks

Scripts for trying adapters by hand against real services. They are not part
of the test suite (`uv run pytest` does not collect them) and they need the
external tools, API keys and network access described in `python/README.md`.

| Script | What it does |
| :--- | :--- |
| `e2e_smoke.py` | Runs every registered adapter once with a sample input. |
| `check_conn.py` | Connects to `DATABASE_URL` and runs `SELECT 1`. |
| `check_<adapter>.py` | Runs one adapter with a sample input. |

Run from `python/`, for example `uv run python scripts/manual/check_conn.py`.
Do not commit their output: it can contain personal data.
