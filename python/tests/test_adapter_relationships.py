"""Relationships reported by adapters (synthetic records only)."""
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

from meraglym.osint.cis import egrul
from meraglym.osint.general import social


def _hit(**fields):
    base = {"inn": "7700000000", "ogrn": "1027700000000", "kpp": None, "name_full": "ООО «Пример»",
            "name_short": "Пример", "address": "г. Москва, ул. Примерная, д. 1", "okved_code": None,
            "okved_name": None, "director_name": "Иванова Анна Петровна", "director_position": "Генеральный директор",
            "registration_date": None, "liquidation_date": None, "is_individual": False}
    base.update(fields)
    return SimpleNamespace(**base)


def _run_egrul(monkeypatch, hits):
    monkeypatch.setattr(egrul, "import_client", lambda *a: None)

    async def fake_call(*args):
        return hits

    monkeypatch.setattr(egrul, "call", fake_call)
    monkeypatch.setattr(egrul, "to_dict", lambda h: dict(vars(h)))
    return asyncio.run(egrul.EgrulAdapter().execute({"value": "7700000000"}))


def test_egrul_company_has_its_address_and_its_head(monkeypatch):
    obs = _run_egrul(monkeypatch, [_hit()])
    company = next(o for o in obs if o["entity_type"] == "Company")
    assert company["relationships"] == [{"type": "REGISTERED_AT", "target_type": "Location",
                                         "target_value": "г. Москва, ул. Примерная, д. 1", "confidence": 0.95}]
    person = next(o for o in obs if o["entity_type"] == "Person")
    # The value names the company, so namesakes heading other companies stay apart.
    assert person["entity_value"] == "Иванова Анна Петровна (руководитель, ИНН 7700000000)"
    assert person["metadata"]["position"] == "Генеральный директор"
    assert person["relationships"] == [{"type": "DIRECTOR_OF", "target_type": "Company",
                                        "target_value": "7700000000", "confidence": 0.95}]


def test_egrul_entrepreneur_or_missing_head_adds_no_person(monkeypatch):
    obs = _run_egrul(monkeypatch, [_hit(is_individual=True), _hit(inn="7700000001", director_name=None, address="")])
    assert [o["entity_type"] for o in obs] == ["Company", "Company"]
    assert "relationships" not in obs[1]


def test_social_username_links_to_each_account(monkeypatch):
    monkeypatch.setattr(social, "find_executable", lambda name, env: "/bin/maigret" if name == "maigret" else None)
    report = {
        "GitHub": {"url_user": "https://github.com/jdoe_test", "status": {"status": "Claimed"}},
        "Reddit": {"url_user": "https://www.reddit.com/user/jdoe_test", "status": {"status": "Claimed"}},
        "Nowhere": {"url_user": "https://nowhere.example/jdoe_test", "status": {"status": "Available"}},
    }

    async def fake_run_tool(argv, timeout, cwd=None):
        Path(cwd, "report_jdoe_test_simple.json").write_text(json.dumps(report))
        return 0, "", ""

    monkeypatch.setattr(social, "run_tool", fake_run_tool)
    obs = asyncio.run(social.SocialMediaAdapter().execute({"value": "jdoe_test", "engines": ["maigret"]}))
    accounts = [o for o in obs if o["entity_type"] == "Account"]
    username = next(o for o in obs if o["entity_type"] == "Username")
    assert len(accounts) == 2
    assert username["entity_value"] == "jdoe_test"
    assert {r["target_value"] for r in username["relationships"]} == {o["entity_value"] for o in accounts}
    assert {r["type"] for r in username["relationships"]} == {"HAS_ACCOUNT"}
