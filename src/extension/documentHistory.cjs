'use strict';

const { describeChanges } = require('./historySummary.cjs');
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');

// Hash project IDs because imported IDs may contain arbitrary path characters.
function historyDirectory(dataDir, projectId) {
  const key = createHash('sha256').update(projectId).digest('hex');
  return path.join(dataDir, 'document-history', key);
}

function runGit(args, input = '', allowed = [0]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: require('node:os').devNull,
    GIT_AUTHOR_NAME: 'Flow', GIT_AUTHOR_EMAIL: 'flow@localhost',
    GIT_COMMITTER_NAME: 'Flow', GIT_COMMITTER_EMAIL: 'flow@localhost',
  });
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { env, windowsHide: true });
    child.stdout.setEncoding('utf8');
    let output = '', error = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { error += data; });
    child.on('error', reject);
    child.stdin.on('error', err => { if (err.code !== 'EPIPE') reject(err); });
    child.on('close', code => allowed.includes(code) ? resolve(output.trim()) :
      reject(new Error(error.trim() || 'Git could not save documentation history.')));
    child.stdin.end(input);
  });
}

const legacySubjects = new Map();

function createDocumentHistory(dataDir) {
  const pending = new Map();
  async function record(id, backup, seed) {
    const directory = historyDirectory(dataDir, id);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const repo = path.join(directory, '.git');
    const git = (args, input, allowed) => runGit(['--git-dir', repo, ...args], input, allowed);
    try {
      await fs.access(path.join(repo, 'HEAD'));
    } catch {
      await runGit(['init', '--bare', '--template=', '--initial-branch=main', repo]);
    }
    const ref = 'refs/heads/main';
    const head = () => git(['rev-parse', '--verify', '--quiet', ref], '', [0, 1]);
    let parent = await head();
    if (seed && parent) return;
    const blob = backup && await git(['hash-object', '-w', '--stdin'], JSON.stringify(backup, null, 2) + '\n');
    const tree = await git(['mktree'], blob ? `100644 blob ${blob}\tproject.json\n` : '');
    for (let attempt = 0; attempt < 5; attempt++) {
      if (seed && parent) return;
      if (parent && await git(['rev-parse', parent + '^{tree}']) === tree) return;
      let message = 'Delete project';
      if (backup) {
        const parentFile = parent && await git(['ls-tree', parent, 'project.json']);
        const previous = parentFile ? JSON.parse(await git(['show', parent + ':project.json'])).projects[0] : null;
        const changes = describeChanges(previous, backup.projects[0]);
        message = changes[0] || 'Checkpoint project metadata';
        if (changes.length > 1) message += ` (+${changes.length - 1} more)\n\n` + changes.slice(1).join('\n');
      }
      const commit = await git(['commit-tree', tree, ...(parent ? ['-p', parent] : [])], message + '\n');
      try {
        await git(['update-ref', ref, commit, parent || '']);
        return;
      } catch (error) {
        const latest = await head();
        if (latest === parent) throw error;
        parent = latest;
      }
    }
    throw new Error('Concurrent Git updates prevented this checkpoint.');
  }
  const enqueue = (id, backup, seed = false) => {
    const previous = pending.get(id) || Promise.resolve();
    const task = previous.catch(() => {}).then(() => record(id, backup, seed));
    pending.set(id, task);
    return task.finally(() => { if (pending.get(id) === task) pending.delete(id); });
  };
  enqueue.flush = () => Promise.all(pending.values());
  return enqueue;
}

async function readHistory(dataDir, id, revision) {
  const repo = path.join(historyDirectory(dataDir, id), '.git');
  const git = args => runGit(['--git-dir', repo, ...args]);
  if (revision !== undefined) {
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(revision)) throw new Error('Invalid revision.');
    await git(['merge-base', '--is-ancestor', revision, 'main']);
    return JSON.parse(await git(['show', revision + ':project.json']));
  }
  try {
    await fs.access(path.join(repo, 'refs', 'heads', 'main'));
  } catch {
    // Also allow packed refs after Git maintenance.
    try { await fs.access(path.join(repo, 'packed-refs')); } catch { return []; }
  }
  const log = await git(['log', '--format=%H%x09%cI%x09%s', 'main']);
  const rows = log.split('\n').map(line => {
    const [hash, date, ...subject] = line.split('\t');
    return { hash, date, subject: subject.join(' ') };
  });
  // Older releases used "Save <project>" for every commit. Derive display
  // titles oldest first so adjacent legacy commits share a snapshot read.
  let previous;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (!row.subject.startsWith('Save ') || legacySubjects.has(row.hash)) {
      row.subject = legacySubjects.get(row.hash) || row.subject;
      previous = undefined;
      continue;
    }
    const parent = rows[i + 1];
    if (!previous && parent && parent.subject !== 'Delete project') {
      previous = JSON.parse(await git(['show', parent.hash + ':project.json'])).projects[0];
    }
    const current = JSON.parse(await git(['show', row.hash + ':project.json'])).projects[0];
    const changes = describeChanges(previous, current);
    row.subject = (changes[0] || 'Checkpoint project metadata') +
      (changes.length > 1 ? ` (+${changes.length - 1} more)` : '');
    legacySubjects.set(row.hash, row.subject);
    previous = current;
  }
  return rows;
}

module.exports = { createDocumentHistory, historyDirectory, readHistory };
