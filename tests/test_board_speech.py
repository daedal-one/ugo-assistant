from ugo.conversation.speech import Sentences, spoken


def test_streaming_board_never_reaches_tts():
    raw = (
        "Prima.\n```latex id=der\nf(x) = x^2\nf'(x) = 2x\n```\n"
        "[[board der]] [[step der 1]] La funzione."
    )
    for width in (1, 2, 5, 17, 1000):
        parser = Sentences()
        chunks = []
        for at in range(0, len(raw), width):
            chunks.extend(parser.feed(raw[at : at + width]))
        chunks.extend(parser.feed("", final=True))
        text = " ".join(spoken(c) for c in chunks).strip()
        assert "x^2" not in text and "latex" not in text
        assert "Prima." in text and "La funzione." in text
        assert any("```latex" in c and not spoken(c) for c in chunks)
        assert sum(c.count("[[board der]]") for c in chunks) == 1


def test_interrupted_block_is_not_spoken():
    parser = Sentences()
    chunks = parser.feed("Prima.\n```mermaid id=f\nflowchart LR\na --> b", final=True)
    assert "".join(spoken(c) for c in chunks) == "Prima."


def test_table_is_never_read_even_when_its_json_or_fence_arrive_in_pieces():
    raw = (
        '```tabella id=vettori title="Due token"\n'
        '[["Token","v1"],["gatto",0.7]]\n```\n'
        '[[board vettori]][[step vettori 1]][[focus vettori.A2:B2]] Ecco il vettore.'
    )
    for width in (1, 2, 5, 17, 1000):
        parser = Sentences()
        chunks = []
        for at in range(0, len(raw), width):
            chunks.extend(parser.feed(raw[at : at + width]))
        chunks.extend(parser.feed("", final=True))
        assert " ".join(spoken(c) for c in chunks).strip() == "Ecco il vettore."


def test_ordinary_code_block_is_never_spoken():
    raw = "Ecco il codice:\n```python\nprint('ciao [[x]]')\n```\nE poi il resto."
    for width in (1, 3, 1000):
        parser = Sentences()
        chunks = []
        for at in range(0, len(raw), width):
            chunks.extend(parser.feed(raw[at : at + width]))
        chunks.extend(parser.feed("", final=True))
        text = " ".join(spoken(c) for c in chunks if spoken(c))
        assert text == "Ecco il codice: E poi il resto."


def test_self_attention_didactic_speech():
    raw = (
        '```tabella id=frase title="Token di input"\n'
        '[["Pos", "Token"], [1, "il"], [2, "gatto"], [3, "dorme"]]\n'
        '```\n'
        '```tabella id=qk title="Cosa cerca dorme (Query) vs Cartellini (Key)"\n'
        '[["Token", "Query (Cerca)", "Key (Offre)", "Punteggio grezzo"],\n'
        ' ["il", "-", "articolo determinativo", 0.2],\n'
        ' ["gatto", "-", "soggetto animale", 2.8],\n'
        ' ["dorme", "soggetto dell\'azione", "verbo di stato", 1.5]]\n'
        '```\n'
        '```tabella id=pesi title="Pesi Softmax (somma 100%)"\n'
        '[["Token", "Peso attenzione"],\n'
        ' ["il", "6%"],\n'
        ' ["gatto", "72%"],\n'
        ' ["dorme", "22%"]]\n'
        '```\n'
        '```mermaid id=att title="Come \'dorme\' raccoglie contesto" reveal=progressive\n'
        'flowchart LR\n'
        'subgraph input[Input]\n'
        't[tabella:frase]\n'
        'end\n'
        'subgraph calcolo[Confronto Query e Key]\n'
        'c[tabella:qk]\n'
        'end\n'
        'subgraph uscita[Pesi Softmax]\n'
        'p[tabella:pesi]\n'
        'end\n'
        't --> c\n'
        'c -->|softmax| p\n'
        '```\n'
        '[[board att]] [[show att input]] [[show att t]] Partiamo dalla frase con i tre token. '
        '[[focus att t>c]] [[show att calcolo]] [[show att c]] Per capire «dorme», '
        'il modello confronta la sua richiesta con le caratteristiche di ogni parola: '
        '[[focus att c B3:D3]] [[note att c B3 soggetto dell\'azione]] '
        '«gatto» ottiene il punteggio più alto perché è il soggetto dell\'azione. '
        '[[focus att c>p]] [[show att uscita]] [[show att p]] '
        'La softmax trasforma questi punteggi grezzi in percentuali: '
        '[[focus att p B3]] [[note att p B3 quota 72%]] '
        '«dorme» prenderà il 72% delle sue informazioni da «gatto». '
        '[[focus att]] Ecco la self-attention: ogni parola guarda le altre '
        'e decide quanto farsi influenzare.'
    )
    import re
    from pathlib import Path

    regia_path = Path(__file__).parent.parent / "ugo" / "conversation" / "regia.md"
    content = regia_path.read_text(encoding="utf-8")
    examples = [
        ex.split("</ugo>")[0].strip() for ex in re.split(r"(?m)^Esempio\b[^\n]*\n", content)[1:]
    ]
    assert len(examples) == 6, f"Expected 6 examples in regia.md, found {len(examples)}"
    ex5 = examples[4]
    assert raw.strip() == ex5, "Hardcoded raw string drifted from ugo/conversation/regia.md"

    for width in (1, 2, 7, 23, 1000):
        parser = Sentences()
        chunks = []
        for at in range(0, len(raw), width):
            chunks.extend(parser.feed(raw[at : at + width]))
        chunks.extend(parser.feed("", final=True))
        text = " ".join(spoken(c) for c in chunks if spoken(c)).strip()
        assert "tabella" not in text and "mermaid" not in text
        assert "flowchart" not in text
        assert "[[board" not in text and "[[focus" not in text and "[[show" not in text
        assert "Partiamo dalla frase con i tre token." in text
        assert "«gatto» ottiene il punteggio più alto" in text
        assert (
            "Ecco la self-attention: ogni parola guarda le altre e decide quanto farsi influenzare."
        ) in text


def test_all_regia_examples_stream_cleanly_from_file():
    import re
    from pathlib import Path

    regia_path = Path(__file__).parent.parent / "ugo" / "conversation" / "regia.md"
    content = regia_path.read_text(encoding="utf-8")
    # Discard example headings like the frontend tests, so only the actual assistant reply
    # (code fences + spoken cues) is sent to the streaming parser.
    examples = [
        ex.split("</ugo>")[0].strip() for ex in re.split(r"(?m)^Esempio\b[^\n]*\n", content)[1:]
    ]
    assert len(examples) == 6, f"Expected 6 examples in regia.md, found {len(examples)}"

    expected_starts = [
        "Seguiamo «il gatto»",
        "L'addestramento gira in questo ciclo",
        "I numeri sono inventati",
        "Prima la struttura",
        "Partiamo dalla frase con i tre token",
        "La parola «gatto» diventa una riga di numeri",
    ]

    for i, ex in enumerate(examples, 1):
        for width in (1, 2, 7, 23, 1000):
            parser = Sentences()
            chunks = []
            for at in range(0, len(ex), width):
                chunks.extend(parser.feed(ex[at : at + width]))
            chunks.extend(parser.feed("", final=True))
            text = " ".join(spoken(c) for c in chunks if spoken(c)).strip()
            assert len(text) > 100, (
                f"Spoken text unexpectedly short or swallowed in example {i} "
                f"(width {width}): {len(text)}"
            )
            assert text.startswith(expected_starts[i - 1]), (
                f"Example {i} (width {width}) failed to begin with expected assistant speech: "
                f"{text[:60]!r}"
            )
            assert "```" not in text, f"Fences leaked in example {i} (width {width})"
            assert "[[" not in text and "]]" not in text, (
                f"Cues leaked in example {i} (width {width})"
            )
            assert "flowchart" not in text and "subgraph" not in text, (
                f"Mermaid keywords leaked in example {i} (width {width})"
            )
            assert "<div" not in text and "data-part" not in text, (
                f"Scene HTML leaked in example {i} (width {width})"
            )
