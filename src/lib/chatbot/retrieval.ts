import { supabase } from "@/integrations/supabase/client";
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

const envApiUrl = (import.meta.env.VITE_CHATBOT_API_URL as string | undefined) || "";
const rawApiBaseUrl = envApiUrl.replace(/\/+$/, "");
const API_BASE_URL = rawApiBaseUrl;
const isLocalhostChatbotUrl = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(API_BASE_URL);
const isHttpsProduction = typeof window !== "undefined" && window.location.protocol === "https:";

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

  // 2. Try querying Supabase for live notices and matching rag_documents
  const supabaseSources: ChatbotSource[] = [];
  let supabaseAnswerExt = "";

  try {
    const { data: notices } = await supabase
      .from("notices")
      .select("title, content, created_at")
      .order("created_at", { ascending: false })
      .limit(5);

    if (notices && notices.length > 0) {
      const matchingNotice = notices.find((n) =>
        Boolean(n && n.title) && tokens.some((word) => (n.title || "").toLowerCase().includes(word))
      );
      if (matchingNotice) {
        supabaseAnswerExt = `\n\n### Latest Notice: ${matchingNotice.title}\n${matchingNotice.content}`;
        supabaseSources.push({
          title: `Notice: ${matchingNotice.title}`,
          url: "./",
          sourceType: "web",
          score: 0.92,
        });
      }
    }
  } catch {
    // Ignore Supabase connection issues silently
  }

  // Default fallback for unmatched queries
  return {
    // No made-up contacts here.
    answer: `### Acadex assistant

I could not find **"${question}"** in the help pages.

Your exam schedule, seat and leave applications are in your dashboard. For anything else, ask your department.${supabaseAnswerExt}`,
    sources: supabaseSources,
    matchCount: supabaseSources.length,
    elapsedMs: Math.round(performance.now() - startedAt),
    mode: "grounded_fallback",
  };
}


export const askKnowledgeBase = async (
  question: string,
  history: ChatHistoryTurn[] = [],
): Promise<ChatbotResponse> => {
  const startedAt = performance.now();

  // If a valid custom API URL is set (and not localhost when running on HTTPS production), try fetching backend API
  const canAttemptBackend = Boolean(API_BASE_URL) && (!isHttpsProduction || !isLocalhostChatbotUrl);

  if (canAttemptBackend) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${API_BASE_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          query: question,
          history: history.slice(-8),
        }),
      });
      if (response.ok) {
        const payload = (await response.json()) as BackendChatResponse;
        const sources: ChatbotSource[] = (payload.sources || []).filter((source) => source.source_url).map((source) => {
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
  }

  // Fallback seamlessly to Supabase + Grounded Knowledge Engine
  return fallbackGroundedSearch(question);
};


