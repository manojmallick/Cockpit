// agent/backup.mjs: Automated backups for config.json, audit logs, devices, and context notes.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import fs from 'node:fs';
import path from 'node:path';

/**
 * Creates a timestamped backup archive of critical Cockpit configuration and state.
 */
export function createBackup({
  configPath,
  dataDir,
  backupDir = null,
  maxBackups = 10
} = {}) {
  const targetBackupDir = backupDir || path.join(dataDir, 'backups');
  if (!fs.existsSync(targetBackupDir)) {
    fs.mkdirSync(targetBackupDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFileName = `cockpit-backup-${timestamp}.json`;
  const backupFilePath = path.join(targetBackupDir, backupFileName);

  const payload = {
    version: '1.0',
    createdAt: new Date().toISOString(),
    files: {}
  };

  // 1. Back up config.json
  if (configPath && fs.existsSync(configPath)) {
    try {
      payload.files['config.json'] = fs.readFileSync(configPath, 'utf8');
    } catch {}
  }

  // 2. Back up data/audit.jsonl
  const auditFile = path.join(dataDir, 'audit.jsonl');
  if (fs.existsSync(auditFile)) {
    try {
      payload.files['audit.jsonl'] = fs.readFileSync(auditFile, 'utf8');
    } catch {}
  }

  // 3. Back up data/devices.json
  const devicesFile = path.join(dataDir, 'devices.json');
  if (fs.existsSync(devicesFile)) {
    try {
      payload.files['devices.json'] = fs.readFileSync(devicesFile, 'utf8');
    } catch {}
  }

  // 4. Back up data/verification.jsonl
  const verifFile = path.join(dataDir, 'verification.jsonl');
  if (fs.existsSync(verifFile)) {
    try {
      payload.files['verification.jsonl'] = fs.readFileSync(verifFile, 'utf8');
    } catch {}
  }

  // 5. Back up data/context/*.md files
  const ctxDir = path.join(dataDir, 'context');
  if (fs.existsSync(ctxDir)) {
    try {
      const entries = fs.readdirSync(ctxDir).filter((f) => f.endsWith('.md'));
      payload.files['context'] = {};
      for (const f of entries) {
        try {
          payload.files['context'][f] = fs.readFileSync(path.join(ctxDir, f), 'utf8');
        } catch {}
      }
    } catch {}
  }

  fs.writeFileSync(backupFilePath, JSON.stringify(payload, null, 2), 'utf8');

  // Prune older backups
  const pruned = pruneBackups({ backupDir: targetBackupDir, maxBackups });

  return {
    success: true,
    backupFile: backupFilePath,
    backupName: backupFileName,
    filesCount: Object.keys(payload.files).length,
    prunedCount: pruned.length
  };
}

/**
 * Lists existing backup files sorted by creation time (most recent first).
 */
export function listBackups({ dataDir, backupDir = null } = {}) {
  const targetDir = backupDir || path.join(dataDir, 'backups');
  if (!fs.existsSync(targetDir)) return [];

  try {
    const files = fs.readdirSync(targetDir)
      .filter((f) => f.startsWith('cockpit-backup-') && f.endsWith('.json'))
      .map((f) => {
        const full = path.join(targetDir, f);
        const stat = fs.statSync(full);
        return {
          name: f,
          path: full,
          sizeBytes: stat.size,
          mtime: stat.mtime.toISOString()
        };
      });

    files.sort((a, b) => b.mtime.localeCompare(a.mtime));
    return files;
  } catch {
    return [];
  }
}

/**
 * Prunes backups exceeding maxBackups.
 */
export function pruneBackups({ dataDir, backupDir = null, maxBackups = 10 } = {}) {
  const backups = listBackups({ dataDir, backupDir });
  const pruned = [];

  if (backups.length > maxBackups) {
    const excess = backups.slice(maxBackups);
    for (const b of excess) {
      try {
        fs.unlinkSync(b.path);
        pruned.push(b.name);
      } catch {}
    }
  }

  return pruned;
}
