import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AgentSessionManager } from '../agent/sessions.mjs';
import { readAuditLog } from '../agent/audit.mjs';

async function waitForStatus(manager, sessionId, targetStatuses, maxWaitMs = 3000) {
  const start = Date.now();
  const targets = Array.isArray(targetStatuses) ? targetStatuses : [targetStatuses];
  while (Date.now() - start < maxWaitMs) {
    const s = manager.getSession(sessionId);
    if (s && targets.includes(s.status)) return s;
    await new Promise((r) => setTimeout(r, 20));
  }
  return manager.getSession(sessionId);
}

test('AgentSessionManager starts session, captures output, and terminates cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-session-test-'));
  const auditFile = path.join(tmpDir, 'audit.jsonl');
  const manager = new AgentSessionManager({ auditFile });

  try {
    const session = manager.startSession({
      projectId: 'cockpit',
      projectPath: tmpDir,
      agent: 'claude',
      command: process.execPath,
      args: ['-e', 'console.log("Hello from Claude agent"); setTimeout(() => console.log("Done"), 50);']
    });

    assert.ok(session.id);
    assert.equal(session.projectId, 'cockpit');
    assert.equal(session.agent, 'claude');

    // Wait for process to complete
    const finalSession = await waitForStatus(manager, session.id, 'completed');
    assert.equal(finalSession.status, 'completed');
    assert.ok(finalSession.output.includes('Hello from Claude agent'));
    assert.ok(finalSession.output.includes('Done'));
  } finally {
    manager.cleanup();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('approval flow: detects permission prompt, waits for mobile decision, and delivers response', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-approval-test-'));
  const auditFile = path.join(tmpDir, 'audit.jsonl');
  const manager = new AgentSessionManager({ auditFile });

  // Mock agent that asks for confirmation before executing a write command
  const mockAgentScript = `
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log("Starting Claude task...");
    process.stdout.write("Execute: npm install express (y/n)? ");
    rl.on('line', (answer) => {
      if (answer.trim().toLowerCase() === 'y') {
        console.log("Permission granted: installed express.");
        process.exit(0);
      } else {
        console.log("Permission denied: aborted.");
        process.exit(1);
      }
    });
  `;

  try {
    const session = manager.startSession({
      projectId: 'cockpit',
      projectPath: tmpDir,
      agent: 'claude',
      command: process.execPath,
      args: ['-e', mockAgentScript]
    });

    // Wait for prompt to trigger waiting_approval state
    const waitingSession = await waitForStatus(manager, session.id, 'waiting_approval');
    assert.equal(waitingSession.status, 'waiting_approval');
    assert.ok(waitingSession.pendingApproval);
    assert.equal(waitingSession.pendingApproval.command, 'npm install express');

    // Verify listPendingApprovals returns this request
    const pendingList = manager.listPendingApprovals();
    assert.equal(pendingList.length, 1);
    assert.equal(pendingList[0].id, waitingSession.pendingApproval.id);

    // Manoj approves from phone
    const decideRes = manager.decideApproval({
      approvalId: waitingSession.pendingApproval.id,
      decision: 'approve',
      deviceId: 'pixel-9-pro',
      reason: 'Approved via Cockpit mobile'
    });
    assert.equal(decideRes.success, true);

    // Wait for process to exit
    const finalSession = await waitForStatus(manager, session.id, 'completed');
    assert.equal(finalSession.status, 'completed');
    assert.ok(finalSession.output.includes('Permission granted: installed express.'));

    // Verify audit log has exactly the approval entry
    const auditEntries = readAuditLog({ auditFile });
    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0].decision, 'approved');
    assert.equal(auditEntries[0].deviceId, 'pixel-9-pro');
    assert.equal(auditEntries[0].command, 'npm install express');
  } finally {
    manager.cleanup();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('approval flow: auto-denies dangerous commands via policy without waiting', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-deny-test-'));
  const auditFile = path.join(tmpDir, 'audit.jsonl');
  const manager = new AgentSessionManager({ auditFile });

  const mockAgentScript = `
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    process.stdout.write("Execute: rm -rf /tmp/data (y/n)? ");
    rl.on('line', (answer) => {
      if (answer.trim().toLowerCase() === 'y') {
        console.log("Deleted data.");
        process.exit(0);
      } else {
        console.log("Action blocked by policy.");
        process.exit(1);
      }
    });
  `;

  try {
    const session = manager.startSession({
      projectId: 'cockpit',
      projectPath: tmpDir,
      agent: 'codex',
      command: process.execPath,
      args: ['-e', mockAgentScript]
    });

    const finalSession = await waitForStatus(manager, session.id, 'failed');
    assert.equal(finalSession.status, 'failed');
    assert.ok(finalSession.output.includes('Action blocked by policy.'));

    // Check audit log
    const auditEntries = readAuditLog({ auditFile });
    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0].decision, 'deny_policy');
    assert.equal(auditEntries[0].agent, 'codex');
  } finally {
    manager.cleanup();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('approval flow: times out to reject if no user response within timeout window', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-timeout-test-'));
  const auditFile = path.join(tmpDir, 'audit.jsonl');
  const manager = new AgentSessionManager({ auditFile });

  const mockAgentScript = `
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    process.stdout.write("Execute: git commit -m 'wip' (y/n)? ");
    rl.on('line', (answer) => {
      if (answer.trim().toLowerCase() === 'y') {
        console.log("Committed.");
        process.exit(0);
      } else {
        console.log("Timed out and aborted.");
        process.exit(1);
      }
    });
  `;

  try {
    const session = manager.startSession({
      projectId: 'cockpit',
      projectPath: tmpDir,
      agent: 'antigravity',
      command: process.execPath,
      args: ['-e', mockAgentScript],
      approvalTimeoutMs: 150 // Short timeout for testing
    });

    // Wait for waiting_approval then timeout to failed
    await waitForStatus(manager, session.id, 'waiting_approval');
    const finalSession = await waitForStatus(manager, session.id, 'failed', 2500);

    assert.equal(finalSession.status, 'failed');
    assert.ok(finalSession.output.includes('Timed out and aborted.'));

    // Check audit log
    const auditEntries = readAuditLog({ auditFile });
    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0].decision, 'timed_out');
  } finally {
    manager.cleanup();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
