"""The default store: help texts in every prompt, without the heavy AI libraries."""
from __future__ import annotations

import subprocess
import sys

from backend.config import ROOT_DIR, Settings
from backend.prompt import PromptBuilder
from backend.rag import RagPipeline


def test_best_help_text_comes_first_and_all_reach_the_prompt():
    rag = RagPipeline(Settings(rag_store="help"))
    rag.load_index()
    out = rag.retrieve("How do I get my hall ticket?")
    assert out.chunks[0].page_title == "Hall ticket"
    prompt = PromptBuilder().build("How do I get my hall ticket?", out.chunks).messages[-1]["content"]
    assert all(row["text"][:40] in prompt for row in rag.metadata)


def test_question_without_a_match_still_gets_the_help_texts():
    rag = RagPipeline(Settings(rag_store="help"))
    rag.load_index()
    assert len(rag.retrieve("zzzz").chunks) == rag.index_size > 0


def test_build_without_documents_succeeds():
    assert not list((ROOT_DIR / "data").glob("*.txt")), "this test needs an empty data folder"
    subprocess.run([sys.executable, "scripts/ingest.py"], cwd=ROOT_DIR, check=True)


def test_model_failure_is_an_error_so_the_website_uses_its_own_help(monkeypatch):
    from fastapi.testclient import TestClient

    from backend import main

    monkeypatch.setattr(main.settings, "rag_store", "help")
    monkeypatch.setattr(main.settings, "demo_mode", False)
    with TestClient(main.app) as client:
        main.app.state.model_status = "ready"
        for answer, status in [("The assistant could not reach OpenRouter.", 503), ("Open Exams.", 200)]:
            monkeypatch.setattr(main.ModelRouter, "generate", lambda _self, _messages, a=answer: a)
            assert client.post("/chat", json={"query": "hall ticket?"}).status_code == status
