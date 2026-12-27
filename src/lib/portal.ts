import { useCallback, useEffect, useState } from "react";
import { djangoRequest } from "@/integrations/django/client";
import { toast } from "@/hooks/use-toast";
import { getErrorMessage } from "@/lib/utils";

/** One portal screen's own request: GET without a body, POST with one. */
export const portal = <T,>(path: string, body?: Record<string, unknown>) =>
  djangoRequest(`portal/${path}`, body) as unknown as Promise<T>;

/** Loads a portal screen and loads it again on reload(), or when `event` arrives. A null path loads nothing. */
export function usePortal<T>(path: string | null, event?: string) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((n) => n + 1), []);

  useEffect(() => {
    if (!path) return;
    let current = true;
    portal<T>(path).then(
      (data) => { if (current) setState({ path, data }); },
      (error: unknown) => { if (current) setState((s) => ({ path, data: s.path === path ? s.data : undefined, error: getErrorMessage(error) })); },
    );
    return () => { current = false; };
  }, [path, turn]);

  useEffect(() => {
    if (!event) return;
    window.addEventListener(event, reload);
    return () => window.removeEventListener(event, reload);
  }, [event, reload]);

  // An answer for another path is old news.
  const mine = state.path === path;
  return { data: mine ? state.data : undefined, error: mine ? state.error : undefined, reload };
}

/** Runs one action and says how it went. Returns true when it worked. */
export async function attempt(action: () => PromiseLike<unknown>, done: string) {
  try {
    const result = await action();
    const error = (result as { error?: unknown } | null)?.error;
    if (error instanceof Error) throw error;
    if (error) throw Error(getErrorMessage(error));
    toast({ title: done });
    return true;
  } catch (error) {
    toast({ title: "Not saved", description: getErrorMessage(error) || "Please try again.", variant: "destructive" });
    return false;
  }
}
