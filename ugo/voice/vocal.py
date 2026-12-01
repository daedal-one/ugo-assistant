"""Non-verbal sounds such as [risata]: OmniVoice performs them, other voices strip them."""

import re

# The Italian names the model may write, mapped to OmniVoice tags.
ITALIAN = {
    "sospiro": "sigh",
    "risata": "laughter",
    "sbuffo": "dissatisfaction-hnn",
    "sorpresa": "surprise-oh",
    "dubbio": "question-oh",
    "assenso": "confirmation-en",
}
TAGS = (
    "laughter|sigh|confirmation-en|question-en|question-ah|question-oh|question-ei|question-yi|"
    "surprise-ah|surprise-oh|surprise-wa|surprise-yo|dissatisfaction-hnn|" + "|".join(ITALIAN)
)
TAG = re.compile(rf"\[({TAGS})\]", re.IGNORECASE)
SPACED_TAG = re.compile(rf"\s*\[(?:{TAGS})\]\s*", re.IGNORECASE)


def omnivoice_tags(text):
    return TAG.sub(lambda m: f"[{ITALIAN.get(m[1].lower(), m[1].lower())}]", text)


def without_tags(text):
    cleaned = SPACED_TAG.sub(" ", text)
    return re.sub(r"\s+([.,;:!?])", r"\1", cleaned).strip()
