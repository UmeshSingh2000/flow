import { create } from 'zustand';
import type { SourceScan } from '../core/freshness';
import { useFlowStore } from '../state/store';
import { getVsCodeApi, readSourceHashes, subscribeHostMessages } from './vscodeBridge';

export const useSourceScan = create<SourceScan>(() => ({
  projectId: null, hashes: new Map(), checking: false, error: '',
}));

let generation = 0;
let signature = '';

export async function scanSources(force = true) {
  const state = useFlowStore.getState();
  const project = state.activeProjectId === state.workspaceProjectId
    ? state.projects.find(p => p.id === state.workspaceProjectId) : undefined;
  const files = [...new Set(project?.nodes.flatMap(n => n.provenance?.sourceFiles ?? []))].sort();
  const next = JSON.stringify([project?.id, files]);
  if (!force && next === signature) return;
  signature = next;
  const request = ++generation;
  useSourceScan.setState({
    projectId: project?.id ?? null, hashes: new Map(), checking: !!files.length, error: '',
  });
  if (!project || !files.length) return;
  try {
    const hashes = await readSourceHashes(project.id, files);
    if (generation === request) useSourceScan.setState({ hashes, checking: false });
  } catch (error) {
    if (generation === request) useSourceScan.setState({ checking: false, error: String(error) });
  }
}

export function initFreshness() {
  if (!getVsCodeApi()) return;
  void scanSources(false);
  useFlowStore.subscribe((current, previous) => {
    if (current.projects !== previous.projects || current.activeProjectId !== previous.activeProjectId ||
        current.workspaceProjectId !== previous.workspaceProjectId) void scanSources(false);
  });
  // Coalesce Save All events and only re-read the affected paths.
  const saved = new Set<string>();
  let refreshing = false;
  let timer: ReturnType<typeof setTimeout>;
  subscribeHostMessages(message => {
    if (message.type !== 'flow:sourceSaved' || typeof message.path !== 'string') return;
    saved.add(message.path.replace(/\\/g, '/').toLowerCase());
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const scan = useSourceScan.getState();
      const affected = [...scan.hashes.keys()].filter(file =>
        saved.has(file.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()));
      saved.clear();
      if (!scan.projectId) return;
      if (refreshing || scan.checking || scan.error) { void scanSources(); return; }
      if (!affected.length) return;
      refreshing = true;
      const request = generation;
      try {
        const changed = await readSourceHashes(scan.projectId, affected);
        if (generation === request) {
          useSourceScan.setState(current => ({ hashes: new Map([...current.hashes, ...changed]) }));
        }
      } catch {
        if (generation === request) void scanSources();
      } finally {
        refreshing = false;
      }
    }, 250);
  });
}
