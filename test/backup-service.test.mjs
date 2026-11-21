import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createBackup, listBackups, pruneBackups } from '../agent/backup.mjs';

test('createBackup packages config, audit, and context files into timestamped archive', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-backup-test-'));
  const configPath = path.join(tmpDir, 'config.json');
  const dataDir = path.join(tmpDir, 'data');
  const ctxDir = path.join(dataDir, 'context');

  fs.mkdirSync(ctxDir, { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify({ projects: [{ id: 'p1' }] }));
  fs.writeFileSync(path.join(dataDir, 'audit.jsonl'), '{"action":"test"}\n');
  fs.writeFileSync(path.join(dataDir, 'devices.json'), '{"devices":[]}\n');
  fs.writeFileSync(path.join(ctxDir, 'p1.md'), '# Project 1 context\n');

  try {
    const res = createBackup({
      configPath,
      dataDir,
      maxBackups: 5
    });

    assert.equal(res.success, true);
    assert.ok(fs.existsSync(res.backupFile));

    const content = JSON.parse(fs.readFileSync(res.backupFile, 'utf8'));
    assert.equal(content.version, '1.0');
    assert.ok(content.files['config.json']);
    assert.ok(content.files['audit.jsonl']);
    assert.ok(content.files['devices.json']);
    assert.ok(content.files['context']['p1.md']);

    const backups = listBackups({ dataDir });
    assert.equal(backups.length, 1);
    assert.equal(backups[0].name, res.backupName);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pruneBackups respects retention limit and evicts older archives', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-prune-test-'));
  const backupDir = path.join(tmpDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });

  try {
    // Create 4 dummy backup files with slightly different timestamps
    for (let i = 1; i <= 4; i++) {
      const f = path.join(backupDir, `cockpit-backup-2026-11-21T15-0${i}-00.json`);
      fs.writeFileSync(f, JSON.stringify({ index: i }));
      // Set distinct mtime
      const date = new Date(Date.now() + i * 1000);
      fs.utimesSync(f, date, date);
    }

    const before = listBackups({ backupDir });
    assert.equal(before.length, 4);

    // Prune with maxBackups: 2
    const pruned = pruneBackups({ backupDir, maxBackups: 2 });
    assert.equal(pruned.length, 2);

    const after = listBackups({ backupDir });
    assert.equal(after.length, 2);
    // Should retain the 2 newest
    assert.ok(after[0].name.includes('04'));
    assert.ok(after[1].name.includes('03'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
