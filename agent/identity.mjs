// agent/identity.mjs: Cross-machine project identity computation.
// Reuses normRemote for git remotes; scopes local-only repos to their machine.

import crypto from 'node:crypto';
import { normRemote } from '../discover.mjs';

/**
 * Computes a deterministic identity key for a project.
 * - Git repos with a remote: `remote:<normalized-remote-url>` (e.g. `remote:github.com/manojmallick/Cockpit`)
 * - Local-only repos: `local:<machineId>:<path-hash>`
 */
export function computeProjectIdentity({
  remote,
  path: projectPath,
  machineId = 'local'
}) {
  const cleanRemote = (remote || '').trim();
  if (cleanRemote) {
    const normalized = normRemote(cleanRemote);
    if (normalized) {
      return `remote:${normalized}`;
    }
  }

  // Local-only repo: machine-scoped identifier
  const cleanPath = (projectPath || '').trim();
  const isWindowsPath = /^[a-zA-Z]:[/\\]/.test(cleanPath) || cleanPath.includes('\\') || process.platform === 'win32';
  const normalizedPath = isWindowsPath
    ? cleanPath.replace(/\\/g, '/').toLowerCase()
    : cleanPath;
  const pathHash = crypto.createHash('sha1').update(normalizedPath).digest('hex').slice(0, 8);
  const mid = (machineId || 'local').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();

  return `local:${mid}:${pathHash}`;
}
