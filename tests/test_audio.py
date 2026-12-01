import base64

import numpy as np
import pytest

from ugo.conversation.speech import HARD_LIMIT, Sentences, spoken
from ugo.routes.socket import validate_audio


def test_sentence_chunks_preserve_decimals_and_flush_once():
    sentences = Sentences()
    assert sentences.feed("Costa 3.") == []
    assert sentences.feed("14 euro. E poi ") == ["Costa 3.14 euro."]
    assert sentences.feed("basta", final=True) == ["E poi basta"]
    assert sentences.feed("", final=True) == []


def test_long_sentence_is_bounded_even_when_punctuation_is_late():
    sentences = Sentences()
    chunks = sentences.feed("parola " * 100 + ". ", final=True)
    assert max(map(len, chunks)) <= HARD_LIMIT


def test_commands_are_never_split_even_across_deltas():
    sentences = Sentences()
    assert sentences.feed("Guarda qui: [[note E5 Attenzione. Qui") == ["Guarda qui:"]
    assert sentences.feed(" cambia]] e poi. Fine [") == [
        "[[note E5 Attenzione. Qui cambia]] e poi."
    ]
    assert sentences.feed("[close]]\nAltro", final=True) == ["Fine [[close]]", "Altro"]


def test_a_long_command_moves_whole_into_the_chunk():
    command = "[[note 18 " + "molto lunga " * 40 + "]]"
    chunks = Sentences().feed("Vedi " + command + " fine.", final=True)
    assert chunks == ["Vedi " + command, "fine."]


def test_command_only_lines_are_kept_and_markdown_only_lines_are_dropped():
    sentences = Sentences()
    assert sentences.feed("[[open my_file.py]]\n**\nEcco.", final=True) == [
        "[[open my_file.py]]",
        "Ecco.",
    ]


def test_voice_reads_the_sentence_without_commands_or_markdown():
    text = "[[open src/my_file.py]] Il *file*   `config` [[mark 3 a_b]]è qui. [[close]]"
    assert spoken(text) == "Il file config è qui."
    assert spoken("[[focus 1-3]] [[close]]") == ""


def test_voice_reads_the_link_name_and_never_the_url():
    text = "Leggi la [guida Composio](https://docs.composio.dev/docs/auth-configs) prima."
    assert spoken(text) == "Leggi la guida Composio prima."
    assert spoken("Apri https://app.composio.dev/settings e copia la chiave.") == (
        "Apri e copia la chiave."
    )
    assert spoken("Vedi <https://example.com/a_b>.") == "Vedi ."


@pytest.mark.parametrize(
    "encoded",
    [
        "bad!",
        "",
        base64.b64encode(b"123").decode(),
        base64.b64encode(np.full(1000, np.nan, dtype="<f4").tobytes()).decode(),
        base64.b64encode(np.ones(16000 * 61, dtype="<f4").tobytes()).decode(),
    ],
)
def test_reject_corrupt_or_oversized_recordings(encoded):
    with pytest.raises(ValueError):
        validate_audio(encoded)


def test_valid_microphone_pcm():
    validate_audio(base64.b64encode(np.zeros(16000, dtype="<f4").tobytes()).decode())
