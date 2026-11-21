// safe-commands.mjs: Validation rules and schema for safe verification commands.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import path from 'node:path';

const FORBIDDEN_PATTERNS = [
  /\brm\b/i,
  /\bdel\b/i,
  /\bformat\b/i,
  /\bgit\s+(?:push|reset|clean|checkout\s+-f)/i,
  /\b(?:deploy|publish|release|notarize)\b/i,
  /\bbuild:(?:dmg|pkg|release|prod|production)\b/i,
  /\b(?:curl|wget|nc|netcat)\b.*\|/i,
  /\bsudo\b/i,
  /[;&|`$]\s*(?:rm|git\s+push|curl)/i
];

const ALLOWED_RUNNERS = [
  'npm',
  'pnpm',
  'yarn',
  'cargo',
  'pytest',
  'python',
  'python3',
  'node',
  'go',
  'vitest',
  'jest',
  'make',
  'sigmap'
];

/**
 * Validates a single command definition against safety policies.
 */
export function validateSafeCommand(item) {
  if (!item || typeof item !== 'object') {
    return { valid: false, reason: 'Command item must be an object' };
  }
  const cmd = (item.command || '').trim();
  if (!cmd) {
    return { valid: false, reason: 'Command string cannot be empty' };
  }

  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.test(cmd)) {
      return { valid: false, reason: `Matches forbidden or state-changing pattern: ${pat}` };
    }
  }

  const firstWord = path.basename(cmd.split(/\s+/)[0]);
  const cleanExe = firstWord.replace(/\.(exe|cmd|bat)$/i, '');
  if (!ALLOWED_RUNNERS.includes(cleanExe)) {
    return { valid: false, reason: `Executable '${firstWord}' is not in allowed test runners` };
  }

  return { valid: true };
}

/**
 * Validates an array of safe commands configured for a project.
 */
export function validateProjectSafeCommands(commands = []) {
  const safe = [];
  const rejected = [];

  for (const c of commands) {
    const res = validateSafeCommand(c);
    if (res.valid) {
      safe.push({
        id: c.id || c.name || c.command,
        name: c.name || c.command,
        command: c.command,
        timeoutMs: Number(c.timeoutMs) || 60000
      });
    } else {
      rejected.push({
        id: c.id,
        command: c.command,
        reason: res.reason
      });
    }
  }

  return { safe, rejected };
}
