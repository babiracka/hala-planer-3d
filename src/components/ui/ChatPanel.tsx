import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { MessageSquare, Send } from 'lucide-react';
import { CHAT_MAX_LENGTH, ChatMessage, getChatMessages, sanitizeChatText, subscribeChat } from '../../utils/chat';
import type { ChatSendResult } from '../../utils/multiplayer';
import { acquireUiModal, isUiModalOpen } from '../../utils/uiModal';
import './ChatPanel.css';

const OPEN_KEY = 'KeyJ';
/** A line stays this long, then fades out over FADE_MS */
const SHOW_MS = 9000;
const FADE_MS = 1000;
const FEED_LINES = 5;

interface ChatPanelProps {
  isMobile: boolean;
  localPeerId: string | null;
  onSend: (text: string) => ChatSendResult;
}

const Line: React.FC<{ message: ChatMessage; mine: boolean; fade: boolean }> = ({ message, mine, fade }) => {
  // Negative delay: a line shown again (chat closed) doesn't start its life over
  const style = useMemo(
    () => (fade ? { animationDelay: `${SHOW_MS - (Date.now() - message.at)}ms` } : undefined),
    [fade, message.at]
  );
  return (
    <div className={`chat-line ${message.peerId === null ? 'notice' : ''} ${fade ? 'fading' : ''}`} style={style}>
      <span className="chat-nick" style={message.color ? ({ '--chat-color': message.color } as React.CSSProperties) : undefined}>
        {message.nickname}
        {mine ? ' (Ty)' : ''}
        {message.peerId === null ? '' : ':'}
      </span>{' '}
      {message.text}
    </div>
  );
};

/**
 * Room chat: recent lines that fade away, `J` (or the button) to write. While the field is open
 * the game ignores the keyboard (uiModal) and the key events stay inside the field.
 */
export const ChatPanel: React.FC<ChatPanelProps> = ({ isMobile, localPeerId, onSend }) => {
  const messages = useSyncExternalStore(subscribeChat, getChatMessages);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);

  // Synchronous, so that a tap on the button brings up the phone keyboard (iOS needs the gesture)
  const openChat = () => {
    if (isUiModalOpen()) return;
    flushSync(() => {
      setOpen(true);
      setHint(null);
    });
    input.current?.focus();
  };
  const openRef = useRef(openChat);
  openRef.current = openChat;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== OPEN_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      e.preventDefault(); // or the letter lands in the field
      openRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.exitPointerLock?.();
    return acquireUiModal();
  }, [open]);

  useLayoutEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, messages]);

  const close = () => setOpen(false);

  const submit = () => {
    if (!sanitizeChatText(draft)) return close();
    const result = onSend(draft);
    if (result === 'sent') {
      setDraft('');
      close();
    } else {
      setHint(result === 'rate_limited' ? 'Za szybko, odczekaj chwilę' : 'Brak połączenia z pokojem');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keeps what is typed away from every game shortcut listening on the window
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const shown = open ? messages : messages.filter((m) => Date.now() - m.at < SHOW_MS + FADE_MS).slice(-FEED_LINES);

  return (
    <div className={`chat-panel ${isMobile ? 'mobile' : ''} ${open ? 'open' : ''}`}>
      {/* preventDefault: touching the history or a button must not blur (and close) the field */}
      <div className="chat-log" ref={log} onMouseDown={(e) => e.preventDefault()} aria-live="polite">
        {shown.map((m) => (
          <Line key={m.id} message={m} mine={m.peerId !== null && m.peerId === localPeerId} fade={!open} />
        ))}
        {open && !messages.length && <div className="chat-line notice">Nikt jeszcze nic nie napisał.</div>}
      </div>
      {open ? (
        <>
          <div className="chat-compose">
            <input
              ref={input}
              type="text"
              value={draft}
              maxLength={CHAT_MAX_LENGTH}
              placeholder="Napisz do pokoju…"
              aria-label="Wiadomość na czacie"
              enterKeyHint="send"
              autoComplete="off"
              onChange={(e) => {
                setDraft(e.target.value);
                setHint(null);
              }}
              onKeyDown={onKeyDown}
              onBlur={close}
            />
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={submit} aria-label="Wyślij">
              <Send size={16} />
            </button>
          </div>
          {hint && <div className="chat-hint" role="status">{hint}</div>}
        </>
      ) : (
        <button
          type="button"
          className="chat-open"
          onMouseDown={(e) => e.preventDefault()}
          onClick={openChat}
          title="Czat w pokoju (J)"
        >
          <MessageSquare size={14} />
          <span>Czat</span>
          {!isMobile && <kbd>J</kbd>}
        </button>
      )}
    </div>
  );
};
