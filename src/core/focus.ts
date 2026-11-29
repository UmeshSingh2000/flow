import type { Project } from './types';

/** Follow children and outgoing graph links; visit each node once, even in cycles. */
export function focusedDescendants(project: Project, origin: string) {
  const outgoing = new Map(project.nodes.map(node => [node.id, [] as string[]]));
  for (const node of project.nodes) {
    if (node.parentId) outgoing.get(node.parentId)?.push(node.id);
  }
  for (const link of project.connections) outgoing.get(link.source)?.push(link.target);

  const visible = new Set([origin]);
  for (const id of visible) {
    for (const next of outgoing.get(id) ?? []) visible.add(next);
  }
  return visible;
}
