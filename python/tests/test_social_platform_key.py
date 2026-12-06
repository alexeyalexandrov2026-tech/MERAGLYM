import pytest

from meraglym.osint.general.social import platform_key


@pytest.mark.parametrize(
    "url,fallback,expected",
    [
        ("https://github.com/johndoe", "GitHub", "github.com"),  # maigret: site name + profile URL
        ("https://www.reddit.com/user/johndoe", "Reddit", "reddit.com"),
        ("https://github.com/johndoe", "https://github.com/johndoe", "github.com"),  # social-analyzer: link only
        (None, "SomeSite", "somesite"),  # no URL: fall back to the site name
        ("", "Other Site ", "other site"),
    ],
)
def test_platform_key(url, fallback, expected):
    assert platform_key(url, fallback) == expected
