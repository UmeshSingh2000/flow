'use strict';

const { isDeepStrictEqual: equal } = require('node:util');

function label(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 72 ? text.slice(0, 71) + '…' : text;
}

function describeChanges(before, after) {
  const nodes = after.nodes || [];
  if (!before) return [`Capture “${label(after.name)}” with ${nodes.length} nodes`];
  const changes = [], moves = [];
  if (before.name !== after.name) changes.push(`Rename project “${label(before.name)}” to “${label(after.name)}”`);
  if (before.description !== after.description) changes.push('Edit project description');
  const old = new Map((before.nodes || []).map(n => [n.id, n]));
  const names = new Map([...old.values(), ...nodes].map(n => [n.id, label(n.title)]));
  for (const n of nodes) {
    const prev = old.get(n.id);
    const name = '“' + label(n.title) + '”';
    if (!prev) { changes.push('Add node ' + name); continue; }
    old.delete(n.id);
    if (prev.title !== n.title) changes.push(`Rename “${label(prev.title)}” to ${name}`);
    if (prev.markdown !== n.markdown) {
      const lines = (n.markdown || '').split('\n');
      const prior = (prev.markdown || '').split('\n');
      const index = lines.findIndex((line, i) => line !== prior[i]);
      const excerpt = label(lines[index]);
      changes.push(`Edit ${name} Markdown${excerpt ? ' — ' + excerpt : ''}`);
    }
    for (const field of ['description', 'type', 'images', 'provenance', 'sourceBaseline', 'externalKey']) {
      if (!equal(prev[field], n[field])) changes.push(`Update ${name} ${({ provenance: 'source links', sourceBaseline: 'review baseline', externalKey: 'external key' })[field] || field}`);
    }
    for (const key of Object.keys(n.details || {})) {
      if (prev.details?.[key] !== n.details[key]) changes.push(`Edit ${name} ${key}`);
    }
    if (prev.parentId !== n.parentId) changes.push(`Move ${name} under ${names.get(n.parentId) || 'project root'}`);
    if (!equal(prev.position, n.position)) moves.push(name);
  }
  for (const n of old.values()) changes.push('Remove node “' + label(n.title) + '”');
  const oldLinks = new Map((before.connections || []).map(c => [c.id, c]));
  const link = c => `${names.get(c.source) || c.source} → ${names.get(c.target) || c.target} (${label(c.label || c.type || 'connection')})`;
  for (const c of after.connections || []) {
    const prev = oldLinks.get(c.id);
    if (!prev) changes.push('Connect ' + link(c));
    else if (link(prev) !== link(c) || prev.type !== c.type || prev.label !== c.label) changes.push('Update connection ' + link(c));
    oldLinks.delete(c.id);
  }
  for (const c of oldLinks.values()) changes.push('Disconnect ' + link(c));
  if (moves.length) changes.push(moves.length === 1 ? 'Reposition ' + moves[0] : `Rearrange ${moves.length} nodes`);
  return changes;
}

module.exports = { describeChanges };
