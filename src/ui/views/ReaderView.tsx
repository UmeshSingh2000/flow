import type { ViewProps } from './ProjectViews';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MarkdownView } from '../MarkdownView';
import { buildRows, searchRows } from './rows';

export function ReaderView({ project, search: query, setSearch: setQuery, selectedNodeId: selected, selectNode: select, openMarkdownEditor: edit }: ViewProps) {
  const rows = useMemo(() => buildRows(project), [project]);
  const visible = useMemo(() => searchRows(rows, query), [rows, query]);
  const row = visible.find(({ node }) => node.id === selected) ?? visible[0];
  const index = visible.indexOf(row);
  const node = row?.node;
  const article = useRef<HTMLElement>(null);
  const [headings, setHeadings] = useState<HTMLElement[]>([]);

  useEffect(() => {
    setHeadings(Array.from(article.current?.querySelectorAll<HTMLElement>('.markdown-body :is(h1,h2,h3,h4,h5,h6)') ?? []));
  }, [node?.id, node?.markdown]);
  useEffect(() => {
    const container = article.current;
    if (!container) return;
    container.scrollTo(0, 0);
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const blocks = container.querySelectorAll<HTMLElement>('.markdown-body :is(p,pre,h1,h2,h3,h4,h5,h6,li,td)');
    const hit = Array.from(blocks).find(block => block.textContent?.toLowerCase().includes(needle));
    if (hit) container.scrollTop += hit.getBoundingClientRect().top - container.getBoundingClientRect().top;
  }, [node?.id, node?.markdown, query]);

  return <div className="reader">
    <nav className="reader-nav" aria-label="Documentation pages">
      <strong>Documentation</strong>
      <input type="search" aria-label="Search this project" placeholder="Search this project…" value={query}
        onChange={event => setQuery(event.target.value)} />
      {visible.map(({ node: page, depth, snippet }) => <button key={page.id}
        style={{ paddingLeft: 8 + Math.min(depth, 6) * 10 }}
        aria-current={node?.id === page.id ? 'page' : undefined}
        onClick={() => select(page.id)}>{page.title}{snippet && <small className="search-snippet">{snippet}</small>}</button>)}
      {!visible.length && <p className="hint">No matching pages.</p>}
    </nav>
    {node && <article className="reader-article" ref={article}>
      <div className="reader-content">
        <p className="reader-parent">{row.parent?.title ?? project.name}</p>
        <h1>{node.title}</h1>
        {node.description && <p className="reader-description">{node.description}</p>}
        {edit && <button className="markdown-edit-btn" onClick={() => edit(node.id)}>
          {node.markdown.trim() ? 'Edit this page' : 'Write documentation'}
        </button>}
        <MarkdownView markdown={node.markdown} />
        {node.images.map(image => <img className="reader-image" key={image.id} src={image.dataUrl} alt={image.name} />)}
        <footer>{[visible[index - 1], visible[index + 1]].map((neighbor, index) => neighbor &&
          <button key={neighbor.node.id} onClick={() => select(neighbor.node.id)}>
            <small>{index === 0 ? 'Previous' : 'Next'}</small>{neighbor.node.title}
          </button>)}</footer>
      </div>
    </article>}
    {headings.length > 0 && <nav className="reader-outline" aria-label="On this page">
      <strong>On this page</strong>
      {headings.map((heading, index) => <button key={index}
        onClick={() => heading.scrollIntoView({ block: 'start' })}>{heading.textContent}</button>)}
    </nav>}
  </div>;
}
