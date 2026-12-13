"""search_path is set after connecting, since poolers drop the `options` startup parameter."""

import pytest

from meraglym.db import session


class _Conn:
    def __init__(self):
        self.executed = []
        self.commits = 0

    def execute(self, query):
        self.executed.append(query.as_string(None))

    def commit(self):
        self.commits += 1


@pytest.mark.parametrize(
    ("url", "env_schema", "expected"),
    [
        ("postgresql://u:p@h:5432/db?schema=meraglym", None, "meraglym"),
        ("postgresql://u:p@h:5432/db?schema=meraglym", "other", "meraglym"),
        ("postgresql://u:p@h:5432/db", "meraglym", "meraglym"),
        ("postgresql://u:p@h:5432/db", None, None),
    ],
)
def test_get_schema(monkeypatch, url, env_schema, expected):
    monkeypatch.setenv("DATABASE_URL", url)
    if env_schema:
        monkeypatch.setenv("DATABASE_SCHEMA", env_schema)
    else:
        monkeypatch.delenv("DATABASE_SCHEMA", raising=False)
    assert session.get_schema() == expected


def test_apply_schema_sets_quoted_search_path(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h:5432/db?schema=meraglym")
    conn = _Conn()
    session.apply_schema(conn)
    assert conn.executed == ['SET search_path TO "meraglym"'] and conn.commits == 1


def test_apply_schema_without_schema_does_nothing(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h:5432/db")
    monkeypatch.delenv("DATABASE_SCHEMA", raising=False)
    conn = _Conn()
    session.apply_schema(conn)
    assert conn.executed == [] and conn.commits == 0
