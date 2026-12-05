import { useEffect, useRef, useState } from 'react';
import { getRootNode } from '../core/graph';
import {
  CONNECTION_TYPE_LABELS,
  DETAIL_FIELDS,
  NODE_TYPE_LABELS,
} from '../core/types';
import type {
  FlowConnection,
  FlowNode,
  Project,
} from '../core/types';
import { IconCopy, IconX } from './icons';
import { MarkdownView } from './MarkdownView';
import { copyText } from './vscodeBridge';

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface SharedImageViewerState {
  nodeId: string;
  imageId: string;
}

export interface SharedMarkdownViewerState {
  nodeId: string;
}

/** Read-only properties panel for the guest viewer. */
export function SharedProperties({
  project,
  node,
  connection,
  onCloseNode,
  onCloseConnection,
  onOpenNode,
  onOpenImage,
  onExpandMarkdown,
}: {
  project: Project;
  node: FlowNode | null;
  connection: FlowConnection | null;
  onCloseNode(): void;
  onCloseConnection(): void;
  onOpenNode(nodeId: string): void;
  onOpenImage(nodeId: string, imageId: string): void;
  onExpandMarkdown(nodeId: string): void;
}) {
  if (node) {
    const rootNode = getRootNode(project);
    const isRoot = rootNode?.id === node.id;
    const parent = node.parentId
      ? project.nodes.find((candidate) => candidate.id === node.parentId)
      : null;
    const links = project.connections.filter(
      (candidate) => candidate.source === node.id || candidate.target === node.id,
    );
    const detailCount = Object.values(node.details).filter(
      (value) => value.trim().length > 0,
    ).length;

    return (
      <aside className="properties shared-properties" aria-label="Node details">
        <header className="panel-head">
          <div>
            <div className="eyebrow">NODE DETAILS</div>
            <h2>Properties</h2>
          </div>
          <div className="panel-head-tools">
            <span className="read-only-badge">Read-only</span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close details"
              onClick={onCloseNode}
            >
              <IconX size={14} />
            </button>
          </div>
        </header>

        <div className="panel-body">
          <div className="shared-detail-title">{node.title}</div>

          <div className="field readonly-field">
            <span>Type</span>
            <p className="readonly-value type-value">
              <span className={`type-dot type-dot-${node.type}`} aria-hidden />
              {NODE_TYPE_LABELS[node.type]}
            </p>
          </div>

          {node.description.trim() && (
            <div className="field readonly-field">
              <span>Description</span>
              <p className="readonly-value">{node.description}</p>
            </div>
          )}

          <section className="markdown-section">
            <div className="section-title">
              <span>Markdown</span>
              {node.markdown?.trim() ? (
                <button
                  type="button"
                  className="markdown-edit-btn"
                  title="Open a large, readable preview of this Markdown"
                  onClick={() => onExpandMarkdown(node.id)}
                >
                  Expand
                </button>
              ) : null}
            </div>
            {node.markdown?.trim() ? (
              <div className="markdown-preview">
                <MarkdownView markdown={node.markdown} />
              </div>
            ) : (
              <p className="hint">No Markdown documentation.</p>
            )}
          </section>

          {node.images.length > 0 && (
            <section className="images-section">
              <div className="section-title">
                <span>Images</span>
                <span className="count">{node.images.length}</span>
              </div>
              <ul className="image-grid">
                {node.images.map((image) => (
                  <li key={image.id} className="image-cell">
                    <button
                      type="button"
                      className="image-thumb"
                      title={`View ${image.name}`}
                      onClick={() => onOpenImage(node.id, image.id)}
                    >
                      <img src={image.dataUrl} alt={image.name} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="field readonly-field">
            <span>Parent node</span>
            <p className="readonly-value">
              {isRoot
                ? 'Top-level node (project root)'
                : parent
                  ? parent.title
                  : 'Top-level node'}
            </p>
          </div>

          <details className="docs-section" open>
            <summary>
              <span>Documentation</span>
              <span className="count">{detailCount}/8</span>
            </summary>
            <div className="docs-fields">
              {DETAIL_FIELDS.map((field) => (
                <div className="field readonly-field" key={field.key}>
                  <span>{field.label}</span>
                  <p className="readonly-value">
                    {node.details[field.key].trim() || '—'}
                  </p>
                </div>
              ))}
            </div>
          </details>

          <section className="linked-section">
            <div className="section-title">
              <span>Connected nodes</span>
              <span className="count">{links.length}</span>
            </div>
            {links.length === 0 ? (
              <p className="hint">This node has no graph connections.</p>
            ) : (
              <ul className="linked-list">
                {links.map((link) => {
                  const outgoing = link.source === node.id;
                  const otherId = outgoing ? link.target : link.source;
                  const other = project.nodes.find(
                    (candidate) => candidate.id === otherId,
                  );
                  if (!other) return null;
                  const label =
                    link.label.trim() ||
                    (link.type ? CONNECTION_TYPE_LABELS[link.type] : '');
                  return (
                    <li key={link.id} className="linked-item">
                      <button
                        type="button"
                        className="linked-open"
                        onClick={() => onOpenNode(other.id)}
                      >
                        <span className="linked-arrow" aria-hidden>
                          {outgoing ? '→' : '←'}
                        </span>
                        <span className="linked-name">{other.title}</span>
                        {label && <span className="linked-label">{label}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <p className="meta-line">Updated {formatDate(node.updatedAt)}</p>
        </div>
      </aside>
    );
  }

  if (connection) {
    const source = project.nodes.find(
      (candidate) => candidate.id === connection.source,
    );
    const target = project.nodes.find(
      (candidate) => candidate.id === connection.target,
    );

    return (
      <aside className="properties shared-properties" aria-label="Connection details">
        <header className="panel-head">
          <div>
            <div className="eyebrow">CONNECTION DETAILS</div>
            <h2>Relationship</h2>
          </div>
          <div className="panel-head-tools">
            <span className="read-only-badge">Read-only</span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close details"
              onClick={onCloseConnection}
            >
              <IconX size={14} />
            </button>
          </div>
        </header>

        <div className="panel-body">
          <div className="connection-endpoints">
            <span>{source?.title ?? 'Unknown'}</span>
            <span className="linked-arrow" aria-hidden>
              →
            </span>
            <span>{target?.title ?? 'Unknown'}</span>
          </div>

          <div className="field readonly-field">
            <span>Label</span>
            <p className="readonly-value">{connection.label.trim() || '—'}</p>
          </div>

          <div className="field readonly-field">
            <span>Relationship type</span>
            <p className="readonly-value">
              {connection.type ? CONNECTION_TYPE_LABELS[connection.type] : 'No type'}
            </p>
          </div>

          <p className="hint">
            Connections are stored separately from hierarchy, so they can cross
            branches and survive re-parenting.
          </p>
          <p className="meta-line">Updated {formatDate(connection.updatedAt)}</p>
        </div>
      </aside>
    );
  }

  return null;
}

/** Full-screen lightbox for the guest viewer. */
export function SharedImageViewer({
  project,
  viewer,
  onClose,
}: {
  project: Project;
  viewer: SharedImageViewerState | null;
  onClose(): void;
}) {
  useEffect(() => {
    if (!viewer) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [viewer, onClose]);

  if (!viewer) return null;
  const node = project.nodes.find((candidate) => candidate.id === viewer.nodeId);
  const image = node?.images.find((candidate) => candidate.id === viewer.imageId);
  if (!node || !image) return null;

  return (
    <div className="image-viewer" role="dialog" aria-modal="true" aria-label={image.name}>
      <div className="image-viewer-scrim" onClick={onClose} />
      <figure className="image-viewer-frame">
        <img src={image.dataUrl} alt={image.name} />
        <figcaption>
          <span className="image-viewer-name">{image.name}</span>
          <span className="image-viewer-meta">
            attached to “{node.title}”
            {image.width > 0 ? ` · ${image.width}×${image.height}` : ''}
          </span>
        </figcaption>
      </figure>
      <button
        type="button"
        className="image-viewer-close"
        aria-label="Close image"
        onClick={onClose}
      >
        <IconX size={16} />
      </button>
    </div>
  );
}

/**
 * Bottom sheet with a large, readable preview of a node's Markdown in the
 * guest viewer, where the side panel is too narrow for long documents.
 * "Copy source" copies the original Markdown text, not the rendered preview.
 */
export function SharedMarkdownSheet({
  project,
  viewer,
  onClose,
}: {
  project: Project;
  viewer: SharedMarkdownViewerState | null;
  onClose(): void;
}) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Capture phase, so Escape closes this sheet before the app-wide handler
  // clears the node selection underneath it.
  useEffect(() => {
    if (!viewer) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [viewer, onClose]);

  useEffect(() => {
    if (!viewer) {
      setCopied('idle');
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
  }, [viewer]);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  if (!viewer) return null;
  const node = project.nodes.find((candidate) => candidate.id === viewer.nodeId);
  if (!node) return null;

  const markdown = node.markdown ?? '';

  const copyMarkdown = () => {
    void copyText(markdown).then((ok) => {
      setCopied(ok ? 'ok' : 'failed');
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied('idle'), ok ? 1600 : 2400);
    });
  };

  return (
    <div className="sheet-scrim" onClick={onClose}>
      <section
        className="markdown-sheet shared-markdown-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Markdown documentation for ${node.title}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sheet-head">
          <div className="sheet-title">
            <span className="eyebrow">MARKDOWN · READ-ONLY</span>
            <h2>{node.title}</h2>
          </div>
          <div className="sheet-actions">
            <button
              type="button"
              className="btn sheet-copy-btn"
              title="Copies the original Markdown source, not the rendered preview"
              disabled={!markdown.trim()}
              onClick={copyMarkdown}
            >
              <IconCopy size={12} />
              {copied === 'ok'
                ? 'Copied'
                : copied === 'failed'
                  ? 'Copy failed'
                  : 'Copy source'}
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close Markdown preview"
              onClick={onClose}
            >
              <IconX size={14} />
            </button>
          </div>
        </header>

        <div className="sheet-body">
          <div className="sheet-preview">
            <div className="sheet-preview-inner">
              {markdown.trim() ? (
                <MarkdownView markdown={markdown} />
              ) : (
                <p className="hint">This node has no Markdown documentation.</p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
