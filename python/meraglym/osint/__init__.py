# Import order matters: the adapter modules under .cis and .general import
# `registry` from this package, so it must be bound before they load.
# ruff: noqa: I001
from .registry import registry, AdapterRegistry
from .base import BaseAdapter
from .cis import *
from .general import *

ALL_ADAPTER_IDENTIFIERS = (
    # CIS / Russian registries
    "egrul_registry", "rfsd_financials", "efrsb_bankruptcy", "fns_tax", "fssp_check",
    "kad_arbitr", "sudrf_courts", "mvd_wanted", "cbr_warning_list", "cbr_license_registries", "zakupki_check",
    "kz_goszakup_rnu", "kz_kgd_risk",
    # Global
    "stix_ingest", "email_recon", "holehe_recon", "social_recon", "geospatial_mapper",
    "metadata_extractor", "crypto_recon", "camera_recon", "darkweb_mapper",
    "spiderfoot_meta", "opencti_connector", "domain_recon", "typosquat_check",
)

__all__ = ["ALL_ADAPTER_IDENTIFIERS", "AdapterRegistry", "BaseAdapter", "registry"]
