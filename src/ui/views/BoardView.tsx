import type { ViewProps } from './ProjectViews';
import { useMemo } from 'react';
import { NODE_TYPES, NODE_TYPE_LABELS } from '../../core/types';
import { buildRows, searchRows } from './rows';

/** Nodes grouped into a column per type — handy for spotting gaps at a glance. */
export function BoardView({ project, search, selectedNodeId, selectNode, openInCanvas }: ViewProps) {

  const columns = useMemo(() => {
    const rows = searchRows(buildRows(project), search);
    return NODE_TYPES.map((type) => ({
      type,
      rows: rows.filter((row) => row.node.type === type),
    })).filter((column) => column.rows.length > 0);
  }, [project, search]);

  return (
    <div className="board">
      {columns.map((column) => (
        <section className="board-column" key={column.type}>
          <header className="board-column-head">
            <span className={`type-dot type-dot-${column.type}`} aria-hidden />
            <span>{NODE_TYPE_LABELS[column.type]}</span>
            <span className="board-count">{column.rows.length}</span>
          </header>
          <div className="board-cards">
            {column.rows.map((row) => (
              <button
                key={row.node.id}
                type="button"
                className={`board-card${row.node.id === selectedNodeId ? ' is-selected' : ''}`}
                onClick={() => selectNode(row.node.id)}
                onDoubleClick={() => openInCanvas(row.node.id)}
                title="Double-click to open on the canvas"
              >
                <span className="board-card-title">{row.node.title}</span>
                {row.snippet && <small className="search-snippet">{row.snippet}</small>}
                {row.node.description && (
                  <span className="board-card-description">{row.node.description}</span>
                )}
                <span className="board-card-meta">
                  {row.parent && <span>in {row.parent.title}</span>}
                  {row.children > 0 && (
                    <span>
                      {row.children} child{row.children === 1 ? '' : 'ren'}
                    </span>
                  )}
                  {row.connections > 0 && <span>{row.connections} link{row.connections === 1 ? '' : 's'}</span>}
                  {row.node.markdown.trim() && <span className="doc-badge">Markdown</span>}
                  {row.node.images.length > 0 && (
                    <span className="doc-badge">{row.node.images.length} img</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {columns.length === 0 && (
        <p className="view-empty">No nodes match “{search.trim()}”.</p>
      )}
    </div>
  );
}
