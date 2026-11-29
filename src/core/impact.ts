import type { Project } from './types';

export function changeImpact(project: Project, origin: string, depth: number) {
  const nodes = new Set([origin]);
  const edges = new Set<string>();
  let frontier = new Set([origin]);
  for (let step = 0; step < depth && frontier.size; step++) {
    const next = new Set<string>();
    for (const link of project.connections) {
      if (!frontier.has(link.source) && !frontier.has(link.target)) continue;
      edges.add(link.id);
      for (const id of [link.source, link.target]) {
        if (!nodes.has(id)) next.add(id);
        nodes.add(id);
      }
    }
    frontier = next;
  }
  return { nodes, edges };
}
