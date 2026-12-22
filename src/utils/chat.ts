/**
 * Room text chat: limits, sanitizing and this session's history. The wire message (`chat`) is in
 * multiplayer.ts; the history lives here so it survives the panel and a reconnect.
 */

export const CHAT_MAX_LENGTH = 200;
const HISTORY_LIMIT = 100;
/** C0/C1 controls, line separators and bidi overrides (they would reorder the line around them) */
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/** Untrusted value -> one line of at most CHAT_MAX_LENGTH characters ('' = nothing to send) */
export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const line = raw.slice(0, CHAT_MAX_LENGTH * 4).replace(UNSAFE_CHARS, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(line).slice(0, CHAT_MAX_LENGTH).join('');
}

/** At most `max` messages per `windowMs` for each key */
export function createRateLimiter(max: number, windowMs: number) {
  const sent = new Map<string, number[]>();
  return {
    allow(key: string): boolean {
      const now = Date.now();
      const recent = (sent.get(key) ?? []).filter((t) => now - t < windowMs);
      const ok = recent.length < max;
      if (ok) recent.push(now);
      sent.set(key, recent);
      return ok;
    },
    forget(key: string): void {
      sent.delete(key);
    },
    clear(): void {
      sent.clear();
    },
  };
}

export interface ChatMessage {
  id: number;
  /** null: a notice from the game (somebody joined / left) */
  peerId: string | null;
  nickname: string;
  color: string;
  text: string;
  /** Date.now() on our side */
  at: number;
}

let messages: readonly ChatMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly ChatMessage[]): void {
  messages = next;
  listeners.forEach((l) => l());
}

export function addChatMessage(message: Omit<ChatMessage, 'id' | 'at'>): void {
  publish([...messages.slice(1 - HISTORY_LIMIT), { ...message, id: nextId++, at: Date.now() }]);
}

export function clearChat(): void {
  if (messages.length) publish([]);
}

export function getChatMessages(): readonly ChatMessage[] {
  return messages;
}

export function subscribeChat(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
