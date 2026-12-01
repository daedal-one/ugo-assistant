from huggingface_hub import snapshot_download

from ugo.audio.process import STT_MODEL
from ugo.voice.settings import QWEN_MODEL_ID, download_model, runtime_model

print(f"· {STT_MODEL}", flush=True)
snapshot_download(STT_MODEL)
print(f"· {runtime_model()[0]}", flush=True)
download_model()
print(f"· {QWEN_MODEL_ID}", flush=True)
snapshot_download(QWEN_MODEL_ID)
print("Modelli pronti.")
