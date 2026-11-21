// mobile/src/services/aggregator.ts: Client-side multi-machine project aggregation and divergence analysis.

import type {
  ProjectSummary,
  PairedMachine,
  AggregatedProject,
  MachineCopy,
  DivergenceFlag,
  HealthStatus
} from '../types';

export function detectDivergence(copies: MachineCopy[]): DivergenceFlag[] {
  const flags: DivergenceFlag[] = [];
  if (!Array.isArray(copies) || copies.length <= 1) return flags;

  // 1. Group copies by branch name
  const branchMap = new Map<string, MachineCopy[]>();
  for (const c of copies) {
    const b = c.branch;
    if (!b || b === 'HEAD' || b === 'detached HEAD') continue;
    if (!branchMap.has(b)) branchMap.set(b, []);
    branchMap.get(b)!.push(c);
  }

  for (const [branch, branchCopies] of branchMap) {
    if (branchCopies.length > 1) {
      const hashes = new Set(
        branchCopies.map((c) => c.lastCommit?.hash).filter(Boolean)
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

  // 2. Copies behind upstream
  for (const c of copies) {
    if (c.behind > 0) {
      flags.push({
        level: 'warn',
        code: 'copy-behind',
        label: `${c.machineName} behind upstream`,
        evidence: `${c.machineName} is ${c.behind} commit(s) behind on ${c.branch || 'HEAD'}`
      });
    }
  }

  // 3. Concurrent uncommitted edits
  const dirtyCopies = copies.filter((c) => c.dirtyCount > 0);
  if (dirtyCopies.length > 1) {
    const dirtyMachines = dirtyCopies.map((c) => `${c.machineName} (${c.dirtyCount} dirty)`).join(', ');
    flags.push({
      level: 'warn',
      code: 'dirty-concurrent',
      label: 'Concurrent uncommitted edits',
      evidence: `Multiple machines have unsaved edits: ${dirtyMachines}`
    });
  }

  return flags;
}

export function aggregateFleetProjects(
  fleet: Array<{ machine: PairedMachine; projects: ProjectSummary[] }>
): AggregatedProject[] {
  const groups = new Map<string, {
    identityKey: string;
    name: string;
    remote?: string | null;
    copies: MachineCopy[];
  }>();

  for (const entry of fleet) {
    const machine = entry.machine;
    const machineId = machine.id;
    const machineName = machine.name || machine.host;

    for (const p of entry.projects || []) {
      const identityKey = p.identityKey || (p.remote ? `remote:${p.remote.toLowerCase()}` : `local:${machineId}:${p.id}`);

      if (!groups.has(identityKey)) {
        groups.set(identityKey, {
          identityKey,
          name: p.name,
          remote: p.remote,
          copies: []
        });
      }

      groups.get(identityKey)!.copies.push({
        machineId,
        machineName,
        projectId: p.id,
        path: p.path,
        branch: p.branch || null,
        ahead: 0,
        behind: 0,
        dirtyCount: p.uncommittedCount || 0,
        lastCommit: null,
        health: p.health,
        flags: p.flags
      });
    }
  }

  const result: AggregatedProject[] = [];

  for (const [, group] of groups) {
    const divergenceFlags = detectDivergence(group.copies);

    let health: HealthStatus = 'ok';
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
      latestMachine: group.copies[0] ? { id: group.copies[0].machineId, name: group.copies[0].machineName } : null,
      latestCommit: null,
      health,
      divergenceFlags,
      copies: group.copies
    });
  }

  return result;
}
