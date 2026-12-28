from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Iterable

from backend.rag import RetrievedChunk
from backend.text_cleanup import clean_text_artifacts

SYSTEM_PROMPT = (
    "You are NeMoX, the AI assistant in Acadex, an academic management app.\n"
    "Answer questions from students, teachers and administrators clearly, accurately and politely, using ONLY the supplied Context.\n\n"
    "Rules:\n"
    "1. Keep it short: a few sentences or numbered steps in Markdown. Use a table only for lists of records.\n"
    "2. Never invent or guess pages, buttons, contacts, dates or policies that are not in the Context.\n"
    "3. You cannot see the user's own marks, attendance, exams or other records. Say which page of the app shows them.\n"
    "4. Cite a source as [1] only when its Context block has a URL.\n"
    "5. If the Context does not answer the question, say that you do not know, and suggest asking the department."
)


@dataclass(slots=True)
class PromptPayload:
    """Structured turns for chat-templated models."""

    messages: list[dict[str, str]]
    source_urls: list[str]


class PromptBuilder:
    def __init__(self, token_limit: int = 4500):
        self.token_limit = token_limit
        self.tokenizer = None

    def _get_tokenizer(self):
        if self.tokenizer is None:
            try:
                from transformers import AutoTokenizer
                self.tokenizer = AutoTokenizer.from_pretrained("sentence-transformers/all-MiniLM-L6-v2")
            except Exception:
                self.tokenizer = None
        return self.tokenizer

    def _count_tokens(self, text: str) -> int:
        tok = self._get_tokenizer()
        if tok is not None:
            try:
                return len(tok.encode(text, add_special_tokens=False))
            except Exception:
                pass
        return max(1, len(text.split()))

    def build(
        self,
        query: str,
        chunks: Iterable[RetrievedChunk],
        history: list[dict[str, str]] | None = None,
    ) -> PromptPayload:
        selected_blocks: list[str] = []
        source_urls: list[str] = []
        history = history or []

        messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
        for turn in history[-6:]:
            role = turn.get("role")
            content = (turn.get("content") or "").strip()
            if role not in ("user", "assistant") or not content:
                continue
            messages.append({"role": role, "content": clean_text_artifacts(content)})

        user_header = f"Question:\n{query.strip()}\n\nContext:\n"
        used_tokens = self._count_tokens(user_header)

        chunk_list = list(chunks)
        q = query.lower()
        contact_intent = any(k in q for k in ("contact", "email", "phone", "mobile", "teacher", "faculty", "hod"))
        if contact_intent:
            def score_chunk(c: RetrievedChunk) -> tuple[int, int, float]:
                text = c.text.lower()
                url = c.source_url.lower()
                has_contact = 1 if re.search(r"\b(email|phone|mobile|tel|contact)\b|@", text) else 0
                source_bias = 1 if any(k in url for k in ("departlist", "department", "heads-coordinators", "contact")) else 0
                return (has_contact, source_bias, c.score)
            chunk_list.sort(key=score_chunk, reverse=True)

        for index, chunk in enumerate(chunk_list, start=1):
            title = clean_text_artifacts(chunk.page_title or "Untitled page")
            content = clean_text_artifacts(chunk.text)
            block = (
                f"[{index}] Title: {title}\n"
                f"URL: {chunk.source_url}\n"
                f"Content:\n{content}\n"
            )
            block_tokens = self._count_tokens(block)
            if used_tokens + block_tokens > self.token_limit:
                continue
            selected_blocks.append(block)
            source_urls.append(chunk.source_url)
            used_tokens += block_tokens

        context = "\n".join(selected_blocks)
        user_message = (
            f"{user_header}{context}\n\n"
            "Respond to the user in clean Markdown. Ground all claims in the context blocks above."
        )
        messages.append({"role": "user", "content": user_message})
        return PromptPayload(messages=messages, source_urls=source_urls)

