"""Built-in execution routes supported by the three native adapters.

These never grant permissions: native approvals and filesystem restrictions still apply.
App, media and artifact tools require an explicitly scoped local execution profile.
"""

LOCAL = {
    "files.read", "files.write", "files.search", "execute",
    "repo.read", "repo.write", "repo.validate", "data.read", "data.query", "data.verify",
}

LABELS = {
    "web": "ricerca sul web", "files": "accesso ai file", "execute": "esecuzione locale",
    "repo": "accesso al progetto", "data": "strumenti per i dati",
    "document": "lettura e verifica dei documenti", "slides": "strumenti per le presentazioni",
    "sheet": "calcolo e verifica dei fogli", "scan": "lettura delle scansioni",
    "knowledge": "accesso ai documenti collegati", "chart": "creazione di grafici",
    "image": "strumenti per le immagini", "video": "strumenti per i video",
    "audio": "strumenti per l'audio", "browser": "controllo del browser",
    "desktop": "controllo delle app", "target_app": "accesso alla app richiesta",
    "target_service": "accesso al servizio richiesto", "scheduler": "promemoria persistenti",
    "design": "strumenti di disegno", "cad": "strumenti CAD e 3D",
}


def describe_missing(missing):
    return ", ".join(sorted({LABELS.get(c.split(".")[0], c) for c in missing}))
