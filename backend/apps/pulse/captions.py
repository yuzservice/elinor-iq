"""Product codes in Instagram captions. Rules: docs/elinor-pulse-architecture.md §4."""

import re
from dataclasses import dataclass

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_PERSIAN = str.maketrans("يك", "یک")
# Zernio separates lines with \n; the CSV export uses " ⏎ ".
_LINES = re.compile(r"\s*⏎\s*|\r?\n")
_LABELLED = re.compile(r"کد\s*محصول\s*[:：]\s*(?<![0-9])([0-9]{4})(?![0-9])")
_TRAILING = re.compile(r"(?<![0-9])([0-9]{4})\s*$")  # also «نیم بگ1143»
_PRICE = re.compile(r"قیمت\s*[:：]?\s*([0-9][0-9,٬]*)")
_SLIDE_PREFIX = re.compile(
    r"^(?:اسلاید\s*(?:[0-9]+|اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم)\s*[:：\-]?\s*|[0-9]+[.)\-:\s]+|[•▪▫🔸🔹✨💫⭐🔥👇]+\s*)"
)
_TITLE_SUFFIX = re.compile(r"\s*(?:\|\s*الینور.*)?$")
_NON_WORD = re.compile(r"[^\w\s]+", re.UNICODE)


@dataclass(frozen=True)
class CaptionCode:
    code: str
    line: str
    price: int | None


def _clean(line):
    return line.replace("‏", "").replace("‎", "").translate(_DIGITS).translate(_PERSIAN).strip()


def normalize_title(text):
    """Canonical form for matching caption product names against catalog titles."""
    cleaned = _clean(text or "").replace("\u200c", " ")
    cleaned = _TITLE_SUFFIX.sub("", cleaned)
    cleaned = _TRAILING.sub("", cleaned)
    cleaned = _SLIDE_PREFIX.sub("", cleaned)
    cleaned = _NON_WORD.sub(" ", cleaned)
    return " ".join(cleaned.split())


def _price(line):
    match = _PRICE.search(line)
    if not match:
        return None
    digits = re.sub(r"[^0-9]", "", match.group(1))
    return int(digits) if digits else None


def _match_title(line, title_index):
    if not title_index or not line or line.startswith("#"):
        return None
    norm = normalize_title(line)
    if len(norm) < 5:
        return None
    if norm in title_index:
        return title_index[norm]
    # Also check when a line has trailing descriptor separated by «|» or «-» or «(»
    for sep in ("|", "-", "–", "("):
        if sep in line:
            head = normalize_title(line.split(sep, 1)[0])
            if len(head) >= 5 and head in title_index:
                return title_index[head]
    return None


def parse_codes(caption, title_index=None):
    """Products in caption order, without duplicates.

    1. «کدمحصول: 8504» (spacing variants); the product name is the line before it.
    2. The trailing 4 digits of a line whose next line contains «قیمت».
    3. Exact normalized catalog title match (e.g. carousel slides without a 4-digit code).
    """
    lines = [_clean(line) for line in _LINES.split(caption or "")]
    found = []
    seen = set()
    for index, line in enumerate(lines):
        following = lines[index + 1] if index + 1 < len(lines) else ""
        name = line
        code = None
        match = _LABELLED.search(line)
        if match:
            previous = lines[index - 1] if index > 0 else ""
            name = previous if previous and not _LABELLED.search(previous) else line
            code = match.group(1)
        elif "قیمت" in following:
            trailing = _TRAILING.search(line)
            if trailing:
                code = trailing.group(1)
        if code is None and title_index and not _LABELLED.search(line) and "قیمت" not in line:
            code = _match_title(line, title_index)
            if code:
                name = _SLIDE_PREFIX.sub("", line).strip() or line
        if not code or code in seen:
            continue
        seen.add(code)
        found.append(CaptionCode(code=code, line=name[:512], price=_price(following) or _price(line)))
    return found
