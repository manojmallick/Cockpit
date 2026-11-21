import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerOf, normRemote, sanitizeCache } from '../discover.mjs';

test('ownerOf parses GitHub URLs', () => {
  assert.equal(ownerOf('https://github.com/manojmallick/Cockpit.git'), 'manojmallick');
  assert.equal(ownerOf('git@github.com:manojmallick/Cockpit.git'), 'manojmallick');
  assert.equal(ownerOf('https://github.com/AUMBRAM/azure-agents'), 'aumbram');
});

test('ownerOf parses Azure DevOps HTTPS URLs with _git without returning _git', () => {
  assert.equal(
    ownerOf('https://dev.azure.com/myorg/myproject/_git/myrepo'),
    'myorg'
  );
  assert.equal(
    ownerOf('https://user@dev.azure.com/myorg/myproject/_git/myrepo'),
    'myorg'
  );
  assert.equal(
    ownerOf('https://myorg.visualstudio.com/myproject/_git/myrepo'),
    'myorg'
  );
  assert.equal(
    ownerOf('https://user@myorg.visualstudio.com/DefaultCollection/myproject/_git/myrepo'),
    'myorg'
  );
});

test('ownerOf parses Azure DevOps SSH URLs', () => {
  assert.equal(
    ownerOf('git@ssh.dev.azure.com:v3/myorg/myproject/myrepo'),
    'myorg'
  );
  assert.equal(
    ownerOf('ssh://git@ssh.dev.azure.com:v3/myorg/myproject/myrepo'),
    'myorg'
  );
});

test('ownerOf handles edge cases and generic _git paths', () => {
  assert.equal(ownerOf('https://gitlab.com/group/subgroup/project.git'), 'subgroup');
  assert.equal(ownerOf('https://custom-git.example.com/company/_git/repo'), 'company');
  assert.notEqual(ownerOf('https://dev.azure.com/myorg/myproject/_git/myrepo'), '_git');
  assert.equal(ownerOf(null), null);
  assert.equal(ownerOf(''), null);
});

test('normRemote normalizes Azure DevOps URLs consistently', () => {
  const httpsKey = normRemote('https://dev.azure.com/myorg/myproject/_git/myrepo');
  const sshKey = normRemote('git@ssh.dev.azure.com:v3/myorg/myproject/myrepo');
  assert.ok(httpsKey.includes('myorg/myproject/myrepo'));
  assert.ok(sshKey.includes('myorg/myproject/myrepo'));
  // They should point to the same canonical project/repo key
  assert.equal(httpsKey, sshKey);
});

test('sanitizeCache evicts stale or invalid entries and purges _git owner', () => {
  const now = Date.now();
  const ttl = 3600000; // 1 hour
  const rawCache = {
    '/repo/valid': {
      path: '/repo/valid',
      owner: 'myorg',
      inspectedAt: now - 1000,
      remote: 'https://dev.azure.com/myorg/proj/_git/valid'
    },
    '/repo/missing-date': {
      path: '/repo/missing-date',
      owner: 'someone',
      remote: 'https://github.com/someone/repo'
    },
    '/repo/expired': {
      path: '/repo/expired',
      owner: 'myorg',
      inspectedAt: now - ttl - 5000,
      remote: 'https://github.com/myorg/old'
    },
    '/repo/stale-git-owner': {
      path: '/repo/stale-git-owner',
      owner: '_git',
      inspectedAt: now - 500,
      remote: 'https://dev.azure.com/repairedorg/proj/_git/repaired'
    }
  };

  const clean = sanitizeCache(rawCache, ttl, now);
  assert.ok('/repo/valid' in clean);
  assert.ok(!('/repo/missing-date' in clean), 'Missing inspectedAt must be evicted');
  assert.ok(!('/repo/expired' in clean), 'Expired inspectedAt must be evicted');
  assert.ok('/repo/stale-git-owner' in clean, 'Stale _git owner must be repaired');
  assert.equal(clean['/repo/stale-git-owner'].owner, 'repairedorg', 'Owner _git must be repaired');
});
