"""One canonical spelling per identifier, so the same thing is one entity.

Entities are unique on (type, value). Without normalisation "Ann@Example.org"
and "ann@example.org", or "example.org." and "example.org", would be two
entities. Only spellings that cannot mean different things are folded:
email addresses and domain names to lower case (a mailbox's local part can in
theory be case-sensitive, but no real provider treats it so), IP addresses to
their standard text form, Ethereum and bech32 Bitcoin addresses to lower case.
Everything else is only stripped of surrounding whitespace.
"""
import ipaddress
import re

_ETH = re.compile(r"^0x[0-9a-fA-F]{40}$")
_BECH32 = re.compile(r"^(bc1|tb1)[0-9a-z]{8,87}$", re.IGNORECASE)
_IP_TYPES = {"IPAddress", "IP", "IPv4", "IPv6"}


def normalize_type(entity_type: str) -> str:
    """The entity type without surrounding whitespace; an empty one is an adapter bug."""
    if not isinstance(entity_type, str) or not entity_type.strip():
        raise ValueError(f"observation has no entity type: {entity_type!r}")
    return entity_type.strip()


def normalize_value(entity_type: str, value: str) -> str:
    """The canonical spelling of ``value`` for an entity of ``entity_type``."""
    text = str(value).strip()
    kind = normalize_type(entity_type)
    if not text:
        return text
    if kind == "Email":
        return text.lower()
    if kind == "Domain":
        return text.rstrip(".").lower()
    if kind in _IP_TYPES:
        try:
            return str(ipaddress.ip_address(text))
        except ValueError:
            return text
    if kind == "CryptoWallet" and (_ETH.match(text) or _BECH32.match(text)):
        return text.lower()
    return text


def normalize_relationship_type(rel_type: str) -> str:
    """Relationship types in UPPER_SNAKE_CASE: "uses" -> "USES", "located-at" -> "LOCATED_AT"."""
    return re.sub(r"[^0-9A-Za-z]+", "_", str(rel_type).strip()).strip("_").upper()
