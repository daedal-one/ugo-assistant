import re

from ugo.conversation.regia import BLOCK, with_regia


def test_vocal_sounds_are_allowed_only_when_the_preference_is_on():
    on, off = with_regia("Ciao", sounds=True), with_regia("Ciao", sounds=False)
    assert "puoi inserire con parsimonia" in on and "Non inserire suoni" not in on
    assert "Non inserire suoni" in off and "puoi inserire con parsimonia" not in off
    assert with_regia("Ciao") == off == BLOCK + "\n\nCiao"
    assert "suoni:" not in on + off


def test_example_maps_build_up_and_follow_a_concrete_case():
    # The model copies examples more than rules: every map builds up while the voice speaks
    # and the case it follows has a value, never a generic «una richiesta».
    examples = BLOCK.split("\nEsempio:", 1)[1]
    maps = re.findall(r"^```mermaid\b[^\n]*", examples, flags=re.M)
    assert maps and all("reveal=progressive" in header for header in maps)
    assert "seguiamo una richiesta" not in examples.lower()
