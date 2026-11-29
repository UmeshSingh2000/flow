/**
 * Builds the plain-text context an AI request receives for one node.
 *
 * Pure domain code: no React, browser, or network dependencies, so the same
 * text can be produced by the web app or a future VS Code webview. Only the
 * selected node and its immediate relationships are included, never the whole
 * project, so a request carries the minimum data needed.
 */

import { CONNECTION_TYPE_LABELS, DETAIL_FIELDS, NODE_TYPE_LABELS } from './types';
import type { FlowNode, Project } from './types';

/** Upper bound on context size, in characters, to keep requests predictable. */
export const MAX_CONTEXT_CHARS = 12_000;

export const CONTEXT_TRUNCATED_MARKER = '\n[Context truncated to fit the request size limit.]';

/** Titles from the project root down to the node, following parent links. */
export function nodeTitlePath(project: Project, node: FlowNode): string[] {
  const titles: string[] = [];
  const seen = new Set<string>();
  let current: FlowNode | undefined = node;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    titles.unshift(current.title);
    const parentId: string | null = current.parentId;
    current = parentId ? project.nodes.find((candidate) => candidate.id === parentId) : undefined;
  }
  return titles;
}

export function buildNodeContext(
  project: Project,
  nodeId: string,
  maxChars: number = MAX_CONTEXT_CHARS,
): string {
  const node = project.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new Error('The selected node no longer exists.');

  const lines: string[] = [
    `Project: ${project.name}`,
    `Location: ${nodeTitlePath(project, node).join(' > ')}`,
    `Type: ${NODE_TYPE_LABELS[node.type]}`,
    `Title: ${node.title}`,
  ];

  const description = node.description.trim();
  if (description) lines.push(`Description: ${description}`);

  for (const field of DETAIL_FIELDS) {
    const value = node.details[field.key].trim();
    if (value) lines.push(`${field.label}: ${value}`);
  }

  const children = project.nodes.filter((candidate) => candidate.parentId === node.id);
  if (children.length > 0) {
    lines.push(`Child nodes: ${children.map((child) => child.title).join(', ')}`);
  }

  for (const connection of project.connections) {
    const outgoing = connection.source === node.id;
    const incoming = connection.target === node.id;
    if (!outgoing && !incoming) continue;
    const otherId = outgoing ? connection.target : connection.source;
    const other = project.nodes.find((candidate) => candidate.id === otherId);
    if (!other) continue;
    const relation =
      connection.label.trim() ||
      (connection.type ? CONNECTION_TYPE_LABELS[connection.type] : 'Related to');
    lines.push(
      outgoing
        ? `Connection: ${relation} → ${other.title}`
        : `Connection: ${other.title} → ${relation}`,
    );
  }

  const markdown = node.markdown.trim();
  if (markdown) lines.push('', 'Documentation (Markdown):', markdown);

  const text = lines.join('\n');
  if (text.length <= maxChars) return text;
  return text.slice(0, Math.max(0, maxChars - CONTEXT_TRUNCATED_MARKER.length)) + CONTEXT_TRUNCATED_MARKER;
}
