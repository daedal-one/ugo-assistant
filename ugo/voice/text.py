"""Conservative Italian speech forms; the displayed text is never rewritten."""

import re
from datetime import date

ABBREVIATIONS = {
    "dott.ssa": "dottoressa",
    "dott": "dottor",
    "prof.ssa": "professoressa",
    "prof": "professor",
    "sig.ra": "signora",
    "sig": "signor",
    "ing": "ingegner",
    "avv": "avvocato",
    "ecc": "eccetera",
    "pag": "pagina",
    "pagg": "pagine",
    "art": "articolo",
}
ABBREVIATION = re.compile(
    r"\b("
    + "|".join(
        re.escape(key) + (r"\.?" if key.endswith(("ssa", "ra")) else r"\.") for key in ABBREVIATIONS
    )
    + r")(?!\w)",
    re.I,
)
MONTHS = (
    "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre"
).split()
SMALL = (
    "zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici "
    "quattordici quindici sedici diciassette diciotto diciannove"
).split()
TENS = "zero dieci venti trenta quaranta cinquanta sessanta settanta ottanta novanta".split()
UNITS = {
    "km/h": ("chilometro all'ora", "chilometri all'ora"),
    "km": ("chilometro", "chilometri"),
    "cm": ("centimetro", "centimetri"),
    "mm": ("millimetro", "millimetri"),
    "m": ("metro", "metri"),
    "kg": ("chilogrammo", "chilogrammi"),
    "mg": ("milligrammo", "milligrammi"),
    "g": ("grammo", "grammi"),
    "ml": ("millilitro", "millilitri"),
    "°C": ("grado Celsius", "gradi Celsius"),
    "%": ("per cento", "per cento"),
    "€": ("euro", "euro"),
    "euro": ("euro", "euro"),
    "Hz": ("hertz", "hertz"),
    "MHz": ("megahertz", "megahertz"),
    "GHz": ("gigahertz", "gigahertz"),
    "ms": ("millisecondo", "millisecondi"),
    "s": ("secondo", "secondi"),
    "min": ("minuto", "minuti"),
}
NUMBER = r"-?(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[,.]\d+)?)"
# Preserve URLs, paths, versions, identifiers and ambiguous numeric forms verbatim.
WEB_REFERENCE = re.compile(r"https?://\S+|www\.\S+|\b[\w.+-]+@[\w.-]+\.[a-zA-Z]+")
PROTECTED = re.compile(
    r"(?<!\w)(?:[\w-]+/)+[\w.\-]+|"
    r"\b(?:v\d[\w.\-]*|\d+(?:[.,]\d+){2,}|\d+(?:-\d+)+)\b"
)


def integer(number):
    if number < 20:
        return SMALL[number]
    if number < 100:
        tens, unit = divmod(number, 10)
        prefix = TENS[tens][:-1] if unit in (1, 8) else TENS[tens]
        return prefix + ("tré" if unit == 3 else SMALL[unit] if unit else "")
    if number < 1000:
        hundreds, rest = divmod(number, 100)
        prefix = (SMALL[hundreds] if hundreds > 1 else "") + "cento"
        if rest == 8 or 80 <= rest < 90:
            prefix = prefix[:-1]
        return prefix + (integer(rest) if rest else "")
    for scale, singular, plural in (
        (1_000_000_000, "un miliardo", "miliardi"),
        (1_000_000, "un milione", "milioni"),
        (1000, "mille", "mila"),
    ):
        if number >= scale:
            count, rest = divmod(number, scale)
            join = "" if scale == 1000 else " "
            prefix = singular if count == 1 else integer(count) + join + plural
            return prefix + (join + integer(rest) if rest else "")
    raise ValueError("Numero fuori intervallo")


def number_words(value):
    negative = value.startswith("-")
    value = value.lstrip("-")
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", value):
        value = value.replace(".", "")
    parts = re.split(r"[,.]", value)
    whole = parts[0]
    if len(whole) > 12 or (len(whole) > 1 and whole.startswith("0")):
        return ("-" if negative else "") + value
    result = integer(int(whole))
    if len(parts) == 2:
        result += " virgola " + " ".join(SMALL[int(digit)] for digit in parts[1])
    return ("meno " if negative else "") + result


def euro_words(amount):
    value = amount.lstrip("-")
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", value):
        value = value.replace(".", "")
    parts = re.split(r"[,.]", value)
    if len(parts) != 2 or len(parts[1]) > 2 or len(parts[0]) > 12:
        return None
    euros, cents = int(parts[0]), int(parts[1].ljust(2, "0"))
    words = "un euro" if euros == 1 else integer(euros) + " euro"
    if cents:
        coins = "un centesimo" if cents == 1 else integer(cents) + " centesimi"
        words = words + " e " + coins if euros else coins
    return ("meno " if amount.startswith("-") else "") + words


def normalize_italian(text):
    """Expand unambiguous dates, times, quantities and common abbreviations."""
    saved = []

    def protect(value):
        saved.append(value)
        return f"\ue000{chr(0xE100 + len(saved))}\ue001"

    def calendar(match, iso=False):
        values = list(map(int, match.groups()))
        day, month, year = values[::-1] if iso else values
        try:
            date(year, month, day)
        except ValueError:
            return protect(match[0])
        return f"{'primo' if day == 1 else integer(day)} {MONTHS[month - 1]} {integer(year)}"

    text = WEB_REFERENCE.sub(lambda match: protect(match[0]), text)
    text = re.sub(
        r"(?<![\w/-])(\d{4})-(\d{2})-(\d{2})(?![\w/-])",
        lambda match: calendar(match, iso=True),
        text,
    )
    # Resolve dates before protecting paths, so an invalid date is kept intact too.
    text = re.sub(r"(?<![\w/])([0-3]?\d)/([01]?\d)/(\d{4})(?![\w/])", calendar, text)

    def identifier(match):
        value = match[0]
        if value.rstrip(".") == "km/h" or re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", value):
            return value
        return protect(value)

    text = PROTECTED.sub(identifier, text)

    def clock(match):
        hour, minute = map(int, match.groups())
        if hour > 23 or minute > 59:
            return protect(match[0])
        return integer(hour) + (" e " + integer(minute) if minute else " in punto")

    text = re.sub(r"(?<![\w:])([0-2]?\d):([0-5]\d)(?![\w:])", clock, text)

    def abbreviation(match):
        key = match[1].lower().rstrip(".")
        suffix = "." if key == "ecc" and not text[match.end() :].strip() else ""
        return ABBREVIATIONS[key] + suffix

    text = ABBREVIATION.sub(abbreviation, text)
    text = re.sub(r"\b(?:ad\s+es\.|p\.\s*es\.)", "per esempio", text, flags=re.I)
    text = re.sub(r"€\s*(" + NUMBER + r")(?!\w|[,.]\d)", r"\1 euro", text)
    units = "|".join(re.escape(unit) for unit in UNITS)

    def quantity(match):
        amount, unit = match.groups()
        if unit in {"€", "euro"} and (money := euro_words(amount)) is not None:
            return money
        singular = amount.lstrip("-") in {"1", "1,0", "1.0", "1,00", "1.00"}
        words = number_words(amount)
        if singular and unit != "%":
            words = "meno un" if amount.startswith("-") else "un"
        join = " "
        if re.fullmatch(r"-?\d+(?:\.\d{3})*", amount):
            value = abs(int(amount.replace(".", "")))
            if value >= 1_000_000 and value % 1_000_000 == 0 and unit != "%":
                join = " di "
        return words + join + UNITS[unit][0 if singular else 1]

    text = re.sub(r"(?<![\w./])(" + NUMBER + r")\s*(" + units + r")(?!\w)", quantity, text)
    text = re.sub(
        r"(?<![\w./:+-])" + NUMBER + r"(?![\w/]|[.,:]\d)",
        lambda match: number_words(match[0]),
        text,
    )
    for index, value in enumerate(saved, 1):
        text = text.replace(f"\ue000{chr(0xE100 + index)}\ue001", value)
    return " ".join(text.split())
