"""Writes yeffoprint-core/includes/data/phone-rules.php from Google's
libphonenumber data (Apache 2.0). Rerun it when a real number is refused:

    pip install -U phonenumbers && python3 tools/build-phone-rules.py
"""
import os
import re
import phonenumbers
from phonenumbers import PhoneMetadata


def php(value):
    return "'" + re.sub(r"\s+", "", value or "").replace("\\", "\\\\").replace("'", "\\'") + "'"


rows = []
for region in sorted(phonenumbers.SUPPORTED_REGIONS):
    meta = PhoneMetadata.metadata_for_region(region)
    rows.append("\t'%s' => [ '%d', %s, %s, %s, %s ]," % (
        region,
        meta.country_code,
        php(meta.general_desc.national_number_pattern),
        php(meta.national_prefix_for_parsing),
        php(re.sub(r"\\(\d)", r"$\1", meta.national_prefix_transform_rule or "")),
        php(meta.international_prefix),
    ))

path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                    "yeffoprint-core/includes/data/phone-rules.php")
with open(path, "w") as out:
    out.write("""<?php
/**
 * Phone number rules per country, for YeffoPrint_Phone_Number.
 * Made by tools/build-phone-rules.py from Google's libphonenumber
 * %s (Apache License 2.0). Don't edit by hand.
 *
 * country => [ calling code, national number pattern, digits dialed
 * first inside the country (like the UK's 0), how to rewrite what
 * follows them, digits dialed first to call abroad ]
 */

defined( 'ABSPATH' ) || exit;

return [
%s
];
""" % (phonenumbers.__version__, "\n".join(rows)))
