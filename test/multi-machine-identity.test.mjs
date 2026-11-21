import test from 'node:test';
import assert from 'node:assert/strict';
import { computeProjectIdentity } from '../agent/identity.mjs';
import { aggregateMachineProjects, detectDivergence } from '../agent/multi-machine.mjs';

test('computeProjectIdentity produces consistent keys for git remotes and machine-scoped keys for local repos', () => {
  // 1. GitHub HTTPS and SSH
  const idHttps = computeProjectIdentity({
    remote: 'https://github.com/manojmallick/Cockpit.git',
    path: '/Users/manojmallick/Cockpit',
    machineId: 'pro-mac'
  });
  const idSsh = computeProjectIdentity({
    remote: 'git@github.com:manojmallick/Cockpit.git',
    path: '/Users/manoj/Work/Cockpit',
    machineId: 'air-mac'
  });
  assert.equal(idHttps, 'remote:github.com/manojmallick/cockpit');
  assert.equal(idSsh, 'remote:github.com/manojmallick/cockpit');
  assert.equal(idHttps, idSsh, 'Cross-machine identity must match across different clone paths and remote protocols');

  // 2. Azure DevOps
  const idAdo = computeProjectIdentity({
    remote: 'https://dev.azure.com/myorg/myproj/_git/myrepo',
    path: '/src/myrepo',
    machineId: 'pro-mac'
  });
  assert.equal(idAdo, 'remote:dev.azure.com/myorg/myproj/myrepo');

  // 3. Local-only repo
  const idLocalPro = computeProjectIdentity({
    remote: null,
    path: '/Users/manojmallick/scratch-ideas',
    machineId: 'pro-mac'
  });
  const idLocalAir = computeProjectIdentity({
    remote: null,
    path: '/Users/manojmallick/scratch-ideas',
    machineId: 'air-mac'
  });
  assert.ok(idLocalPro.startsWith('local:pro-mac:'));
  assert.ok(idLocalAir.startsWith('local:air-mac:'));
  assert.notEqual(idLocalPro, idLocalAir, 'Local-only repos must be machine-scoped');
});

test('aggregateMachineProjects identifies which Mac has latest work and aggregates copies', () => {
  const machinePro = {
    machineId: 'mac-pro',
    machineName: 'Manoj-Pro',
    hostname: 'manoj-pro.local'
  };
  const machineAir = {
    machineId: 'mac-air',
    machineName: 'Manoj-Air',
    hostname: 'manoj-air.local'
  };
  const machineMini = {
    machineId: 'mac-mini',
    machineName: 'Mac mini',
    hostname: 'mac-mini.local'
  };

  const proProjects = [
    {
      id: 'cockpit',
      name: 'Cockpit',
      path: '/Users/manojmallick/Cockpit',
      remote: 'https://github.com/manojmallick/Cockpit.git',
      branch: 'main',
      lastCommit: {
        hash: 'f7f920f',
        message: 'feat(agent): implement pairing protocol',
        author: 'Manoj Mallick',
        date: '2026-11-21T14:30:00Z'
      },
      ahead: 1,
      behind: 0,
      dirtyCount: 0
    },
    {
      id: 'local-notes',
      name: 'Notes',
      path: '/Users/manojmallick/Notes',
      remote: null,
      branch: 'main',
      lastCommit: {
        hash: 'aaaa111',
        message: 'pro notes update',
        date: '2026-11-21T12:00:00Z'
      },
      ahead: 0,
      behind: 0,
      dirtyCount: 1
    }
  ];

  const airProjects = [
    {
      id: 'cockpit-air',
      name: 'Cockpit',
      path: '/Users/manoj/Cockpit',
      remote: 'git@github.com:manojmallick/Cockpit.git',
      branch: 'main',
      lastCommit: {
        hash: 'ef460ff',
        message: 'feat(phase0): complete exit check',
        author: 'Manoj Mallick',
        date: '2026-11-21T13:00:00Z'
      },
      ahead: 0,
      behind: 1,
      dirtyCount: 2
    }
  ];

  const miniProjects = [
    {
      id: 'cockpit-mini',
      name: 'Cockpit',
      path: '/opt/cockpit',
      remote: 'https://github.com/manojmallick/Cockpit.git',
      branch: 'main',
      lastCommit: {
        hash: 'ef460ff',
        message: 'feat(phase0): complete exit check',
        author: 'Manoj Mallick',
        date: '2026-11-21T13:00:00Z'
      },
      ahead: 0,
      behind: 1,
      dirtyCount: 0
    }
  ];

  const fleet = [
    { machine: machinePro, projects: proProjects },
    { machine: machineAir, projects: airProjects },
    { machine: machineMini, projects: miniProjects }
  ];

  const aggregated = aggregateMachineProjects(fleet);
  assert.equal(aggregated.length, 2);

  const cockpit = aggregated.find((p) => p.identityKey === 'remote:github.com/manojmallick/cockpit');
  assert.ok(cockpit);
  assert.equal(cockpit.copiesCount, 3);
  assert.equal(cockpit.latestMachine.name, 'Manoj-Pro', 'Manoj-Pro has the newest commit timestamp (14:30 > 13:00)');
  assert.equal(cockpit.latestCommit.hash, 'f7f920f');

  // Verify copy breakdown
  const proCopy = cockpit.copies.find((c) => c.machineId === 'mac-pro');
  const airCopy = cockpit.copies.find((c) => c.machineId === 'mac-air');
  assert.equal(proCopy.ahead, 1);
  assert.equal(airCopy.dirtyCount, 2);
});

test('detectDivergence identifies branch head mismatches, stale copies, and concurrent dirty edits', () => {
  // Case 1: Same branch name, different commit hashes
  const copiesDivergent = [
    {
      machineId: 'pro',
      machineName: 'Manoj-Pro',
      branch: 'feat/audio',
      lastCommit: { hash: '1111111', date: '2026-11-21T14:00:00Z' },
      ahead: 1,
      behind: 0,
      dirtyCount: 0
    },
    {
      machineId: 'air',
      machineName: 'Manoj-Air',
      branch: 'feat/audio',
      lastCommit: { hash: '2222222', date: '2026-11-21T14:15:00Z' },
      ahead: 1,
      behind: 0,
      dirtyCount: 1
    }
  ];

  const flags = detectDivergence(copiesDivergent);
  const branchDiv = flags.find((f) => f.code === 'branch-divergence');
  assert.ok(branchDiv, 'Must flag branch divergence when same branch has different hashes across machines');
  assert.equal(branchDiv.level, 'high');

  // Case 2: Clean copies on same branch and same commit hash
  const copiesClean = [
    {
      machineId: 'pro',
      machineName: 'Manoj-Pro',
      branch: 'main',
      lastCommit: { hash: '3333333', date: '2026-11-21T14:00:00Z' },
      ahead: 0,
      behind: 0,
      dirtyCount: 0
    },
    {
      machineId: 'mini',
      machineName: 'Mac mini',
      branch: 'main',
      lastCommit: { hash: '3333333', date: '2026-11-21T14:00:00Z' },
      ahead: 0,
      behind: 0,
      dirtyCount: 0
    }
  ];

  const cleanFlags = detectDivergence(copiesClean);
  assert.equal(cleanFlags.length, 0, 'No divergence flags when heads match and copies are clean');
});
