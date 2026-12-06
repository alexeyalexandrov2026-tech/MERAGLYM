import pytest

from meraglym.osint.cis import mvd
from meraglym.osint.cis.mvd import MvdAdapter

# Synthetic page: the same card linked twice, two namesakes, and names that
# only contain the surname as a substring.
FAKE_HTML = """
<div class="bs-item"><a href="/wanted/person/1">ИВАНОВ ИВАН ИВАНОВИЧ</a></div>
<div class="bs-item"><a href="/wanted/person/1">ИВАНОВ   ИВАН ИВАНОВИЧ</a></div>
<div class="bs-item"><a href="/wanted/person/2">ИВАНОВ ИВАН ПЕТРОВИЧ</a></div>
<div class="bs-item"><a href="/wanted/person/3">ИВАНОВА МАРИЯ ИВАНОВНА</a></div>
<div class="bs-item"><a href="/wanted/person/4">ИВАНОВСКИЙ ПЁТР</a></div>
<div class="bs-item"><a href="/wanted/person/5">СЕМЁНОВ ИВАН</a></div>
"""


class _FakeResponse:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        return None


class _FakeClient:
    def __init__(self, html):
        self.html = html
        self.calls = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, params=None):
        self.calls.append((url, params))
        return _FakeResponse(self.html)


@pytest.fixture
def fake_site(monkeypatch):
    client = _FakeClient(FAKE_HTML)
    monkeypatch.setattr(mvd, "ru_http_client", lambda **kwargs: client)
    return client


@pytest.mark.asyncio
async def test_full_name_matches_whole_words_and_keeps_namesakes_apart(fake_site):
    obs = await MvdAdapter().execute({"value": "Иванов Иван"})
    values = [o["entity_value"] for o in obs]
    assert values == [
        "ИВАНОВ ИВАН ИВАНОВИЧ (/wanted/person/1)",
        "ИВАНОВ ИВАН ПЕТРОВИЧ (/wanted/person/2)",
    ]
    assert all(o["confidence"] == 0.7 for o in obs)
    assert obs[0]["metadata"]["full_name"] == "ИВАНОВ ИВАН ИВАНОВИЧ"
    assert obs[0]["metadata"]["url"].endswith("/wanted/person/1")
    assert "namesake" in obs[0]["metadata"]["match"]
    assert fake_site.calls[0][1] == {"last_name": "Иванов", "first_name": "Иван"}


@pytest.mark.asyncio
async def test_surname_only_is_not_a_substring_match_and_has_low_confidence(fake_site):
    obs = await MvdAdapter().execute({"value": "Иванов"})
    paths = [o["metadata"]["url"].rsplit("/", 1)[-1] for o in obs]
    assert paths == ["1", "2"]  # not ИВАНОВА (3) or ИВАНОВСКИЙ (4)
    assert all(o["confidence"] == 0.4 for o in obs)


@pytest.mark.asyncio
async def test_yo_and_e_are_the_same_letter(fake_site):
    obs = await MvdAdapter().execute({"value": "Семенов"})
    assert [o["metadata"]["full_name"] for o in obs] == ["СЕМЁНОВ ИВАН"]


@pytest.mark.asyncio
async def test_input_without_letters_is_rejected(fake_site):
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        await MvdAdapter().execute({"value": "--- ..."})
