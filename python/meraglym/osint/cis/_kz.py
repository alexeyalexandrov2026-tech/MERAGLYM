"""Kazakhstan identifiers and HTTP access shared by the KZ registry adapters."""
import os

_WEIGHTS = (tuple(range(1, 12)), (3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2))


def bin_iin_checksum_ok(code: str) -> bool:
    """Check digit of a 12-digit БИН/ИИН (two weight passes; a second 10 means invalid)."""
    digits = [int(c) for c in code]
    for weights in _WEIGHTS:
        check = sum(d * w for d, w in zip(digits, weights)) % 11
        if check != 10:
            return check == digits[11]
    return False


def require_bin_iin(payload: dict) -> str:
    v = payload.get("value") or payload.get("bin")
    v = v.strip() if isinstance(v, str) else ""
    if len(v) != 12 or not v.isdigit() or not bin_iin_checksum_ok(v):
        raise ValueError("INVALID_INPUT: 'value' must be a valid 12-digit Kazakhstan БИН/ИИН.")
    return v


def kz_http_client(timeout: float = 30.0, **kwargs):
    """httpx client for Kazakhstan state services, routed via ``KZ_PROXY_URL`` when set."""
    import httpx

    headers = kwargs.pop("headers", None) or {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    }
    return httpx.AsyncClient(timeout=timeout, proxy=os.environ.get("KZ_PROXY_URL") or None, headers=headers,
                             follow_redirects=True, **kwargs)
