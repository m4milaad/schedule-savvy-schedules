import { useEffect } from 'react';
import { api } from '@/integrations/supabase/api';
import { toast } from 'sonner';

interface UseRealtimeNotificationsProps {
  userId?: string;
  enabled?: boolean;
}

/**
 * Toasts each new notification while the dashboard is open.
 * The rows themselves are written by database functions and triggers, which also push them to the Android app.
 */
export function useRealtimeNotifications({ userId, enabled = true }: UseRealtimeNotificationsProps): null {
  useEffect(() => {
    if (!enabled || !userId) return;

    const channel = api
      .channel(`notification-toasts:${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${userId}` },
        (payload) => {
          const n = payload.new as { title: string; message: string; type: string; metadata?: {kind?: string; assignment_id?: string} };
          // Open screens listen for their own kind and load again.
          if (n.metadata?.kind) window.dispatchEvent(new Event("acadex:" + n.metadata.kind));
          const graded = n.metadata?.kind === "grade";
          const id = (graded || n.metadata?.kind === "submission") && n.metadata?.assignment_id;
          if (id) {
            window.dispatchEvent(new CustomEvent(graded?"acadex:graded":"acadex:submitted", {detail:id}));
            toast.info(n.title, {description:n.message, duration:10000, action: {
              label:graded?"View feedback":"View submissions",
              onClick: () => window.dispatchEvent(new CustomEvent(graded?"acadex:feedback":"acadex:review", {detail:id})),
            }});
            return;
          }
          const show = n.type === 'success' ? toast.success : n.type === 'warning' ? toast.warning : n.type === 'error' ? toast.error : toast.info;
          show(n.title, { description: n.message, duration: n.type === 'warning' ? 10000 : 8000 });
        }
      )
      .subscribe();

    return () => {
      void api.removeChannel(channel);
    };
  }, [userId, enabled]);

  return null;
}
