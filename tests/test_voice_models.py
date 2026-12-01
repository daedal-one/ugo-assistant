from ugo.voice import models, settings


def weights(folder, codec):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "model.safetensors").write_bytes(b"m" * 100)
    path = folder / codec
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"c" * 50)
    (folder / "config.json").write_bytes(b"{}")


def test_local_download_size_includes_codec_and_tokenizer_but_not_cache_metadata(
    tmp_path, monkeypatch,
):
    monkeypatch.setattr(settings, "ROOT", tmp_path)
    monkeypatch.setattr(settings, "uses_mlx", lambda: True)
    monkeypatch.setattr(models, "HF_HUB_CACHE", tmp_path / "hub")
    folder = tmp_path / "models" / "omnivoice-mlx-q4-g64"
    weights(folder, "audio_tokenizer/model.safetensors")
    (folder / "tokenizer.json").write_bytes(b"t" * 25)
    (folder / ".cache").mkdir()
    (folder / ".cache" / "metadata").write_bytes(b"x" * 200)
    omni, qwen = models.model_catalog()
    assert omni["downloadedBytes"] == 177
    assert omni["format"] == "MLX / Safetensors"
    assert qwen["downloadedBytes"] is None
    assert not (tmp_path / "hub").exists()  # Reading metadata never starts a download.


def test_hub_size_reads_the_active_snapshot_and_follows_cached_file_links(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "ROOT", tmp_path)
    monkeypatch.setattr(settings, "uses_mlx", lambda: True)
    monkeypatch.setattr(models, "HF_HUB_CACHE", tmp_path / "hub")
    root = tmp_path / "hub" / ("models--" + settings.QWEN_MODEL_ID.replace("/", "--"))
    revision = "a" * 40
    (root / "refs").mkdir(parents=True)
    (root / "refs" / "main").write_text(revision)
    folder = root / "snapshots" / revision
    weights(folder, "speech_tokenizer/model.safetensors")
    blob = root / "blobs" / "tokenizer"
    blob.parent.mkdir()
    blob.write_bytes(b"t" * 25)
    (folder / "vocab.json").symlink_to(blob)
    other = root / "snapshots" / ("b" * 40)
    weights(other, "speech_tokenizer/model.safetensors")
    assert models.model_catalog()[1]["downloadedBytes"] == 177


def test_incomplete_download_or_invalid_snapshot_reference_has_no_reported_size(
    tmp_path, monkeypatch,
):
    monkeypatch.setattr(models, "HF_HUB_CACHE", tmp_path)
    (tmp_path / "model.safetensors").write_bytes(b"partial")
    assert models.downloaded_bytes(tmp_path, "speech_tokenizer/model.safetensors") is None
    root = tmp_path / "models--example--model" / "refs"
    root.mkdir(parents=True)
    (root / "main").write_text("../../outside")
    assert models.cached_snapshot("example/model") is None


def test_non_mlx_runtime_reports_original_format_and_pinned_download(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "uses_mlx", lambda: False)
    monkeypatch.setattr(models, "HF_HUB_CACHE", tmp_path)
    folder = (
        tmp_path / ("models--" + settings.MODEL_ID.replace("/", "--"))
        / "snapshots" / settings.MODEL_REVISION
    )
    weights(folder, "audio_tokenizer/model.safetensors")
    omni = models.model_catalog()[0]
    assert omni["format"] == "PyTorch / Safetensors"
    assert omni["quantization"] == "Non quantizzato"
    assert omni["downloadedBytes"] == 152
