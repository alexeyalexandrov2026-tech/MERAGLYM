"""Domain input handling shared by the domain adapters."""
import re
from urllib.parse import urlsplit

from meraglym.osint._util import require_str

# Labels of letters, digits and inner hyphens; at least two labels; TLD may be punycode (xn--...).
_DOMAIN_RE = re.compile(r"^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$")


def require_domain(payload: dict) -> str:
    """Return a lower-case registrable host name from ``payload['value']``.

    A pasted URL ("https://example.com/path") is reduced to its host. Anything
    else that is not a plain host name (IP addresses, ports, "user@host",
    leading "-") is rejected, because the value is passed to CLI tools as argv.
    """
    value = require_str(payload, what="domain").lower()
    if "://" in value:
        value = urlsplit(value).hostname or ""
    value = value.rstrip(".")
    if not _DOMAIN_RE.match(value):
        raise ValueError("INVALID_INPUT: 'value' must be a domain name such as example.com.")
    return value


def is_within(host: str, domain: str) -> bool:
    """True when ``host`` is ``domain`` itself or one of its subdomains."""
    return host == domain or host.endswith("." + domain)
