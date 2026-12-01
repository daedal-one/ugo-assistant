import pytest

from ugo.conversation.speech import HARD_LIMIT, Sentences, spoken
from ugo.voice.text import normalize_italian


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Il 30/10/2026 alle 09:05.", "Il trenta ottobre duemilaventisei alle nove e cinque."),
        (
            "Il 1/11/2026 alle 14:00.",
            "Il primo novembre duemilaventisei alle quattordici in punto.",
        ),
        ("Costa € 1.234,50.", "Costa milleduecentotrentaquattro euro e cinquanta centesimi."),
        ("Il 3,5% di 200.", "Il tre virgola cinque per cento di duecento."),
        (
            "1 kg e 2 kg a 80 km/h.",
            "un chilogrammo e due chilogrammi a ottanta chilometri all'ora.",
        ),
        ("Fa -3 °C.", "Fa meno tre gradi Celsius."),
        ("Dott. Rossi e la prof.ssa Bianchi.", "dottor Rossi e la professoressa Bianchi."),
        ("Ad es. 21, 28 e 33.", "per esempio ventuno, ventotto e trentatré."),
        ("3.14 non è 3.000.", "tre virgola uno quattro non è tremila."),
        ("32/13/2026 e 29/02/2025", "32/13/2026 e 29/02/2025"),
        ("v1.2.3 e 127.0.0.1", "v1.2.3 e 127.0.0.1"),
        ("src/test2.py e https://example.org/v1.2", "src/test2.py e https://example.org/v1.2"),
        ("Codice 00123, Qwen3 e 2B.", "Codice 00123, Qwen3 e 2B."),
        ("Valore 0,05 e 108.", "Valore zero virgola zero cinque e centotto."),
        ("Totale: 1.000.000.", "Totale: un milione."),
        ("https://example.org/?date=30/10/2026", "https://example.org/?date=30/10/2026"),
        ("Il 2026-10-30 costa 1 euro.", "Il trenta ottobre duemilaventisei costa un euro."),
        ("Tra 10-20 persone.", "Tra 10-20 persone."),
        ("1,2,3 e 1.2.3", "1,2,3 e 1.2.3"),
        ("Ho 1.000.000 euro.", "Ho un milione di euro."),
        ("In 1000 ms, 5 s e 3 min.", "In mille millisecondi, cinque secondi e tre minuti."),
        ("Il dott. Rossi, ecc.", "Il dottor Rossi, eccetera."),
        ("Costa 12,50 euro.", "Costa dodici euro e cinquanta centesimi."),
        (
            "€0,01, 1,00€ e -2,50 euro.",
            "un centesimo, un euro e meno due euro e cinquanta centesimi.",
        ),
    ],
)
def test_italian_speech_forms(text, expected):
    assert normalize_italian(text) == expected
    assert normalize_italian(expected) == expected


def test_display_commands_and_link_destinations_are_not_read():
    assert spoken("Leggi [la guida](https://example.org/v1). [[close]]") == "Leggi la guida."


@pytest.mark.parametrize("width", [1, 3, 11, 1000])
def test_complete_sentence_longer_than_old_limit_stays_together(width):
    text = (
        "Il dott. Rossi descrive " + "un concetto interessante " * 9 + "senza fermarsi. Poi basta."
    )
    parser, chunks = Sentences(), []
    for start in range(0, len(text), width):
        chunks.extend(parser.feed(text[start : start + width]))
    chunks.extend(parser.feed("", final=True))
    assert chunks == [text.removesuffix(" Poi basta."), "Poi basta."]


def test_long_run_prefers_clause_boundary_and_preserves_every_word():
    first = "Ecco " + "un argomento " * 20 + ","
    text = first + " " + "un altro punto " * 35
    chunks = Sentences().feed(text, final=True)
    assert chunks[0] == first
    assert max(map(len, chunks)) <= HARD_LIMIT
    assert " ".join(chunks) == text.strip()


def test_abbreviations_initials_and_time_do_not_break_the_sentence():
    text = "Il prof. A. Rossi arriva alle 14:30, ad es. domani. Bene."
    assert Sentences().feed(text, final=True) == [text.removesuffix(" Bene."), "Bene."]


@pytest.mark.parametrize(
    "text", ['Dice «Tutto pronto.»', 'Dice "Tutto pronto."', '**Tutto pronto.**'],
)
def test_quoted_or_emphasized_sentence_starts_before_next_sentence_finishes(text):
    parser = Sentences()
    chunks = []
    for character in text + " Poi continua":
        chunks.extend(parser.feed(character))
    assert chunks == [text]
    assert parser.feed("", final=True) == ["Poi continua"]
