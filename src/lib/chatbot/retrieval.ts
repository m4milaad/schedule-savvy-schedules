import { api, djangoRequest } from "@/integrations/django/client";
import logger from "@/lib/logger";
import help from "@/lib/chatbot/help.json";

type SourceType = "web" | "pdf" | "doc";

export type ChatbotSource = {
  title: string;
  url: string;
  sourceType: SourceType;
  score: number;
};

export type ChatbotResponse = {
  answer: string;
  sources: ChatbotSource[];
  matchCount: number;
  elapsedMs: number;
  mode: string;
};

export type ChatHistoryTurn = {
  role: "user" | "assistant";
  content: string;
};

type BackendSource = {
  source_url: string;
  page_title: string;
  score?: number;
};

type BackendChatResponse = {
  answer: string;
  sources: BackendSource[];
  mode?: string;
};

const REQUEST_TIMEOUT_MS = 12000;

export async function fallbackGroundedSearch(question: string): Promise<ChatbotResponse> {
  const startedAt = performance.now();
  const qLower = question.toLowerCase();
  const tokens = qLower.split(/\W+/).filter((t) => t.length > 3);

  // 1. Search the help texts about using Acadex. A word in the title counts most.
  const [best] = help
    .map((item) => ({
      text: item.text,
      score: tokens.reduce((sum, t) =>
        sum + (item.page_title.toLowerCase().includes(t) ? 3 : 0) + (item.text.toLowerCase().includes(t) ? 1 : 0), 0),
    }))
    .sort((x, y) => y.score - x.score);
  if (best && best.score >= 3) {
    return {
      answer: best.text,
      sources: [],
      matchCount: 1,
      elapsedMs: Math.round(performance.now() - startedAt),
      mode: "app_help",
    };
  }

  // 2. Try the latest notices
  const noticeSources: ChatbotSource[] = [];
  let noticeText = "";

  try {
    const { data: notices } = await api
      .from("notices")
      .select("title, content, created_at")
      .order("created_at", { ascending: false })
      .limit(5);

    if (notices && notices.length > 0) {
      const matchingNotice = notices.find((n) =>
        Boolean(n && n.title) && tokens.some((word) => (n.title || "").toLowerCase().includes(word))
      );
      if (matchingNotice) {
        noticeText = `\n\n### Latest Notice: ${matchingNotice.title}\n${matchingNotice.content}`;
        noticeSources.push({
          title: `Notice: ${matchingNotice.title}`,
          url: "./",
          sourceType: "web",
          score: 0.92,
        });
      }
    }
  } catch {
    // The answer is still useful without a notice.
  }

  // Default fallback for unmatched queries
  return {
    // No made-up contacts here.
    answer: `### Acadex assistant

I could not find **"${question}"** in the help pages.

Your exam schedule, seat and leave applications are in your dashboard. For anything else, ask your department.${noticeText}`,
    sources: noticeSources,
    matchCount: noticeSources.length,
    elapsedMs: Math.round(performance.now() - startedAt),
    mode: "grounded_fallback",
  };
}


export const askKnowledgeBase = async (
  question: string,
  history: ChatHistoryTurn[] = [],
): Promise<ChatbotResponse> => {
  const startedAt = performance.now();

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const payload = (await djangoRequest("portal/chat/", {
      query: question,
      history: history.slice(-8),
    }, controller.signal)) as unknown as BackendChatResponse;
    if (payload.sources?.length || payload.mode === "personal") {
      const sources: ChatbotSource[] = (payload.sources ?? []).map((source) => {
        const normalizedUrl = source.source_url || "";
        const isPdf = normalizedUrl.toLowerCase().endsWith(".pdf");
        const isDoc = normalizedUrl.toLowerCase().endsWith(".docx") || normalizedUrl.toLowerCase().endsWith(".doc");
        return {
          title: source.page_title || "University document",
          url: normalizedUrl,
          sourceType: isPdf ? "pdf" : isDoc ? "doc" : "web",
          score: Number(source.score || 0),
        };
      });
      return {
        answer: payload.answer || "No answer returned.",
        sources,
        matchCount: sources.length,
        elapsedMs: Math.round(performance.now() - startedAt),
        mode: payload.mode || "hybrid_rag",
      };
    }
  } catch (error) {
    logger.warn("Backend API request failed or unreachable, falling back to grounded knowledge engine:", error);
  } finally {
    window.clearTimeout(timeout);
  }

  return fallbackGroundedSearch(question);
};


