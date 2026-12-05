import { DETAIL_FIELDS, NODE_TYPE_LABELS, type FlowNode } from './types';

export interface SearchMatch {
  field: string;
  excerpt: string;
}

/** Search the saved project only. Linked files contribute their paths. */
export function matchNode(node: FlowNode, query: string): SearchMatch | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return;

  function find(field: string, text: string | undefined): SearchMatch | undefined {
    if (!text) return;
    const index = text.toLowerCase().indexOf(needle);
    if (index < 0) return;
    const start = Math.max(0, index - 24);
    const end = Math.min(text.length, index + needle.length + 55);
    const context = text.slice(start, end).replace(/\s+/g, ' ').trim();
    return { field, excerpt: (start ? '…' : '') + context + (end < text.length ? '…' : '') };
  }

  const identity = find('Title', node.title) ?? find('ID', node.id) ?? find('Key', node.externalKey);
  if (identity) return identity;
  for (const file of node.provenance?.sourceFiles ?? []) {
    const match = find('File', file);
    if (match) return match;
  }
  const content = find('Description', node.description) ?? find('Markdown', node.markdown);
  if (content) return content;
  for (const { key, label } of DETAIL_FIELDS) {
    const match = find(label, node.details[key]);
    if (match) return match;
  }
  return find('Type', NODE_TYPE_LABELS[node.type]);
}

export function matchSnippet(match?: SearchMatch): string | undefined {
  return match && match.field !== 'Title' ? `${match.field} · ${match.excerpt}` : undefined;
}
