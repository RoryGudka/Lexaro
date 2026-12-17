#!/usr/bin/env python3
"""Validates the iOS String Catalogs (stdlib only).

Checks:
  * Localizable.xcstrings and InfoPlist.xcstrings are valid String Catalog JSON
    (sourceLanguage "en", version "1.0").
  * Every key is translated (state "translated", non-empty) into all 14 locales, for plain
    strings and for every plural category of plural variations.
  * Format placeholders (%@, %lld, %1$@, ...) match the English source in every locale and
    plural form ("%%" is a literal percent sign and is ignored).
  * Every key used in Swift as L("key") / L("key", ...) exists in Localizable.xcstrings, and
    keys with placeholders are called with arguments (and keys without are called without).

Usage: python ios/scripts/check_strings.py   (exit code 1 on any error)
"""

import glob
import json
import os
import re
import sys

LOCALES = ["en", "es", "fr", "de", "it", "pt", "ru", "tr", "ja", "ko", "zh-Hans", "zh-Hant", "vi", "id"]
PLURAL_CATEGORIES = {"zero", "one", "two", "few", "many", "other"}

HERE = os.path.dirname(os.path.abspath(__file__))
IOS = os.path.dirname(HERE)
RESOURCES = os.path.join(IOS, "UniDictionary", "Resources")
SOURCES = os.path.join(IOS, "UniDictionary")

PLACEHOLDER = re.compile(
    r"%(?:(\d+)\$)?[-+ 0#']*\d*(?:\.\d+)?(?:hh|h|ll|l|q|z|t|j|L)?([@dDiuUxXoOfFeEgGcCsSpaA])"
)
SWIFT_CALL = re.compile(r'\bL\(\s*"((?:[^"\\]|\\.)+)"\s*(\)|,)')

errors = []
warnings = []


def error(message):
    errors.append(message)


def placeholders(text):
    """Normalized multiset of format specifiers, ignoring %% and positional indexes."""
    stripped = text.replace("%%", "")
    found = []
    for match in PLACEHOLDER.finditer(stripped):
        conversion = match.group(2)
        spec = match.group(0)
        length = ""
        for candidate in ("ll", "hh", "l", "h", "q", "z", "t", "j", "L"):
            if spec[:-1].endswith(candidate):
                length = candidate
                break
        found.append(length + conversion)
    return sorted(found)


def string_units(localization):
    """Yields (label, stringUnit) for a localization: plain or per plural category."""
    if "stringUnit" in localization:
        yield "", localization["stringUnit"]
    variations = localization.get("variations")
    if variations:
        plural = variations.get("plural")
        if plural is None:
            yield "?", None
            return
        for category, entry in plural.items():
            if category not in PLURAL_CATEGORIES:
                error(f"unknown plural category '{category}'")
            yield f"[{category}]", entry.get("stringUnit")


def check_catalog(path, require_all_locales=True):
    name = os.path.basename(path)
    try:
        with open(path, encoding="utf-8") as handle:
            catalog = json.load(handle)
    except (OSError, json.JSONDecodeError) as exc:
        error(f"{name}: cannot parse JSON: {exc}")
        return {}

    if catalog.get("sourceLanguage") != "en":
        error(f"{name}: sourceLanguage must be 'en'")
    if catalog.get("version") != "1.0":
        error(f"{name}: version must be '1.0'")
    strings = catalog.get("strings")
    if not isinstance(strings, dict) or not strings:
        error(f"{name}: 'strings' must be a non-empty object")
        return {}

    for key, entry in strings.items():
        localizations = entry.get("localizations", {})
        missing = [loc for loc in LOCALES if loc not in localizations]
        if missing and require_all_locales:
            error(f"{name}: '{key}' missing locales: {', '.join(missing)}")
        extra = [loc for loc in localizations if loc not in LOCALES]
        if extra:
            error(f"{name}: '{key}' has unexpected locales: {', '.join(extra)}")

        english = localizations.get("en")
        if english is None:
            continue
        english_units = list(string_units(english))
        if not english_units:
            error(f"{name}: '{key}' en has no stringUnit or variations")
            continue
        reference = None
        for label, unit in english_units:
            if unit and (label in ("", "[other]")):
                reference = placeholders(unit.get("value", ""))
        if reference is None:
            error(f"{name}: '{key}' en needs a plain value or a plural 'other' form")
            continue

        for loc in LOCALES:
            localization = localizations.get(loc)
            if localization is None:
                continue
            units = list(string_units(localization))
            if not units:
                error(f"{name}: '{key}' [{loc}] has no stringUnit or variations")
                continue
            categories = {label for label, _ in units}
            if "[other]" not in categories and "" not in categories:
                error(f"{name}: '{key}' [{loc}] plural variations need an 'other' form")
            for label, unit in units:
                where = f"{name}: '{key}' [{loc}]{label}"
                if unit is None:
                    error(f"{where}: missing stringUnit")
                    continue
                if unit.get("state") != "translated":
                    error(f"{where}: state is '{unit.get('state')}', expected 'translated'")
                value = unit.get("value", "")
                if not isinstance(value, str) or not value.strip():
                    error(f"{where}: empty value")
                    continue
                found = placeholders(value)
                if found != reference:
                    error(f"{where}: placeholders {found} != en {reference}  ({value!r})")
    return strings


def check_swift_usage(strings):
    used = {}
    for path in glob.glob(os.path.join(SOURCES, "**", "*.swift"), recursive=True):
        with open(path, encoding="utf-8") as handle:
            source = handle.read()
        for match in SWIFT_CALL.finditer(source):
            key, follower = match.group(1), match.group(2)
            line = source.count("\n", 0, match.start()) + 1
            used.setdefault(key, []).append((os.path.relpath(path, IOS), line, follower == ","))

    for key, uses in sorted(used.items()):
        if key not in strings:
            first = uses[0]
            error(f"Swift uses missing key '{key}' ({first[0]}:{first[1]})")
            continue
        english = strings[key].get("localizations", {}).get("en", {})
        reference = []
        for label, unit in string_units(english):
            if unit and label in ("", "[other]"):
                reference = placeholders(unit.get("value", ""))
        for path, line, has_args in uses:
            if reference and not has_args:
                error(f"{path}:{line}: '{key}' has placeholders {reference} but L() gets no arguments")
            if not reference and has_args:
                error(f"{path}:{line}: '{key}' has no placeholders but L() gets arguments")

    unused = sorted(set(strings) - set(used))
    for key in unused:
        warnings.append(f"catalog key not used in Swift: '{key}'")
    return used


def main():
    localizable = check_catalog(os.path.join(RESOURCES, "Localizable.xcstrings"))
    check_catalog(os.path.join(RESOURCES, "InfoPlist.xcstrings"))
    used = check_swift_usage(localizable) if localizable else {}

    for message in warnings:
        print(f"warning: {message}")
    for message in errors:
        print(f"error: {message}")
    print(
        f"{len(localizable)} keys in Localizable.xcstrings, {len(used)} used in Swift, "
        f"{len(LOCALES)} locales: {len(errors)} error(s), {len(warnings)} warning(s)"
    )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
