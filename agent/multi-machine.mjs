// agent/multi-machine.mjs: Multi-machine project aggregation and divergence detection.

import { computeProjectIdentity } from './identity.mjs';

/**
 * Detects divergence between copies of the same project across different machines.
 * Flags:
 * - branch-divergence: Same branch with different HEAD commit hashes
 * - copy-behind: Machine copy is behind upstream
 * - dirty-concurrent: Multiple machines have uncommitted edits
 */
export function detectDivergence(copies = []) {
  const flags = [];
  if (!Array.isArray(copies) || copies.length <= 1) return flags;

  // 1. Group copies by branch name
  const branchMap = new Map();
  for (const c of copies) {
    const b = c.branch;
    if (!b || b === 'HEAD' || b === 'detached HEAD') continue;
    if (!branchMap.has(b)) branchMap.set(b, []);
    branchMap.get(b).push(c);
  }

  for (const [branch, branchCopies] of branchMap) {
    if (branchCopies.length > 1) {
      const hashes = new Set(
        branchCopies
          .map((c) => c.lastCommit?.hash || c.lastCommit?.full)
          .filter(Boolean)
      );
      if (hashes.size > 1) {
        const details = branchCopies
          .map((c) => `${c.machineName} (${(c.lastCommit?.hash || 'unknown').slice(0, 7)})`)
          .join(', ');
        flags.push({
          level: 'high',
          code: 'branch-divergence',
          label: `Branch "${branch}" divergent across machines`,
          evidence: `Different heads: ${details}`
        });
      }
    }
  }

  // 2. Check for copies behind upstream
  for (const c of copies) {
    if (c.behind && c.behind > 0) {
      flags.push({
        level: 'warn',
        code: 'copy-behind',
        label: `${c.machineName} behind upstream`,
        evidence: `${c.machineName} is ${c.behind} commit(s) behind on branch ${c.branch || 'HEAD'}`
      });
    }
  }

  // 3. Check for concurrent uncommitted edits
  const dirtyCopies = copies.filter((c) => (c.dirtyCount || 0) > 0);
  if (dirtyCopies.length > 1) {
    const dirtyMachines = dirtyCopies.map((c) => `${c.machineName} (${c.dirtyCount} dirty)`).join(', ');
    flags.push({
      level: 'warn',
      code: 'dirty-concurrent',
      label: 'Concurrent uncommitted edits across machines',
      evidence: `Multiple machines have unsaved work: ${dirtyMachines}`
    });
  }

  return flags;
}

/**
 * Aggregates project snapshots from multiple machines into unified project identities.
 * Identifies which machine has the latest work and detects cross-machine divergences.
 *
 * @param {Array<{ machine: object, projects: Array<object> }>} fleet
 */
export function aggregateMachineProjects(fleet = []) {
  const groups = new Map();

  for (const entry of fleet) {
    const machine = entry.machine || {};
    const machineId = machine.machineId || machine.hostname || 'unknown';
    const machineName = machine.machineName || machine.hostname || machineId;
    const projects = entry.projects || [];

    for (const p of projects) {
      const remote = p.remote || p.git?.remote || null;
      const identityKey = p.identityKey || computeProjectIdentity({
        remote,
        path: p.path,
        machineId
      });

      if (!groups.has(identityKey)) {
        groups.set(identityKey, {
          identityKey,
          name: p.name || 'Untitled',
          remote,
          copies: []
        });
      }

      const group = groups.get(identityKey);
      group.copies.push({
        machineId,
        machineName,
        projectId: p.id,
        path: p.path,
        branch: p.branch || p.git?.branch || null,
        ahead: p.ahead ?? p.git?.ahead ?? 0,
        behind: p.behind ?? p.git?.behind ?? 0,
        dirtyCount: p.dirtyCount ?? p.git?.dirty?.total ?? 0,
        lastCommit: p.lastCommit || p.git?.lastCommit || null,
        health: p.health || 'ok',
        flags: p.flags || []
      });
    }
  }

  const result = [];

  for (const [, group] of groups) {
    // Sort copies by latest commit date descending
    group.copies.sort((a, b) => {
      const dateA = a.lastCommit?.date || '';
      const dateB = b.lastCommit?.date || '';
      return dateB.localeCompare(dateA);
    });

    const newestCopy = group.copies[0] || null;
    const latestMachine = newestCopy
      ? { id: newestCopy.machineId, name: newestCopy.machineName }
      : null;
    const latestCommit = newestCopy?.lastCommit || null;

    const divergenceFlags = detectDivergence(group.copies);

    // Determine aggregate health
    let health = 'ok';
    const hasAttention = divergenceFlags.some((f) => f.level === 'high') ||
      group.copies.some((c) => c.health === 'attention');
    const hasWatch = divergenceFlags.some((f) => f.level === 'warn') ||
      group.copies.some((c) => c.health === 'watch');

    if (hasAttention) health = 'attention';
    else if (hasWatch) health = 'watch';

    result.push({
      identityKey: group.identityKey,
      name: group.name,
      remote: group.remote,
      copiesCount: group.copies.length,
      latestMachine,
      latestCommit,
      health,
      divergenceFlags,
      copies: group.copies
    });
  }

  // Sort projects: attention first, then watch, then ok, then by latest commit date
  const healthWeight = { attention: 0, watch: 1, ok: 2 };
  result.sort((a, b) => {
    const diff = (healthWeight[a.health] ?? 3) - (healthWeight[b.health] ?? 3);
    if (diff !== 0) return diff;
    const dateA = a.latestCommit?.date || '';
    const dateB = b.latestCommit?.date || '';
    return dateB.localeCompare(dateA);
  });

  return result;
}
