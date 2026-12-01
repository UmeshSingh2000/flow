import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../../core/types';
import { useFlowStore } from '../../state/store';
import { MarkdownView } from '../MarkdownView';
import { buildRows, matchesSearch } from './rows';

export function ReaderView({ project }: { project: Project }) {
  const selected = useFlowStore(state => state.selectedNodeId);
  const select = useFlowStore(state => state.selectNode);
  const edit = useFlowStore(state => state.openMarkdownEditor);
  const rows = useMemo(() => buildRows(project), [project]);
  const [query, setQuery] = useState('');
  const visible = rows.filter(({ node }) => matchesSearch(node, query));
  const row = rows.find(({ node }) => node.id === selected) ?? rows[0];
  const node = row?.node;
  const article = useRef<HTMLElement>(null);
  const [headings, setHeadings] = useState<HTMLElement[]>([]);

  useEffect(() => {
    setHeadings(Array.from(article.current?.querySelectorAll<HTMLElement>('.markdown-body :is(h1,h2,h3,h4,h5,h6)') ?? []));
  }, [node?.id, node?.markdown]);
  useEffect(() => { article.current?.scrollTo(0, 0); }, [node?.id]);

  return <div className="reader">
    <nav className="reader-nav" aria-label="Documentation pages">
      <strong>Documentation</strong>
      <input type="search" aria-label="Search documentation" placeholder="Search docs…" value={query}
        onChange={event => setQuery(event.target.value)} />
      {visible.map(({ node: page, depth }) => <button key={page.id}
        style={{ paddingLeft: 8 + Math.min(depth, 6) * 10 }}
        aria-current={node?.id === page.id ? 'page' : undefined}
        onClick={() => select(page.id)}>{page.title}</button>)}
      {!visible.length && <p className="hint">No matching pages.</p>}
    </nav>
    {node && <article className="reader-article" ref={article}>
      <div className="reader-content">
        <p className="reader-parent">{row.parent?.title ?? project.name}</p>
        <h1>{node.title}</h1>
        {node.description && <p className="reader-description">{node.description}</p>}
        <button className="markdown-edit-btn" onClick={() => edit(node.id)}>
          {node.markdown.trim() ? 'Edit this page' : 'Write documentation'}
        </button>
        <MarkdownView markdown={node.markdown} />
        {node.images.map(image => <img className="reader-image" key={image.id} src={image.dataUrl} alt={image.name} />)}
        <footer>{[rows[row.order - 1], rows[row.order + 1]].map((neighbor, index) => neighbor &&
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
