"""Local Italian/English intent rules: no extra model call, prompt or subscription spend.

These are deliberately conservative hints, not a semantic classifier. Specific operations
precede subject nouns, and unknown requests use the global general-assistance family.
"""

import re
import unicodedata
from dataclasses import dataclass, field


def normalized(text):
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold())
                   if not unicodedata.combining(c))


def has(text, pattern):
    return re.search(r"\b(?:" + pattern + r")\b", text) is not None


# The operation, not merely a brand mention, binds a request to a named application.
APPS = {
    "premiere": r"premiere(?: pro)?", "resolve": r"(?:davinci )?resolve",
    "final_cut": r"final cut(?: pro)?", "capcut": r"capcut",
    "ableton": r"ableton(?: live)?", "logic": r"logic pro", "reaper": r"reaper",
    "pro_tools": r"pro tools", "figma": r"figma", "photoshop": r"photoshop",
    "blender": r"blender", "autocad": r"autocad", "excel": r"excel",
    "powerpoint": r"powerpoint", "word": r"microsoft word|word",
}
SERVICES = {
    "github": r"github", "linear": r"linear", "notion": r"notion",
    "slack": r"slack", "gmail": r"gmail", "outlook": r"outlook",
    "calendar": r"google calendar", "salesforce": r"salesforce",
}
EDIT = (r"edit|modify|update|trim|cut|adjust|create|make|assemble|open|move|rename|fill|send|"
        r"schedule|publish|delete|write|scrivi|modifica\w*|aggiorna\w*|taglia\w*|monta\w*|apri|"
        r"sposta\w*|rinomina\w*|compila\w*|invia\w*|pubblica\w*|elimina\w*|crea\w*")
VIDEO = r"video|footage|clip|filmato|montaggio|timeline|sequence|sequenza"
AUDIO = r"audio|podcast|recording|registrazione|brano|traccia|track"
CODING = {"code_review", "write_tests", "refactor", "fix", "frontend_build", "implement",
          "investigate", "terminal", "ui_verify"}
# A mixed request's most constrained execution step supplies the preference family.
# This is a conservative ordering of operations, not a measured difficulty score.
PRIMARY = {
    **dict.fromkeys({"video_app_edit", "music_daw", "desktop_workflow", "browser_workflow",
                     "connected_app_update", "inbox_calendar", "github_admin", "project_admin",
                     "workflow_automation"}, 5),
    **dict.fromkeys({"video_file_edit", "video_generation", "image_editing", "image_generation",
                     "audio_edit", "speech_generation", "design_canvas", "cad_3d",
                     "document_authoring", "presentation_authoring", "spreadsheet_work",
                     "pdf_work", "database_work", "file_organization"}, 4),
    **dict.fromkeys(CODING | {"data_analysis", "data_transform", "data_visualization",
                              "math_modeling"}, 3),
    **dict.fromkeys({"web_lookup", "research_synthesis", "fact_check", "literature_review",
                     "product_comparison", "connected_knowledge_search", "local_knowledge_search",
                     "scanned_document_qa", "connected_app_read", "image_understanding",
                     "video_understanding", "audio_transcription", "structured_extraction"}, 2),
}

# Ordered, with narrow actions before broad context. Every policy family has a route.
RULES = [
    ("translation", r"translat\w*|traduc\w*|localiz\w*"),
    ("rewrite_edit", r"rewrite|reword|proofread|riscrivi|riformula|correggi il testo"),
    ("summarize", r"summari[sz]\w*|riassum\w*|sintetizza"),
    ("creative_planning", r"storyboard|shot list|lista delle riprese|direzione creativa"),
    ("creative_writing",
     r"write (?:a |the )?(?:story|script|poem)|scrivi (?:un |una |il |"
     r"la )?(?:storia|sceneggiatura|poesia)|dialogue|dialogo"),
    ("professional_writing",
     r"draft|bozza|redigi|scrivi.*(?:email|lettera|proposta)|write.*(?:email|letter|"
     r"proposal)"),
    ("product_comparison",
     r"compare.*(?:products|hotels|tools|prices)|confronta.*(?:prodotti|hotel|"
     r"strumenti|prezzi)|recommend\w*|consiglia\w*|best.*(?:hotel|tool)|"
     r"miglior\w*.*(?:hotel|strumento)"),
    ("fact_check",
     r"fact.check|verify (?:the |this )?claim|verifica.*(?:affermazione|notizia)|"
     r"vero che"),
    ("literature_review",
     r"literature review|systematic review|rassegna.*(?:letteratura|studi)|"
     r"revisione sistematica"),
    ("research_synthesis",
     r"research|ricerca approfondita|indaga|investiga|raccogli.*fonti|cross.source|"
     r"sintesi.*fonti"),
    ("web_lookup",
     r"search (?:the )?(?:web|online)|cerca\w* (?:sul web|online|in rete)|look up|"
     r"opening hours|orari di apertura|latest|ultime notizie|meteo|weather"),
    ("scanned_document_qa", r"scanned|scansionat\w*|ocr"),
    ("connected_knowledge_search",
     r"search.*(?:documents|messages).*(?:drive|slack|notion)|cerca.*(?:documenti|"
     r"messaggi).*(?:drive|slack|notion)"),
    ("local_knowledge_search",
     r"find.*(?:notes|files)|trova.*(?:appunti|file)|cerca.*(?:cartella|"
     r"file locali)"),
    ("workflow_automation",
     r"remind|reminder|ricordami|promemoria|every (?:day|week|friday)|"
     r"ogni (?:giorno|settimana|venerdi)|automatizza|automation"),
    ("inbox_calendar",
     r"inbox|mailbox|calendar|calendario|invitation|invito|send.*email|invia.*email"),
    ("github_admin", r"(?:create|close|label|crea|chiudi|etichetta).*(?:github|pull request)"),
    ("project_admin", r"milestone|project board|kanban|bacheca|create.*issues|crea.*ticket"),
    ("connected_app_update", r"update.*(?:crm|record)|aggiorna.*(?:crm|record)"),
    ("connected_app_read", r"crm|stato.*ticket|status.*issue"),
    ("ui_verify",
     r"test.*(?:ui|interface|browser)|verifica.*(?:interfaccia|layout)|"
     r"reproduce.*(?:form|browser)|riproduci.*(?:form|browser)"),
    ("browser_workflow", r"browser|web form|modulo online|compila.*form"),
    ("desktop_workflow", r"desktop app|applicazione desktop|app aperta"),
    ("file_organization",
     r"rename|organize.*files|rinomina|organizza.*file|sposta.*file|archive.*files"),
    ("presentation_authoring", r"slides?|presentation|presentazione|deck"),
    ("spreadsheet_work", r"spreadsheet|workbook|foglio di calcolo|formule|xlsx"),
    ("pdf_work", r"pdf"),
    ("document_authoring",
     r"docx|word document|documento word|formatted report|rapporto impaginato"),
    ("structured_extraction",
     r"extract.*(?:invoice|schema|fields)|estrai.*(?:fattur\w*|campi|dati)"),
    ("data_visualization", r"chart|plot|graph|grafico|visualizza.*dati|diagramma"),
    ("data_transform",
     r"deduplic\w*|clean.*data|pulisci.*dati|merge.*csv|unisci.*csv|convert.*csv"),
    ("database_work", r"sql|database|query"),
    ("math_modeling", r"simula\w*|theorem|teorema|proof|dimostrazion\w*|equation|equazione"),
    ("data_analysis",
     r"dataset|cohort|coort\w*|statistics|statistic\w*|anali[sz]\w*.*dati|"
     r"analy[sz]\w*.*data|csv"),
    ("design_canvas", r"design canvas|editable design|layout grafico|design modificabile"),
    ("cad_3d", r"cad|3d model|modell\w* 3d|geometry|geometria"),
    ("code_review",
     r"code review|review.*(?:patch|pull request|code)|revision\w*.*codice|"
     r"audit.*(?:security|sicurezza)"),
    ("write_tests",
     r"(?:write|add|crea|scrivi|aggiungi).*test|regression tests|"
     r"test di regressione"),
    ("refactor", r"refactor\w*|ristruttura.*codice"),
    ("fix", r"fix|debug\w*|bug|correggi.*(?:errore|codice)|ripara|failing test"),
    ("frontend_build",
     r"frontend|landing page|responsive|build.*(?:ui|website)|crea.*(?:interfaccia|"
     r"sito)"),
    ("implement",
     r"implement\w*|feature|funzionalita|aggiungi.*(?:supporto|endpoint)|"
     r"build.*(?:app|api)"),
    ("investigate",
     r"codebase|repository|architettura.*codice|trace.*(?:endpoint|function)|"
     r"spiega.*codice"),
    ("terminal",
     r"terminal|shell|command.line|riga di comando|installa|install|environment|"
     r"ambiente"),
    ("plan_decide", r"plan|piano|planning|pianifica|decid\w*|trade.off|strategia"),
    ("explain_tutor", r"explain|spiega|insegnami|teach|tutor\w*|come funziona"),
]


@dataclass
class Task:
    family: str
    effort: str = "low"
    apps: set[str] = field(default_factory=set)
    services: set[str] = field(default_factory=set)
    extra: set[str] = field(default_factory=set)
    families: set[str] = field(default_factory=set)


def classify(text, files=(), *, split=True):
    text = normalized(text)
    if split:
        parts = re.split(r";|\b(?:and then|then|e poi|poi|quindi)\b|\b(?:and|e)\s+(?=(?:"
                         + EDIT + r")\b)", text)
        if len(parts) > 1:
            steps = [classify(part, files, split=False) for part in parts if part.strip()]
            if not steps:
                return classify(text, files, split=False)
            task = max(steps, key=lambda s: (bool(s.apps or s.services), PRIMARY.get(s.family, 1)))
            for step in steps:
                task.families.add(step.family)
                task.apps |= step.apps
                task.services |= step.services
                task.extra |= step.extra
            task.effort = max((s.effort for s in steps), key=["low", "medium", "high"].index)
            return task
    family = next((key for key, rule in RULES if has(text, rule)), "general_assistance")
    if family == "general_assistance" and has(text, r"search|cerca|trova online"):
        family = "web_lookup"
    if has(text, r"(?:write|scrivi).*(?:video script|sceneggiatura|copione)"):
        family = "creative_writing"
    if has(text, r"book (?:a |an |the |me |us )?(?:table|flight|hotel|ticket|appointment)|"
           r"prenota\w*|purchase|acquista\w*|buy"):
        family = "browser_workflow"
    # Text/research deliverables take precedence over the subject being discussed.
    informational = family in {
        "translation", "rewrite_edit", "summarize", "creative_planning", "creative_writing",
        "professional_writing", "product_comparison", "fact_check", "literature_review",
        "research_synthesis", "web_lookup",
        "explain_tutor", "plan_decide",
    }
    apps = {key for key, pattern in APPS.items() if has(text, pattern)}
    services = {key for key, pattern in SERVICES.items() if has(text, pattern)}
    if not informational and family not in CODING:
        if apps & {"premiere", "resolve", "final_cut", "capcut"} and has(text, EDIT):
            family = "video_app_edit"
        elif apps & {"ableton", "logic", "reaper", "pro_tools"} and has(text, EDIT):
            family = "music_daw"
        elif apps & {"blender", "autocad"}:
            family = "cad_3d"
        elif "figma" in apps:
            family = "design_canvas"
        elif "photoshop" in apps:
            family = "image_editing"
        elif "excel" in apps:
            family = "spreadsheet_work"
        elif "powerpoint" in apps:
            family = "presentation_authoring"
        elif "word" in apps and has(text, EDIT):
            family = "document_authoring"
        elif has(text, r"transcrib\w*|trascriv\w*|trascrizion\w*"):
            family = "audio_transcription"
        elif has(text, r"voiceover|voice.over|voce narrante|text.to.speech"):
            family = "speech_generation"
        elif has(text, VIDEO):
            family = "video_generation" if has(text, r"generat\w*|genera\w*") else (
                "video_file_edit" if has(text, EDIT + r"|transcod\w*|crop|ritaglia|caption")
                else "video_understanding")
        elif has(text, AUDIO):
            family = "audio_edit" if has(text, EDIT + r"|mix|normalize|normalizza|mastering") \
                else "audio_transcription"
        elif has(text, r"image|immagin\w*|foto|picture|screenshot|illustra\w*"):
            family = "image_generation" if has(text, r"generat\w*|genera\w*|crea|create") else (
                "image_editing" if has(text, EDIT + r"|remove.*background|rimuovi.*sfondo")
                else "image_understanding")
        elif services and has(text, EDIT):
            family = "github_admin" if "github" in services else (
                "inbox_calendar" if services & {"gmail", "outlook", "calendar"}
                else "connected_app_update")
        elif services:
            family = "connected_knowledge_search" if has(text, r"find|search|cerca|trova") \
                else "connected_app_read"
    task = Task(family, families={family})
    if not informational and family not in CODING:
        task.apps = apps
        if apps:
            task.extra.add("target_app.read")
            if has(text, EDIT):
                task.extra |= {"target_app.edit", "target_app.verify"}
        task.services = services
    if family == "database_work" and has(text, EDIT):
        task.extra |= {"target_service.write", "target_service.verify"}
    if files:
        task.extra.add("files.read")
        if any(f.get("kind") == "image" for f in files):
            task.extra.add("image.inspect")
    # Explicit depth, or multiple concrete complexity signals. Length alone never escalates.
    if has(text, r"think deeply|think hard|reason carefully|ragiona a fondo|"
           r"ragiona con cura|analisi molto approfondita"):
        task.effort = "high"
    elif has(text, r"prove.*theorem|dimostra.*teorema|security audit|audit di sicurezza") or sum(
        has(text, pattern) for pattern in [r"distributed|distribuit\w*", r"concurren\w*",
                                          r"migration|migrazione", r"architecture|architettura",
                                          r"race condition|deadlock", r"cross.system|multi.sistema"]
    ) >= 2:
        task.effort = "medium"
    if has(text, r"quick|brief|breve|veloce|rapido|senza approfondire|do not think hard"):
        task.effort = "low"
    return task
