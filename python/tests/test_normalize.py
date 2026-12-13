from meraglym.intelligence.normalize import normalize_relationship_type, normalize_value


def test_case_insensitive_identifiers_are_folded():
    assert normalize_value("Email", "  Ann@Example.ORG ") == "ann@example.org"
    assert normalize_value("Domain", "Example.ORG.") == "example.org"
    assert normalize_value("CryptoWallet", "0xAbCdEf0123456789aBcDeF0123456789abcdef01") == (
        "0xabcdef0123456789abcdef0123456789abcdef01"
    )
    assert normalize_value("CryptoWallet", "BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ") == (
        "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"
    )


def test_ip_addresses_take_their_standard_form():
    assert normalize_value("IPAddress", "2001:DB8:0:0:0:0:0:1") == "2001:db8::1"
    assert normalize_value("IPAddress", " 10.0.0.1 ") == "10.0.0.1"
    assert normalize_value("IPAddress", "not-an-ip") == "not-an-ip"


def test_other_values_are_only_stripped():
    # Base58 Bitcoin addresses, names and URLs are case-sensitive.
    assert normalize_value("CryptoWallet", " 1BoatSLRHtKNngkdXEeobR76b53LETtpyT ") == "1BoatSLRHtKNngkdXEeobR76b53LETtpyT"
    assert normalize_value("Person", " Jane Roe ") == "Jane Roe"
    assert normalize_value("URL", "https://Example.org/Path") == "https://Example.org/Path"


def test_relationship_types_are_upper_snake_case():
    assert normalize_relationship_type("uses") == "USES"
    assert normalize_relationship_type(" located-at ") == "LOCATED_AT"
    assert normalize_relationship_type("director of") == "DIRECTOR_OF"
    assert normalize_relationship_type("--") == ""


def test_a_missing_entity_type_is_an_error():
    import pytest

    from meraglym.intelligence.normalize import normalize_type

    for bad in (None, "", "   ", 3):
        with pytest.raises(ValueError):
            normalize_type(bad)
