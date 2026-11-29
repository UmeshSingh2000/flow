import { useState } from 'react';
import type { FlowNode } from '../core/types';
import { useFlowStore } from '../state/store';
import { fileStatus, reviewStatus } from '../core/freshness';
import { scanSources, useSourceScan } from './freshness';
import { openSourceFile, readSourceHashes } from './vscodeBridge';

export function ReviewBadge({ node }: { node: FlowNode }) {
  const status = useSourceScan(scan => reviewStatus(node, scan));
  if (!['Needs review', 'Missing source', 'Source unavailable', 'Check failed'].includes(status)) return null;
  return <small className="review-badge">{status}</small>;
}

export function SourceReview({ node }: { node: FlowNode }) {
  const scan = useSourceScan();
  const [repair, setRepair] = useState('');
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const status = reviewStatus(node, scan);
  const files = node.provenance!.sourceFiles;
  const canReview = files.every(file => /^[0-9a-f]{64}$/.test(scan.hashes.get(file) ?? ''));

  async function save(replace: boolean) {
    setBusy(true);
    try {
      const paths = replace ? [path.trim()] : files;
      const hashes = await readSourceHashes(node.projectId, paths);
      const state = useFlowStore.getState();
      const latest = state.projects.find(p => p.id === node.projectId)?.nodes.find(n => n.id === node.id);
      if (state.activeProjectId !== node.projectId || state.workspaceProjectId !== node.projectId ||
          latest !== node) {
        state.notify('The node changed. Check its sources again.', 'error');
        return;
      }
      if (!paths.every(file => /^[0-9a-f]{64}$/.test(hashes.get(file) ?? ''))) {
        state.notify('Choose a readable file inside the linked workspace.', 'error');
        void scanSources();
        return;
      }
      if (replace) {
        const sourceFiles = [...new Set(files.map(file => file === repair ? paths[0] : file))];
        state.updateNode(node.id, { provenance: { ...node.provenance!, sourceFiles } });
        setRepair('');
      } else if (files.some(file => hashes.get(file) !== scan.hashes.get(file))) {
        state.notify('A source changed during review. Check it again.', 'error');
        void scanSources();
      } else {
        state.updateNode(node.id, { sourceBaseline: Object.fromEntries(hashes) });
      }
    } catch (error) {
      useFlowStore.getState().notify(String(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <p className="hint" role="status">{status}{scan.error && ` · ${scan.error}`}</p>
    <ul className="source-list">
      {[...new Set(files)].map(file => {
        const status = fileStatus(node, file, scan);
        return <li key={file}>
          <button className="source-link" type="button" onClick={() => openSourceFile(file)}>{file}</button>
          <small> {status}</small>
          {(status === 'Missing' || status === 'Unavailable') &&
            <button className="btn" type="button" onClick={() => { setRepair(file); setPath(file); }}>Repair link</button>}
        </li>;
      })}
    </ul>
    {repair && <form onSubmit={e => { e.preventDefault(); void save(true); }}>
      <label>New workspace path for {repair}
        <input value={path} onChange={e => setPath(e.target.value)} />
      </label>
      <button className="btn" disabled={busy || !path.trim()}>Update link</button>
      <button className="btn" type="button" onClick={() => setRepair('')}>Cancel</button>
    </form>}
    <div className="review-actions">
      <button className="btn" type="button" disabled={busy || scan.checking} onClick={() => void scanSources()}>Check sources</button>
      <button className="btn" type="button" disabled={busy || !canReview || status === 'Up to date'}
        onClick={() => void save(false)}>Mark reviewed</button>
    </div>
  </>;
}
