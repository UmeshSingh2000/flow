import { useEffect, useRef, useState } from 'react';
import type { Project } from '../core/types';
import { buildBackup, validateBackup } from '../core/validation';
import { flushStorage, useFlowStore } from '../state/store';
import { getVsCodeApi, subscribeHostMessages } from './vscodeBridge';

interface Revision { hash: string; date: string; subject: string }

function request(project: Project, revision?: string, preview = false): Promise<unknown> {
  if (!window.__FLOW_THEME_BOOTSTRAP__?.supportsDocumentHistory) {
    return Promise.reject(new Error('Reload this VS Code window (Developer: Reload Window), then reopen Flow to load the updated history handler.'));
  }
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const stop = subscribeHostMessages(data => {
      if (data.type !== 'flow:historyReply' || data.requestId !== requestId) return;
      stop();
      clearTimeout(timer);
      if (data.error) reject(new Error(String(data.error)));
      else resolve(data.result);
    });
    const timer = setTimeout(() => { stop(); reject(new Error('Flow’s extension host did not respond. Run Developer: Reload Window, then reopen Flow.')); }, 30000);
    getVsCodeApi()?.postMessage({ type: 'flow:historyRead', requestId, id: project.id, revision, preview,
      checkpoint: revision && { ...buildBackup([project]), exportedAt: project.updatedAt } });
  });
}

export function DocumentHistory({ project }: { project: Project }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [logs, setLogs] = useState<Revision[]>([]);
  const [chosen, choose] = useState('');
  const [preview, setPreview] = useState<{ project: Project; changes: string[] } | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function load() {
    setBusy(true);
    choose('');
    try {
      const rows = await request(project) as Revision[];
      setLogs(rows);
      setStatus(rows.length ? '' : 'No commits yet. Refresh after the next save.');
    } catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  }
  async function selectRevision(hash: string) {
    choose(hash);
    setPreview(null);
    setStatus('');
    setBusy(true);
    try {
      const changes = await request(project, hash, true);
      if (!Array.isArray(changes) || !changes.every(c => typeof c === 'string'))
        throw new Error('Reload the VS Code window to enable revision previews.');
      setPreview({ project, changes });
    } catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  }
  async function restore() {
    setBusy(true);
    try {
      const snapshot = validateBackup(await request(project, chosen));
      if (!snapshot.ok || snapshot.projects.length !== 1 || snapshot.projects[0].id !== project.id)
        throw new Error('This revision has no valid snapshot for this project.');
      const state = useFlowStore.getState();
      if (!mounted.current || state.activeProjectId !== project.id ||
          state.projects.find(p => p.id === project.id) !== project)
        throw new Error('The project changed. Review it before restoring.');
      state.restoreRevision(snapshot.projects[0]);
      await flushStorage();
      if (useFlowStore.getState().saveState === 'error') throw new Error('Could not save restored project.');
      state.notify('Restored documentation from ' + chosen.slice(0, 8));
      dialog.current?.close();
    } catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  }
  return <>
    <button className="arrange-btn" onClick={() => { dialog.current?.showModal(); void load(); }}>History</button>
    <dialog ref={dialog} className="doc-history" aria-label="Documentation history"
      onCancel={event => { if (busy) event.preventDefault(); }} onKeyDown={event => event.stopPropagation()}>
      <h2>Documentation history</h2>
      <p>{project.name}</p>
      <ol>{logs.map((row, i) => <li key={row.hash}>
        <button className="btn" disabled={busy || row.subject === 'Delete project'} aria-pressed={chosen === row.hash}
          onClick={() => void selectRevision(row.hash)}>{row.subject} {i === 0 && ' · Latest'}</button>
        <div>{row.hash.slice(0, 8)} · {new Date(row.date).toLocaleString()}</div>
      </li>)}</ol>
      <p role="status">{busy ? 'Loading…' : status}</p>
      {chosen && preview && <section><strong>Changes if restored</strong>
        {preview.project !== project ? <p>The project changed. Select this revision again.</p> :
          preview.changes.length ? <ul>{preview.changes.map((change, i) => <li key={i}>{change}</li>)}</ul>
          : <p>Documentation matches the current project.</p>}</section>}
      {chosen && preview?.changes.length ? <p>Replace the current documentation with revision {chosen.slice(0, 8)}? Your current version stays in history.</p> : null}
      <button className="btn" disabled={busy || !chosen || preview?.project !== project || !preview.changes.length} onClick={() => void restore()}>Restore selected revision</button>
      <button className="btn" disabled={busy} onClick={() => void load()}>Refresh</button>
      <button className="btn" disabled={busy} onClick={() => dialog.current?.close()}>Close</button>
    </dialog>
  </>;
}
