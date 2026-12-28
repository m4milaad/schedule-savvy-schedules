import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Row = { id: string; metadata: { kind: string; assignment_id?: string } };
let stored: Row[] = [];
let insert: (payload: { new: Row }) => void;
let status: (state: string) => void;

vi.mock('@/integrations/supabase/api', () => {
  const channel = {
    on: (_: string, { event }: { event: string }, handler: typeof insert) => { if (event === 'INSERT') insert = handler; return channel; },
    subscribe: (handler: typeof status) => { status = handler; return channel; },
  };
  const query = { select: () => query, eq: () => query, order: () => query, limit: () => Promise.resolve({ data: stored.map((r) => ({ title: 'T', message: 'M', type: 'info', is_read: false, created_at: '2026-01-01', ...r })), error: null }) };
  return { api: { channel: () => channel, removeChannel: vi.fn(), from: () => query } };
});

const { NotificationCenter } = await import('./NotificationCenter');
const heard: string[] = [];
const listen = (event: Event) => heard.push(event.type + ((event as CustomEvent<string | null>).detail ?? ''));
const names = ['acadex:library_request', 'acadex:Resource', 'acadex:graded'];

beforeEach(() => { heard.length = 0; names.forEach((n) => window.addEventListener(n, listen)); });
afterEach(() => names.forEach((n) => window.removeEventListener(n, listen)));

it('reloads open screens for new messages, also those missed while the connection was lost', async () => {
  stored = [{ id: '1', metadata: { kind: 'library_request' } }];
  const { getByRole } = render(<NotificationCenter userId="u" />);
  await waitFor(() => expect(getByRole('button').textContent).toBe('1'));
  expect(heard).toEqual([]); // already waiting

  const live = { id: '2', created_at: '2026-01-01', metadata: { kind: 'library_request' } };
  act(() => insert({ new: live }));
  expect(heard).toEqual(['acadex:library_request']);

  stored = [{ id: '4', metadata: { kind: 'grade', assignment_id: 'a' } }, { id: '3', metadata: { kind: 'Resource' } }, live, ...stored];
  act(() => status('SUBSCRIBED'));
  await waitFor(() => expect(getByRole('button').textContent).toBe('4'));
  expect(heard).toEqual(['acadex:library_request', 'acadex:Resource', 'acadex:graded' + 'a']);
});
