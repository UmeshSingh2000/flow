'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { normalizeRelativePath } = require('./quickAccess.cjs');
const { isInsideWorkspace } = require('./protocol.cjs');

async function hashFile(root, file) {
  const relative = normalizeRelativePath(file);
  if (!relative) return 'unavailable';
  try {
    const target = await fs.realpath(path.join(root, relative));
    if (!isInsideWorkspace(root, target)) return 'unavailable';
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) return 'unavailable';
    const content = await fs.readFile(target);
    return createHash('sha256').update(content).digest('hex');
  } catch (error) {
    return error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 'missing' : 'unavailable';
  }
}

async function sourceHashes(workspace, files) {
  if (!Array.isArray(files) || files.length > 100 ||
      files.some(file => typeof file !== 'string' || file.length > 500)) {
    throw new Error('Invalid source file list.');
  }
  const root = await fs.realpath(workspace);
  const entries = [];
  for (const file of new Set(files)) entries.push([file, await hashFile(root, file)]);
  return entries;
}

module.exports = { sourceHashes };
