import { useState, useEffect, useRef } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { calm } from '@/components/ui/motion';
import { Skeleton } from '@/components/ui/skeleton';
import { Bell, Check, CheckCheck, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import { api } from '@/integrations/supabase/api';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';

interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
  is_read: boolean;
  metadata: Record<string, any>;
  created_at: string;
}

interface NotificationCenterProps {
  userId?: string;
  /** Live items that aren't stored rows (e.g. pending approvals). Shown first, counted as unread. */
  pinned?: { id: string; title: string; message: string; onSelect: () => void }[];
}

export function NotificationCenter({ userId, pinned = [] }: NotificationCenterProps) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  // Derived, so inserts, updates and deletes (local or realtime) can't drift it.
  const newCount = notifications.filter((n) => !n.is_read).length;
  const unreadCount = newCount + pinned.length;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // The bell rings once when something new arrives, not for what was already waiting.
  const bell = useRef<HTMLSpanElement>(null);
  const known = useRef<number>();
  useGSAP(() => {
    if (loading) return;
    const before = known.current;
    known.current = newCount;
    if (before !== undefined && newCount > before && !calm())
      gsap.fromTo(bell.current, { rotation: 0 }, { keyframes: { rotation: [0, 16, -13, 9, -5, 0] }, duration: 0.8, ease: "power1.inOut", clearProps: "transform", overwrite: true });
  }, [newCount, loading]);

  // Open screens listen for their own kind and load again. What was already waiting at the first load is not news.
  const seen = useRef<Set<string>>();
  const announce = (rows: Notification[]) => {
    const fresh = rows.filter(n => !seen.current?.has(n.id));
    fresh.forEach(n => seen.current?.add(n.id));
    for (const kind of new Set(fresh.map(n => n.metadata?.kind))) if (kind) window.dispatchEvent(new Event('acadex:' + kind));
    for (const { metadata } of fresh) {
      if (metadata?.assignment_id && (metadata.kind === 'grade' || metadata.kind === 'submission'))
        window.dispatchEvent(new CustomEvent(metadata.kind === 'grade' ? 'acadex:graded' : 'acadex:submitted', { detail: metadata.assignment_id }));
    }
  };

  useEffect(() => {
    if (!userId) return;

    seen.current = undefined;
    loadNotifications();
    // A phone or laptop that slept missed what came in meanwhile.
    const catchUp = () => { if (!document.hidden) void loadNotifications(); };
    document.addEventListener('visibilitychange', catchUp);

    // Subscribe to new notifications
    const channel = api
      // Unique per mount: a reused topic throws when callbacks are added after subscribe (StrictMode, two bells).
      .channel(`user-notifications:${userId}:${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${userId}`
        },
        (payload) => {
          const newNotification = payload.new as Notification;
          setNotifications(prev => prev.some(n => n.id === newNotification.id) ? prev : [newNotification, ...prev]);
          if (seen.current) announce([newNotification]);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${userId}`
        },
        (payload) => {
          const updated = payload.new as Notification;
          setNotifications(prev => prev.map(n => n.id === updated.id ? updated : n));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${userId}`
        },
        (payload) => {
          const deleted = payload.old as Notification;
          setNotifications(prev => prev.filter(n => n.id !== deleted.id));
        }
      )
      // Also called after a lost connection comes back; messages sent in between are not repeated.
      .subscribe((status) => { if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) void loadNotifications(); });

    return () => {
      document.removeEventListener('visibilitychange', catchUp);
      void api.removeChannel(channel);
    };
  }, [userId]);

  const loadNotifications = async () => {
    if (!userId) return;

    const { data, error } = await api
      .from('user_notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (!error && data) {
      const rows = data as Notification[];
      setNotifications(rows);
      if (seen.current) announce(rows);
      else seen.current = new Set(rows.map(n => n.id));
    }
    setLoading(false);
  };

  const markAsRead = async (id: string) => {
    const { error } = await api
      .from('user_notifications')
      .update({ is_read: true })
      .eq('id', id);

    if (!error) {
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
    }
  };

  const markAllAsRead = async () => {
    if (!userId) return;
    const { error } = await api
      .from('user_notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (!error) {
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    }
  };

  const deleteNotification = async (id: string) => {
    const { error } = await api
      .from('user_notifications')
      .delete()
      .eq('id', id);

    if (!error) {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }
  };

  const clearAll = async () => {
    if (!userId) return;
    const { error } = await api
      .from('user_notifications')
      .delete()
      .eq('user_id', userId);

    if (!error) {
      setNotifications([]);
    }
  };

  // Neutral rows, only errors keep a coloured edge.
  const getTypeStyles = (type: Notification['type']) => type === 'error' ? 'border-l-destructive' : 'border-l-transparent';

  if (!userId) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
          className="relative h-8 w-8 text-muted-foreground"
        >
          <span ref={bell} className="inline-flex origin-top"><Bell className="h-5 w-5" /></span>
          {unreadCount > 0 && (
            <Badge 
              className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full p-0 text-xs bg-destructive text-destructive-foreground"
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 overflow-hidden rounded-lg border bg-popover p-0 md:w-96"
        align="end"
      >
        <div className="flex items-center justify-between border-b p-3">
          <h3 className="font-semibold text-sm tracking-tight">Notifications</h3>
          <div className="flex gap-1">
            {notifications.some((n) => !n.is_read) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={markAllAsRead}
                className="h-7 text-xs"
              >
                <CheckCheck className="h-3 w-3 mr-1" />
                Mark all read
              </Button>
            )}
            {notifications.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                aria-label="Clear all notifications"
                title="Clear all"
                onClick={clearAll}
                className="h-7 text-xs text-destructive hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>

        <ScrollArea className={cn(notifications.length + pinned.length > 3 && "h-[300px] md:h-[400px]")}>
          {pinned.length > 0 && (
            <div className="divide-y border-b">
              {pinned.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className="flex w-full flex-col gap-1 p-3 text-left hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {item.title}
                    <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                  </span>
                  <span className="text-xs text-muted-foreground">{item.message}</span>
                </button>
              ))}
            </div>
          )}
          {loading ? (
            <div className="flex flex-col gap-2 p-3" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex flex-col gap-1.5 py-1">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
          ) : notifications.length === 0 && pinned.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <p className="text-sm">You're all caught up</p>
            </div>
          ) : (
            <div className="divide-y">
              {notifications.map((notification) => (
                <div
                  key={notification.id}
                  className={cn(
                    'p-3 border-l-4 transition-colors hover:bg-muted/50',
                    getTypeStyles(notification.type),
                    !notification.is_read && 'bg-opacity-100'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className={cn(
                          'text-sm truncate',
                          !notification.is_read && 'font-semibold'
                        )}>
                          {notification.title}
                        </p>
                        {!notification.is_read && (
                          <span className="h-2 w-2 rounded-full bg-primary flex-shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                        {notification.message}
                      </p>
                      {["enrollment","marks","attendance","seat","result","library","leave","Assignment","Resource","Notice","mark_query","duty"].includes(notification.metadata?.kind) && (
                        <button className="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => {
                          if (!notification.is_read) void markAsRead(notification.id);
                          setOpen(false);
                          window.dispatchEvent(new CustomEvent("acadex:open-update", { detail: notification.metadata.kind }));
                        }}>View details</button>
                      )}
                      {["leave_request","library_request"].includes(notification.metadata?.kind) && (
                        <button className="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => {
                          if (!notification.is_read) void markAsRead(notification.id);
                          setOpen(false);
                          window.dispatchEvent(new CustomEvent("acadex:open-request", {detail:notification.metadata.kind}));
                        }}>Review requests</button>
                      )}
                      {["submission","grade"].includes(notification.metadata?.kind) && (
                        <button className="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => {
                          if (!notification.is_read) void markAsRead(notification.id);
                          setOpen(false);
                          window.dispatchEvent(new CustomEvent(notification.metadata.kind==="grade"?"acadex:feedback":"acadex:review", {detail:notification.metadata.assignment_id}));
                        }}>{notification.metadata.kind==="grade"?"View feedback":"View submissions"}</button>
                      )}
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                      </p>
                    </div>
                    <div className="flex gap-1 flex-shrink-0">
                      {!notification.is_read && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          aria-label="Mark as read"
                          onClick={() => markAsRead(notification.id)}
                        >
                          <Check className="h-3 w-3" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-destructive"
                        aria-label="Dismiss"
                        onClick={() => deleteNotification(notification.id)}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
