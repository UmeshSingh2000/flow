import { useEffect, useRef, useState } from 'react';
import { describeAiError, summarizeNode } from '../ai/tokenHarbor';
import type { Project } from '../core/types';
import { useAiStore } from '../state/aiStore';
import { MarkdownView } from './MarkdownView';

/**
 * AI summary for the node in the Properties panel. Nothing is sent until the
 * user clicks Summarize; the node context is built from the current project.
 */
export function NodeSummarizer({ project, nodeId }: { project: Project; nodeId: string }) {
  const settings = useAiStore((state) => state.settings);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const hasKey = settings.apiKey.length > 0;

  const run = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    setSummary('');
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      await summarizeNode(project, nodeId, {
        settings,
        signal: controller.signal,
        onDelta: (fragment) => setSummary((current) => current + fragment),
      });
    } catch (caught) {
      if (!controller.signal.aborted) setError(describeAiError(caught));
    } finally {
      controllerRef.current = null;
      setBusy(false);
    }
  };

  if (!hasKey) {
    return (
      <section className="assistant-section">
        <div className="section-title">
          <span>AI summary</span>
        </div>
        <p className="hint">
          Add a TokenHarbor API key in Settings to summarize this node.
        </p>
      </section>
    );
  }

  return (
    <section className="assistant-section">
      <div className="section-title">
        <span>AI summary</span>
        <button type="button" onClick={() => void run()} disabled={busy}>
          {busy ? 'Summarizing...' : 'Summarize'}
        </button>
      </div>

      {summary && <MarkdownView markdown={summary} />}

      {error && (
        <p className="hint" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}