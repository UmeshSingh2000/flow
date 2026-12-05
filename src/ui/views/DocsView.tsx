import type { ViewProps } from './ProjectViews';
import { useMemo } from 'react';
import { NODE_TYPE_LABELS } from '../../core/types';
import { MarkdownView } from '../MarkdownView';
import { buildRows, searchRows } from './rows';

/** The whole project read as one document, with a coverage summary on top. */
export function DocsView({ project, search, selectNode, openInCanvas, openMarkdownEditor }: ViewProps) {

  const { rows, documented, withImages } = useMemo(() => {
    const all = buildRows(project);
    return {
      rows: searchRows(all, search),
      documented: all.filter((row) => row.node.markdown.trim()).length,
      withImages: all.filter((row) => row.node.images.length > 0).length,
    };
  }, [project, search]);

  return (
    <div className="view-scroll docs-view">
      <div className="docs-summary">
        <span>
          <strong>{documented}</strong> of {project.nodes.length} nodes documented
        </span>
        <span className="dot-sep" aria-hidden>
          ·
        </span>
        <span>
          <strong>{withImages}</strong> with images
        </span>
        <span className="dot-sep" aria-hidden>
          ·
        </span>
        <span>{openMarkdownEditor ? 'documentation is stored locally with the project' : 'shared read-only'}</span>
      </div>

      {rows.map((row) => (
        <article className="docs-entry" key={row.node.id}>
          <header className="docs-entry-head">
            <button
              type="button"
              className="docs-entry-title"
              onClick={() => selectNode(row.node.id)}
              onDoubleClick={() => openInCanvas(row.node.id)}
              title="Double-click to open on the canvas"
            >
              <span className={`type-dot type-dot-${row.node.type}`} aria-hidden />
              <span>{row.node.title}</span>
            </button>
            <span className="docs-entry-type">{NODE_TYPE_LABELS[row.node.type]}</span>
            {openMarkdownEditor && <button
              type="button"
              className="markdown-edit-btn"
              onClick={() => openMarkdownEditor(row.node.id)}
            >
              {row.node.markdown.trim() ? 'Edit' : 'Write'}
            </button>}
          </header>
          {row.snippet && <small className="search-snippet">{row.snippet}</small>}
          {row.node.description && (
            <p className="docs-entry-description">{row.node.description}</p>
          )}
          {row.node.markdown.trim() ? (
            <MarkdownView markdown={row.node.markdown} />
          ) : (
            <p className="hint">No Markdown notes yet.</p>
          )}
          {row.node.images.length > 0 && (
            <div className="docs-entry-images">
              {row.node.images.map((image) => (
                <img key={image.id} src={image.dataUrl} alt={image.name} />
              ))}
            </div>
          )}
        </article>
      ))}

      {rows.length === 0 && (
        <p className="view-empty">No nodes match “{search.trim()}”.</p>
      )}
    </div>
  );
}
