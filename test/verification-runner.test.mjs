import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  VerificationRunner,
  compareClaimWithRun,
  formatVerificationTrend
} from '../agent/verification.mjs';

test('compareClaimWithRun detects mismatches and agent-no-tests flags', () => {
  // Case 1: Truthful claim (agent claimed tests pass, real run passed)
  const truthRun = {
    success: true,
    exitCode: 0,
    command: 'npm test',
    durationMs: 450
  };
  const truthSession = {
    agent: 'claude',
    filesTouched: ['src/index.js'],
    commandsRun: ['npm test'],
    claimedOutcome: 'All unit tests pass'
  };
  const res1 = compareClaimWithRun(truthRun, truthSession);
  assert.equal(res1.status, 'verified');
  assert.equal(res1.flags.length, 0);

  // Case 2: Mismatch (agent claimed tests pass, real run failed)
  const failRun = {
    success: false,
    exitCode: 1,
    command: 'npm test',
    durationMs: 320
  };
  const lyingSession = {
    agent: 'claude',
    filesTouched: ['src/auth.js'],
    commandsRun: ['npm test'],
    claimedOutcome: 'Tests pass cleanly'
  };
  const res2 = compareClaimWithRun(failRun, lyingSession);
  assert.equal(res2.status, 'mismatch');
  const mismatchFlag = res2.flags.find((f) => f.code === 'agent-test-mismatch');
  assert.ok(mismatchFlag);
  assert.equal(mismatchFlag.level, 'high');

  // Case 3: Agent touched code but ran no tests (agent-no-tests)
  const noTestSession = {
    agent: 'codex',
    filesTouched: ['src/core.js', 'src/db.js'],
    commandsRun: ['git status'],
    claimedOutcome: 'Refactored core modules'
  };
  const res3 = compareClaimWithRun(truthRun, noTestSession);
  const noTestFlag = res3.flags.find((f) => f.code === 'agent-no-tests');
  assert.ok(noTestFlag);
  assert.equal(noTestFlag.level, 'warn');
});

test('VerificationRunner executes safe commands, bars release chains, and appends to history', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-verif-test-'));
  const verifFile = path.join(tmpDir, 'verification.jsonl');
  const auditFile = path.join(tmpDir, 'audit.jsonl');

  const runner = new VerificationRunner({
    verificationFile: verifFile,
    auditFile
  });

  const project = {
    id: 'sigmap',
    name: 'SigMap',
    path: tmpDir,
    safeCommands: [
      { id: 'unit-tests', name: 'Unit Tests', command: 'node -e "console.log(\'✔ 10 tests passed\');"' }
    ]
  };

  try {
    // 1. Run allowlisted command
    const res = await runner.runVerification({
      project,
      commandId: 'unit-tests',
      session: {
        agent: 'claude',
        filesTouched: ['index.js'],
        commandsRun: ['npm test'],
        claimedOutcome: '10 tests passed'
      }
    });

    assert.equal(res.success, true);
    assert.equal(res.exitCode, 0);
    assert.equal(res.status, 'verified');
    assert.ok(res.squeezedOutput.includes('✔ 10 tests passed'));

    // Verify history recorded
    const history = runner.getHistory('sigmap');
    assert.equal(history.length, 1);
    assert.equal(history[0].success, true);
    assert.equal(history[0].projectId, 'sigmap');

    // 2. Barred command: release / packaging chain
    const barredProject = {
      id: 'maccleaner',
      name: 'MacCleaner',
      path: tmpDir,
      safeCommands: [
        { id: 'release-pkg', name: 'Build DMG', command: 'npm run build:dmg' }
      ]
    };

    await assert.rejects(
      async () => {
        await runner.runVerification({
          project: barredProject,
          commandId: 'release-pkg'
        });
      },
      /Command not allowed/
    );

    // 3. Barred command: command not in project safeCommands allowlist
    await assert.rejects(
      async () => {
        await runner.runVerification({
          project,
          commandId: 'arbitrary-command'
        });
      },
      /not on the project safeCommands allowlist/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('formatVerificationTrend identifies last good run and tracks regression', () => {
  const history = [
    {
      timestamp: '2026-11-21T14:30:00Z',
      commitHash: 'bbbb222',
      success: false,
      exitCode: 1,
      command: 'npm test'
    },
    {
      timestamp: '2026-11-21T14:00:00Z',
      commitHash: 'aaaa111',
      success: true,
      exitCode: 0,
      command: 'npm test'
    }
  ];

  const trend = formatVerificationTrend(history);
  assert.equal(trend.totalRuns, 2);
  assert.equal(trend.lastRunSuccess, false);
  assert.ok(trend.lastGoodRun);
  assert.equal(trend.lastGoodRun.commitHash, 'aaaa111');
  assert.ok(trend.regressionNotice);
  assert.ok(trend.regressionNotice.includes('aaaa111'));
});
