"""SSRF guard of the metadata adapter: checked address is the one connected to."""
import socket

import httpx
import pytest

from meraglym.osint import _util
from meraglym.osint._util import assert_public_url, pin_request
from meraglym.osint.general.metadata import MetadataAdapter


def _fake_dns(mapping):
    def getaddrinfo(host, port, *args, **kwargs):
        ips = mapping[host]
        if isinstance(ips, Exception):
            raise ips
        return [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))
                for ip in ips]
    return getaddrinfo


def test_returns_checked_public_address(monkeypatch):
    monkeypatch.delenv("METADATA_ALLOW_PRIVATE", raising=False)
    monkeypatch.setattr(socket, "getaddrinfo", _fake_dns({"img.example": ["93.184.216.34"]}))
    assert assert_public_url("https://img.example/a.jpg") == "93.184.216.34"


def test_rejects_any_private_answer(monkeypatch):
    monkeypatch.delenv("METADATA_ALLOW_PRIVATE", raising=False)
    monkeypatch.setattr(socket, "getaddrinfo",
                        _fake_dns({"mixed.example": ["93.184.216.34", "169.254.169.254"]}))
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        assert_public_url("http://mixed.example/")


def test_allow_private_disables_pinning(monkeypatch):
    monkeypatch.setenv("METADATA_ALLOW_PRIVATE", "1")
    assert assert_public_url("http://10.0.0.5/x.jpg") is None
    assert pin_request("http://10.0.0.5/x.jpg", None) == ("http://10.0.0.5/x.jpg", {}, {})


def test_pin_request_keeps_host_and_sni():
    url, headers, ext = pin_request("https://img.example:8443/p/a.jpg?s=1", "93.184.216.34")
    assert url == "https://93.184.216.34:8443/p/a.jpg?s=1"
    assert headers == {"Host": "img.example:8443"}
    assert ext == {"sni_hostname": "img.example"}

    url, headers, ext = pin_request("http://img.example/a.jpg", "2606:2800:220:1::1")
    assert url == "http://[2606:2800:220:1::1]/a.jpg"
    assert headers == {"Host": "img.example"}
    assert ext == {}


@pytest.mark.asyncio
async def test_adapter_connects_to_checked_address_and_refuses_rebound_redirect(monkeypatch):
    """First answer is public; the redirect target resolves privately and is refused.

    The request itself must go to the checked IP with the original Host header,
    so a different second DNS answer for the same name can never be used.
    """
    monkeypatch.delenv("METADATA_ALLOW_PRIVATE", raising=False)
    monkeypatch.setattr(socket, "getaddrinfo", _fake_dns({
        "img.example": ["93.184.216.34"],
        "internal.example": ["127.0.0.1"],
    }))
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.host, request.headers.get("host")))
        return httpx.Response(302, headers={"location": "http://internal.example/secret"})

    real_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", client_factory)
    with pytest.raises(ValueError, match="non-public"):
        await MetadataAdapter().execute({"value": "http://img.example/a.jpg"})
    assert seen == [("93.184.216.34", "img.example")]
    assert _util is not None
