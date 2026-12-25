import { useEffect } from 'react';
import { api } from '@/integrations/django/client';
import { toast } from 'sonner';

interface UseRealtimeNotificationsProps {
  userId?: string;
  enabled?: boolean;
}

/**
 * Toasts each new notification while the dashboard is open.
 * The rows themselves are written by inform() in api/campus/commands.py. The worker also sends them to phones.
 */
export function useRealtimeNotifications({ userId, enabled = true }: UseRealtimeNotificationsProps): null {
  useEffect(() => {
    if (!enabled || !userId) return;

    const channel = api.channel()
      .on(
        'INSERT',
        (payload) => {
          const n = payload.new as { title: string; message: string; type: string; metadata?: {kind?: string; assignment_id?: string} };
          if (["Assignment","Notice","Resource"].includes(n.title)) window.dispatchEvent(new Event("acadex:"+n.title));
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
