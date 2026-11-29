import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatTurn } from '../ai/tokenHarbor';
import { chatAboutNode, describeAiError } from '../ai/tokenHarbor';
import type { FlowNode, Project } from '../core/types';
import { useAiStore } from '../state/aiStore';
import { useActiveProject, useFlowStore, useSelectedNode } from '../state/store';
import { IconSparkles, IconX } from './icons';
import { MarkdownView } from './MarkdownView';

const PANEL_ID = 'node-chat-panel';
const TITLE_ID = 'node-chat-title';

/**
 * Floating entry point for chatting about the selected node. The button lives
 * in the canvas area so it never covers the Properties panel; the modal opens
 * over the app and closes on Escape, the close button, or the scrim.
 */
export function FloatingNodeChat() {
  const project = useActiveProject();
  const node = useSelectedNode();
  const view = useFlowStore((state) => state.view);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!node) setOpen(false);
  }, [node]);

  const close = useCallback(() => setOpen(false), []);

  if (!project || !node) return null;

  return (
    <>
      <div className={`chat-launcher${view === 'canvas' ? ' is-canvas' : ''}`}>
        <button
          type="button"
          className="chat-fab"
          title="Chat about this node"
          aria-label={`Chat about ${node.title}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? PANEL_ID : undefined}
          onClick={() => setOpen(true)}
        >
          <IconSparkles size={19} />
        </button>
      </div>
      {open && (
        <NodeChatDialog key={node.id} project={project} node={node} onClose={close} />
      )}
    </>
  );
}

function NodeChatDialog({
  project,
  node,
  onClose,
}: {
  project: Project;
  node: FlowNode;
  onClose: () => void;
}) {
  const settings = useAiStore((state) => state.settings);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const hasKey = settings.apiKey.length > 0;

  // Escape closes the chat without clearing the canvas selection behind it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // A closed dialog must not keep a request (or a socket) alive.
  useEffect(() => () => controllerRef.current?.abort(), []);

  // Keep the newest turn in view while a reply streams in.
  useEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [history]);

  const send = async (message: string) => {
    if (busy || !message) return;
    setError(null);
    setBusy(true);
    const controller = new AbortController();
    controllerRef.current = controller;
    const nextHistory: ChatTurn[] = [
      ...history,
      { role: 'user', content: message },
    ];
    setHistory([...nextHistory, { role: 'assistant', content: '' }]);
    try {
      const reply = await chatAboutNode(project, node.id, nextHistory, {
        settings,
        signal: controller.signal,
        onDelta: (fragment) =>
          setHistory((current) => {
            const copy = [...current];
            const last = copy[copy.length - 1];
            if (last?.role === 'assistant') {
              copy[copy.length - 1] = { ...last, content: last.content + fragment };
            }
            return copy;
          }),
      });
      setHistory([...nextHistory, { role: 'assistant', content: reply }]);
    } catch (caught) {
      if (!controller.signal.aborted) setError(describeAiError(caught));
      // Drop an empty placeholder so a failed turn does not stay in history.
      setHistory((current) =>
        current.length > 0 && current[current.length - 1].content === ''
          ? current.slice(0, -1)
          : current,
      );
    } finally {
      controllerRef.current = null;
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="chat-scrim"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <section
        id={PANEL_ID}
        className="chat-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
      >
        <header className="chat-head">
          <div className="chat-heading">
            <span className="eyebrow">AI CHAT</span>
            <h2 id={TITLE_ID}>{node.title}</h2>
          </div>
          <div className="chat-head-actions">
            {hasKey && history.length > 0 && (
              <button
                type="button"
                className="chat-clear"
                disabled={busy}
                onClick={() => setHistory([])}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="Close AI chat"
              onClick={onClose}
            >
              <IconX size={14} />
            </button>
          </div>
        </header>

        {!hasKey ? (
          <div className="chat-body">
            <p className="hint">
              Add a TokenHarbor API key in Settings to chat about this node.
            </p>
          </div>
        ) : (
          <>
            <div className="chat-body" ref={bodyRef} aria-live="polite">
              {history.length === 0 && (
                <div className="chat-empty">
                  <p>
                    Ask anything about <strong>{node.title}</strong>. Its current
                    documentation is sent with each message.
                  </p>
                </div>
              )}
              {history.map((turn, index) => (
                <div key={index} className={`chat-turn is-${turn.role}`}>
                  <span className="eyebrow">{turn.role === 'user' ? 'YOU' : 'AI'}</span>
                  {turn.role === 'assistant' ? (
                    turn.content ? (
                      <MarkdownView markdown={turn.content} />
                    ) : (
                      <p className="hint">Thinking...</p>
                    )
                  ) : (
                    <p>{turn.content}</p>
                  )}
                </div>
              ))}
              {error && (
                <p className="chat-error" role="alert">
                  {error}
                </p>
              )}
            </div>

            <footer className="chat-footer">
              <form
                className="chat-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const message = draft.trim();
                  if (!message || busy) return;
                  setDraft('');
                  void send(message);
                }}
              >
                <input
                  autoFocus
                  type="text"
                  aria-label="Ask about this node"
                  placeholder="Ask about this node..."
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  disabled={busy}
                />
                {busy ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => controllerRef.current?.abort()}
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn"
                    disabled={draft.trim() === ''}
                  >
                    Send
                  </button>
                )}
              </form>
            </footer>
          </>
        )}
      </section>
    </>
  );
}