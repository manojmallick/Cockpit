// agent/audit.mjs: Append-only audit logger for command executions and approval decisions.
// Zero dependencies, crash-resilient JSONL logging.

import fs from 'node:fs';
import path from 'node:path';

export function appendAuditLog({
  auditFile,
  approvalId = null,
  projectId,
  agent,
  command,
  decision,
  deviceId = null,
  reason = null,
  timestamp = null
}) {
  if (!auditFile) return;

  const entry = {
    timestamp: timestamp || new Date().toISOString(),
    approvalId,
    projectId: projectId || 'unknown',
    agent: agent || 'unknown',
    command: command || '',
    decision, // 'auto_allow', 'approved', 'rejected', 'deny_policy', 'timed_out'
    deviceId,
    reason
  };

  const line = JSON.stringify(entry) + '\n';
  const dir = path.dirname(auditFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  fs.appendFileSync(auditFile, line, 'utf8');
  return entry;
}

export function readAuditLog({
  auditFile,
  limit = 50,
  projectId = null
} = {}) {
  if (!auditFile || !fs.existsSync(auditFile)) {
    return [];
  }

  try {
    const content = fs.readFileSync(auditFile, 'utf8');
    const lines = content.trim().split('\n').filter(Boolean);
    const entries = [];

    // Parse lines from newest to oldest
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const item = JSON.parse(lines[i]);
        if (projectId && item.projectId !== projectId) continue;
        entries.push(item);
        if (entries.length >= limit) break;
      } catch {
        // skip malformed line
      }
    }
    return entries;
  } catch {
    return [];
  }
}
