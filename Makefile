# Ugo: dipendenze, modelli, profili voce, avvio e controlli.
.PHONY: help install setup models voices run test

help:
	@echo "make install  tutto: dipendenze, modelli e profili voce"
	@echo "make setup    dipendenze Python e interfaccia (uv, pnpm, build)"
	@echo "make models   scarica Parakeet (trascrizione), OmniVoice e Qwen3-TTS (sintesi vocale)"
	@echo "make voices   installa i profili voce inclusi"
	@echo "make run      avvia Ugo su http://127.0.0.1:8792"
	@echo "make test     test Python, ruff, test e build dell'interfaccia"

install: setup models voices

setup:
	uv sync --locked
	cd web && pnpm install --frozen-lockfile && pnpm assets && pnpm build

models:
	uv run python -m scripts.models

voices:
	uv run python -m scripts.install_voices

run:
	uv run python -m ugo

test:
	uv run pytest -q
	uv run ruff check .
	cd web && pnpm test && pnpm build
