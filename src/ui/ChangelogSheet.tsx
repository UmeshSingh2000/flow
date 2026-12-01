import { useEffect, useState } from 'react';
import { useFlowStore } from '../state/store';
import { loadChangelog } from './vscodeBridge';
import { MarkdownView } from './MarkdownView';
import { IconX } from './icons';

/**
 * "What's new" sheet showing the packaged CHANGELOG.md inside the Flow UI.
 * The markdown arrives from the extension host over the message protocol; the
 * webview cannot read extension files itself, so a browser host shows an error
 * instead of silently rendering nothing.
 */
export function ChangelogSheet() {
  const open = useFlowStore((state) => state.changelogSheetOpen);
  const close = useFlowStore((state) => state.closeChangelogSheet);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadChangelog()
      .then((content) => {
        if (!cancelled) setMarkdown(content);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : 'Could not load the changelog.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  return (
    <section
      className="changelog-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Flow changelog"
    >
      <header className="sheet-head">
        <div className="sheet-title">
          <span className="eyebrow">CHANGELOG</span>
          <h2>What&apos;s new</h2>
        </div>
        <div className="sheet-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label="Close changelog"
            onClick={close}
          >
            <IconX size={15} />
          </button>
        </div>
      </header>
      <div className="changelog-body">
        {loading && <p className="menu-hint">Loading…</p>}
        {!loading && error && <p className="menu-hint">{error}</p>}
        {!loading && !error && markdown !== null && <MarkdownView markdown={markdown} />}
      </div>
    </section>
  );
}
