import type { FlowNode } from './types';

export interface SourceScan {
  projectId: string | null;
  hashes: Map<string, string>;
  checking: boolean;
  error: string;
}

export function fileStatus(node: FlowNode, path: string, scan: SourceScan) {
  const hash = scan.hashes.get(path);
  if (!hash) return 'Unchecked';
  if (hash === 'missing') return 'Missing';
  if (hash === 'unavailable') return 'Unavailable';
  const baseline = node.sourceBaseline;
  if (!baseline || !Object.hasOwn(baseline, path)) return 'No baseline';
  return hash === baseline[path] ? 'Unchanged' : 'Changed';
}

export function reviewStatus(node: FlowNode, scan: SourceScan) {
  const files = node.provenance?.sourceFiles;
  if (!files?.length || node.projectId !== scan.projectId) return '';
  if (scan.checking) return 'Checking…';
  if (scan.error) return 'Check failed';
  const statuses = files.map(file => fileStatus(node, file, scan));
  if (statuses.includes('Missing')) return 'Missing source';
  if (statuses.includes('Unavailable')) return 'Source unavailable';
  if (statuses.includes('Unchecked')) return 'Unchecked';
  if (!node.sourceBaseline) return 'No baseline';
  if (statuses.every(status => status === 'Unchanged') &&
      new Set(files).size === Object.keys(node.sourceBaseline).length) return 'Up to date';
  return 'Needs review';
}
