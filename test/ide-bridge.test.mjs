import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { IdeBridgeManager, squeezeOutput } from '../agent/ide-bridge.mjs';

test('squeezeOutput strips ANSI codes, collapses noise, and preserves critical summaries', () => {
  const rawAnsi = '\u001b[32m✔ parseClaudeSession\u001b[39m (4.5ms)\n' +
    '\u001b[31m✖ brokenTest\u001b[39m (12ms)\n' +
    '    AssertionError: expected 1 to equal 2\n\n\n' +
    '\u001b[1mℹ tests 2\u001b[22m\n' +
    '\u001b[32mℹ pass 1\u001b[39m\n' +
    '\u001b[31mℹ fail 1\u001b[39m\n';

  const squeezed = squeezeOutput(rawAnsi, 20);

  // Must not have ANSI codes
  assert.ok(!squeezed.includes('\u001b['));
  // Must contain test outcomes
  assert.ok(squeezed.includes('✔ parseClaudeSession'));
  assert.ok(squeezed.includes('✖ brokenTest'));
  assert.ok(squeezed.includes('AssertionError: expected 1 to equal 2'));
  assert.ok(squeezed.includes('ℹ tests 2'));
  // Redundant blank lines collapsed
  assert.ok(!squeezed.includes('\n\n\n'));
});

test('IdeBridgeManager registers IDE, tracks diagnostics, and queues file/diff commands', () => {
  const manager = new IdeBridgeManager();

  // 1. Initial state: disconnected
  assert.equal(manager.getIdeStatus().connected, false);

  // 2. Register VS Code / Antigravity
  manager.registerIde({
    id: 'antigravity-ide-1',
    name: 'Antigravity IDE',
    version: '1.95.0',
    workspaceFolders: ['/Users/manojmallick/Cockpit'],
    activeFile: '/Users/manojmallick/Cockpit/server.mjs'
  });

  const status = manager.getIdeStatus();
  assert.equal(status.connected, true);
  assert.equal(status.name, 'Antigravity IDE');
  assert.equal(status.activeFile, '/Users/manojmallick/Cockpit/server.mjs');

  // 3. Update diagnostics
  manager.updateDiagnostics('/Users/manojmallick/Cockpit', [
    {
      file: 'server.mjs',
      line: 42,
      severity: 'warning',
      message: 'Unused variable'
    }
  ]);

  const diags = manager.getDiagnostics('/Users/manojmallick/Cockpit');
  assert.equal(diags.length, 1);
  assert.equal(diags[0].line, 42);

  // 4. Dispatch open-file command
  const openRes = manager.openFile({
    projectId: 'cockpit',
    file: 'server.mjs',
    line: 55
  });
  assert.equal(openRes.success, true);
  assert.ok(openRes.commandId);

  // 5. Dispatch open-diff command
  const diffRes = manager.openDiff({
    projectId: 'cockpit',
    file: 'server.mjs',
    left: '/tmp/server.old.mjs',
    right: '/tmp/server.new.mjs'
  });
  assert.equal(diffRes.success, true);
  assert.ok(diffRes.commandId);
});

test('IdeBridgeManager runTask executes safe test command and returns squeezed mobile output', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-ide-task-test-'));
  const manager = new IdeBridgeManager();

  try {
    // 1. Safe test task execution
    const result = await manager.runTask({
      projectPath: tmpDir,
      task: 'test',
      command: process.execPath,
      args: ['-e', 'console.log("✔ all 5 unit tests pass (12ms)");']
    });

    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
    assert.ok(result.durationMs >= 0);
    assert.ok(result.squeezedOutput.includes('✔ all 5 unit tests pass'));

    // 2. Reject unsafe command
    await assert.rejects(
      async () => {
        await manager.runTask({
          projectPath: tmpDir,
          task: 'custom',
          command: 'rm',
          args: ['-rf', '/']
        });
      },
      /Command not allowed/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
