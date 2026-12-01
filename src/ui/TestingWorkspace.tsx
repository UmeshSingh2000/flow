import { useEffect, useRef, useState } from 'react';
import { createId } from '../core/id';
import { getVsCodeApi, subscribeHostMessages } from './vscodeBridge';
import { IconCopy } from './icons';
import { MarkdownView } from './MarkdownView';

import androidFields from '../extension/androidCaseFields.json';

type AndroidSetup = { android?: Record<string, string> };
const setupFields = Object.entries(androidFields);

function CopyRunPrompt({ node }: { node: Case }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await request('copy-run-prompt', { key: node.key, revision: node.revision });
      setMessage('Copied. Paste into Claude to run this case.');
    } catch (error) {
      setMessage(String(error));
    }
  }
  return <>
    <button type="button" title="Copy Claude run prompt" aria-label="Copy Claude run prompt" onClick={() => void copy()}>
      <IconCopy size={15} />
    </button>
    {message && <span role="status">{message}</span>}
  </>;
}

function AndroidDetails({ android }: AndroidSetup) {
  const populated = setupFields.filter(([name]) => android?.[name]);
  if (!populated.length) return null;
  return <details className="android-case-setup"><summary>Android test setup</summary>
    <dl>{populated.map(([name, [label]]) => <div key={name}>
      <dt>{label}</dt><dd>{android?.[name]}</dd>
    </div>)}</dl>
  </details>;
}

type Summary = { key: string; title: string; revision: number; status: string };
type Run = AndroidSetup & { runId: string; at: string; device: string; revision: number; status: string; expected: string; actual: string; steps: string };
type Case = Omit<Summary, 'status'> & AndroidSetup & { steps: string; expected: string; runs: Run[] };

function request<T>(command: string, data = {}): Promise<T> {
  const id = createId();
  return new Promise((resolve, reject) => {
    const unsubscribe = subscribeHostMessages(reply => {
      if (reply.type !== 'flow:testingReply' || reply.id !== id) return;
      unsubscribe();
      clearTimeout(timer);
      if (reply.error) reject(new Error(String(reply.error)));
      else resolve(reply.result as T);
    });
    const timer = setTimeout(() => { unsubscribe(); reject(new Error('Testing workspace did not respond.')); }, 10000);
    getVsCodeApi()?.postMessage({ type: 'flow:testing', command, data, id });
  });
}

export function TestingWorkspace() {
  const boot = window.__FLOW_THEME_BOOTSTRAP__;
  if (!boot?.supportsTesting) return <main className="boot"><p role="alert">
    Reload the VS Code window to activate Flow Testing. Open the Command Palette and run Developer: Reload Window.
  </p></main>;
  if (!window.__FLOW_WORKSPACE__) return <main className="boot"><p>Open a workspace folder in VS Code to save test cases.</p></main>;
  return <CaseWorkspace />;
}

function CaseWorkspace() {
  const [rows, setRows] = useState<Summary[]>([]);
  const [key, setKey] = useState('');
  const [node, setNode] = useState<Case | null>(null);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<{ key: string; original?: Case } | null>(null);
  const [confirmation, setConfirmation] = useState<Case | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => subscribeHostMessages(message => {
    if (message.type === 'flow:testingChanged') setRefresh(value => value + 1);
  }), []);
  useEffect(() => {
    let active = true;
    request<Summary[]>('test-list').then(list => {
      if (active) { setLoaded(true); setRows(list); setKey(current => list.some(row => row.key === current) ? current : list[0]?.key || ''); }
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    if (key) request<Case>('test-get', { key }).then(value => {
      if (active) setNode(value);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [key, refresh]);

  const form = useRef<HTMLFormElement>(null);
  const currentDraft = useRef<typeof draft>(null);
  function openDraft(original?: Case) {
    const next = { key: original?.key ?? createId('case'), original };
    currentDraft.current = next;
    setDraft(next);
    setConfirmation(null);
    setError('');
  }
  function closeDraft() {
    currentDraft.current = null;
    setDraft(null);
    setConfirmation(null);
    setSaving(false);
    setError('');
  }

  async function saveDraft() {
    if (saving || !draft || !form.current?.reportValidity()) return;
    const fields = new FormData(form.current);
    setSaving(true);
    setError('');
    try {
      const value = await request<Case>('test-upsert', {
        android: Object.fromEntries(setupFields.map(([name]) => [name, fields.get(name)])),
        key: draft.key, revision: draft.original?.revision, title: fields.get('title'), steps: fields.get('steps'), expected: fields.get('expected'),
      });
      setRefresh(n => n + 1);
      if (currentDraft.current !== draft) return;
      setNode(value);
      setKey(value.key);
      setQuery('');
      closeDraft();
    } catch (err) {
      if (currentDraft.current === draft) setError(String(err));
    } finally {
      if (currentDraft.current === draft) setSaving(false);
    }
  }

  async function deleteCase(target: Case) {
    setDeleting(true);
    setError('');
    try {
      await request('test-delete', { key: target.key, revision: target.revision, runCount: target.runs.length });
      setNode(null);
      setRows(current => current.filter(row => row.key !== target.key));
      setKey('');
    } catch (err) {
      setError(String(err));
    } finally {
      setDeleting(false);
      setConfirmation(null);
      setRefresh(n => n + 1);
    }
  }

  const needle = query.trim().toLowerCase();
  const matches = rows.filter(row => [row.title, row.key, row.status].some(text => text.toLowerCase().includes(needle)));
  return <main className="testing-space">
    <nav aria-label="Test cases"><h2>Test cases <small>{rows.length}</small></h2>
      <button disabled={!!draft || deleting} onClick={() => openDraft()}>New test case</button>
      <input className="case-search" type="search" aria-label="Filter test cases" placeholder="Filter by name or status…" value={query} onChange={e => setQuery(e.target.value)} />
      {loaded && needle && !matches.length && <p>No matching cases.</p>}
      {matches.map(row => <button key={row.key} disabled={deleting} aria-current={!draft && row.key === key ? 'page' : undefined}
        onClick={() => { closeDraft(); setKey(row.key); }}><span>{row.title}</span><small className="case-status" data-status={row.status}>{row.status}</small></button>)}
      <aside className="testing-prompts" aria-label="Example prompts for Claude">
        <h3>Ask Claude</h3>
        <p><strong>Create a test</strong>“In Flow Testing, create a case called Open Settings. Start on the home screen, tap Settings, and expect the Settings screen to appear.”</p>
        <p><strong>Run the test</strong>“Run the Open Settings case on my connected Android device. Record what appeared after each step and mark the case passed, failed, or blocked in Flow.”</p>
      </aside>
    </nav>
    <section>{error && <p role="alert">{error}</p>}
      {draft ? <form ref={form} onSubmit={e => { e.preventDefault(); void saveDraft(); }}>
        <h1>{draft.original ? 'Edit test case' : 'New test case'}</h1>
        <label>Title<input name="title" defaultValue={draft.original?.title} required maxLength={300} /></label>
        <details className="android-case-setup" open={Boolean(draft.original?.android && Object.keys(draft.original.android).length)}>
          <summary>Android test setup (optional)</summary>
          {setupFields.map(([name, [label, example]]) => <label key={name}>{label}
            <textarea name={name} rows={2} maxLength={4000} placeholder={example} defaultValue={draft.original?.android?.[name]} />
          </label>)}
        </details>
        <label>Steps<textarea name="steps" defaultValue={draft.original?.steps} required maxLength={32000} rows={6} /></label>
        <label>Expected result<textarea name="expected" defaultValue={draft.original?.expected} required maxLength={32000} rows={3} /></label>
        <button type="button" className="case-save" disabled={saving} onClick={() => void saveDraft()}>
          {saving ? 'Saving…' : 'Save case'}
        </button>
        <button type="button" onClick={closeDraft}>Cancel</button>
      </form> : node && node.key === key ? <>
        <header className="case-heading"><small>{node.key} · Revision {node.revision}</small><h1>{node.title}</h1>
          <div className="case-actions">
            {confirmation?.key === key ? <>
              <p>Delete “{confirmation.title}” and its {confirmation.runs.length} recorded runs?</p>
              <button disabled={deleting} onClick={() => void deleteCase(confirmation)}>Confirm delete</button>
              <button disabled={deleting} onClick={() => setConfirmation(null)}>Cancel</button>
            </> : <>
              <CopyRunPrompt key={JSON.stringify([node.key, node.revision])} node={node} />
              <button onClick={() => openDraft(node)}>Edit case</button>
              <button onClick={() => setConfirmation(node)}>Delete case</button>
            </>}
          </div>
        </header>
        <AndroidDetails android={node.android} />
        <h2>Steps</h2><MarkdownView markdown={node.steps} />
        <h2>Expected result</h2><MarkdownView markdown={node.expected} />
        <h2>Test runs</h2>
        {!node.runs.length && <p>Ask Claude to run this case on your connected Android device.</p>}
        {node.runs.slice().reverse().map(run => <article key={run.runId}>
          <strong className="case-status" data-status={run.status}>{run.status}</strong> · {run.device} · {new Date(run.at).toLocaleString()} · Revision {run.revision}
          <AndroidDetails android={run.android} />
          <details><summary>Test steps</summary><MarkdownView markdown={run.steps} /></details>
          <div className="case-comparison">
            <div><h3>Expected</h3><MarkdownView markdown={run.expected} /></div>
            <div><h3>Actual</h3><MarkdownView markdown={run.actual} /></div>
          </div>
        </article>)}
      </> : !loaded && !error ? <p role="status">Loading test cases…</p> : loaded && !rows.length && <><h1>Testing workspace</h1><p>Create a test case here or ask Claude to create one through Flow MCP.</p></>}
    </section>
  </main>;
}
