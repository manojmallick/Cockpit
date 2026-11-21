import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  parseClaudeSession,
  parseCodexSession,
  parseAntigravitySession,
  getProjectSessions
} from '../agent-logs.mjs';

test('parseClaudeSession extracts project, timing, tools and outcome', () => {
  const lines = [
    JSON.stringify({
      type: 'session-owner',
      accountUuid: 'acc-work-123',
      organizationUuid: 'org-456',
      sessionId: 'sess-claude-1'
    }),
    JSON.stringify({
      timestamp: '2026-11-20T10:00:00.000Z',
      cwd: '/Users/test/myproject',
      renderedRole: 'user'
    }),
    JSON.stringify({
      timestamp: '2026-11-20T10:05:00.000Z',
      tool_use: { name: 'Bash', command: 'npm test' }
    }),
    JSON.stringify({
      timestamp: '2026-11-20T10:08:00.000Z',
      tool_use: { name: 'Edit', file_path: 'src/index.js' }
    }),
    JSON.stringify({
      timestamp: '2026-11-20T10:15:00.000Z',
      renderedRole: 'assistant',
      content: 'All tests pass and the bug in index.js is resolved.'
    })
  ];

  const session = parseClaudeSession(lines, 'work');
  assert.ok(session);
  assert.equal(session.sessionId, 'sess-claude-1');
  assert.equal(session.agent, 'Claude Code');
  assert.equal(session.account, 'work (acc-work-123)');
  assert.equal(session.projectPath, '/Users/test/myproject');
  assert.equal(session.start, '2026-11-20T10:00:00.000Z');
  assert.equal(session.end, '2026-11-20T10:15:00.000Z');
  assert.deepEqual(session.commandsRun, ['npm test']);
  assert.deepEqual(session.filesTouched, ['src/index.js']);
  assert.equal(session.claimedOutcome, 'All tests pass and the bug in index.js is resolved.');
});

test('parseCodexSession extracts project, timing, tools and outcome', () => {
  const lines = [
    JSON.stringify({
      timestamp: '2026-11-20T12:00:00.000Z',
      type: 'session_meta',
      payload: {
        session_id: 'codex-sess-99',
        cwd: '/Users/test/myproject',
        creator_account_id: 'acc-codex-777',
        model_provider: 'openai'
      }
    }),
    JSON.stringify({
      timestamp: '2026-11-20T12:02:00.000Z',
      type: 'turn_context',
      payload: { model: 'gpt-6.1-sol' }
    }),
    JSON.stringify({
      timestamp: '2026-11-20T12:05:00.000Z',
      type: 'call',
      name: 'exec',
      args: { command: 'cargo test' }
    }),
    JSON.stringify({
      timestamp: '2026-11-20T12:10:00.000Z',
      type: 'call',
      name: 'file_edit',
      args: { path: 'src/lib.rs' }
    }),
    JSON.stringify({
      timestamp: '2026-11-20T12:15:00.000Z',
      type: 'response',
      content: 'Refactored error handling and validated cargo test.'
    })
  ];

  const session = parseCodexSession(lines);
  assert.ok(session);
  assert.equal(session.sessionId, 'codex-sess-99');
  assert.equal(session.agent, 'Codex');
  assert.equal(session.account, 'acc-codex-777');
  assert.equal(session.model, 'gpt-6.1-sol');
  assert.equal(session.projectPath, '/Users/test/myproject');
  assert.equal(session.start, '2026-11-20T12:00:00.000Z');
  assert.equal(session.end, '2026-11-20T12:15:00.000Z');
  assert.deepEqual(session.commandsRun, ['cargo test']);
  assert.deepEqual(session.filesTouched, ['src/lib.rs']);
  assert.equal(session.claimedOutcome, 'Refactored error handling and validated cargo test.');
});

test('parseAntigravitySession extracts project, timing, tools and outcome', () => {
  const lines = [
    JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      created_at: '2026-11-21T13:00:00Z',
      content: '<USER_REQUEST>Fix bug</USER_REQUEST>'
    }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-11-21T13:01:00Z',
      model: 'gemini-3.8-flash-high',
      tool_calls: [
        { name: 'run_command', args: { CommandLine: 'node server.mjs' } },
        { name: 'edit_file', args: { Path: '/Users/test/myproject/server.mjs' } }
      ]
    }),
    JSON.stringify({
      step_index: 2,
      type: 'GENERIC',
      created_at: '2026-11-21T13:10:00Z',
      content: 'Successfully fixed crash in server.mjs.'
    })
  ];

  const session = parseAntigravitySession(lines, 'conv-antigravity-1', '/Users/test/myproject');
  assert.ok(session);
  assert.equal(session.sessionId, 'conv-antigravity-1');
  assert.equal(session.agent, 'Antigravity');
  assert.equal(session.model, 'gemini-3.8-flash-high');
  assert.equal(session.projectPath, '/Users/test/myproject');
  assert.equal(session.start, '2026-11-21T13:00:00Z');
  assert.equal(session.end, '2026-11-21T13:10:00Z');
  assert.deepEqual(session.commandsRun, ['node server.mjs']);
  assert.deepEqual(session.filesTouched, ['/Users/test/myproject/server.mjs']);
  assert.equal(session.claimedOutcome, 'Successfully fixed crash in server.mjs.');
});

test('getProjectSessions aggregates sessions across multiple agent logs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-agent-test-'));
  try {
    const claudeDir = path.join(tmpDir, 'claude', 'projects', '-Users-test-myproject');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.writeFileSync(
      path.join(claudeDir, 'sess-1.jsonl'),
      [
        JSON.stringify({ type: 'session-owner', accountUuid: 'acc-1', sessionId: 'c-1' }),
        JSON.stringify({ timestamp: '2026-11-20T08:00:00Z', cwd: '/Users/test/myproject' }),
        JSON.stringify({ timestamp: '2026-11-20T08:10:00Z', renderedRole: 'assistant', content: 'Done' })
      ].join('\n')
    );

    const sessions = getProjectSessions('/Users/test/myproject', {
      claudeProjectsDirs: [path.join(tmpDir, 'claude', 'projects')],
      codexSessionsDir: path.join(tmpDir, 'codex-nonexistent'),
      antigravityBrainDir: path.join(tmpDir, 'antigravity-nonexistent')
    });

    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].sessionId, 'c-1');
    assert.equal(sessions[0].agent, 'Claude Code');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
