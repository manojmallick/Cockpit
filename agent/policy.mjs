// agent/policy.mjs: Per-project and global execution policy evaluation.
// Enforces auto-allow (read-only), ask (writes/installs), and deny (destructive/secrets).

import fs from 'node:fs';

export const DEFAULT_POLICY = {
  autoAllow: [
    '^git\\s+(status|diff|log|branch|show|rev-parse)',
    '^(npm|pnpm|yarn|cargo|go|pytest)\\s+(test|t|check)\\b',
    '^(cat|ls|find|grep|head|tail|wc|echo)\\b'
  ],
  ask: [
    '^(npm|pnpm|yarn)\\s+(install|add|remove|run|build)\\b',
    '^git\\s+(commit|add|checkout|switch|merge|rebase|pull)\\b',
    '^(python|node|ruby|sh|bash)\\b',
    '^(touch|mkdir|mv|cp)\\b'
  ],
  deny: [
    'rm\\s+(-[a-zA-Z]*r[a-zA-Z]*f|--force)',
    'git\\s+push\\s+.*(--force|-f)',
    '(\\~|\\/.*)\\/(id_rsa|\\.env|\\.aws|\\.ssh)',
    '(sudo|su|chmod\\s+777|chown)\\b',
    '(curl|wget|nc|netcat|ssh|scp)\\b'
  ]
};

export function loadPolicy(policyPath) {
  try {
    if (policyPath && fs.existsSync(policyPath)) {
      const content = fs.readFileSync(policyPath, 'utf8');
      return JSON.parse(content);
    }
  } catch {
    // fallback to default
  }
  return DEFAULT_POLICY;
}

/**
 * Evaluates whether a given command should be auto-allowed, asked for approval, or denied.
 * Priority: deny > allow > ask.
 */
export function evaluatePolicy(command, options = {}) {
  const cmd = (command || '').trim();
  const globalPolicy = options.policy || DEFAULT_POLICY;
  const projectPolicy = options.projectPolicy || null;

  // 1. Check deny rules (project first, then global)
  const denyRules = [
    ...(projectPolicy?.deny || []),
    ...(globalPolicy?.deny || [])
  ];
  for (const pattern of denyRules) {
    const re = new RegExp(pattern, 'i');
    if (re.test(cmd)) {
      return {
        decision: 'deny',
        reason: `Matched deny pattern: ${pattern}`,
        pattern
      };
    }
  }

  // 2. Check auto-allow rules (project first, then global)
  const allowRules = [
    ...(projectPolicy?.autoAllow || []),
    ...(globalPolicy?.autoAllow || [])
  ];
  for (const pattern of allowRules) {
    const re = new RegExp(pattern, 'i');
    if (re.test(cmd)) {
      return {
        decision: 'allow',
        reason: `Matched auto-allow pattern: ${pattern}`,
        pattern
      };
    }
  }

  // 3. Check explicit ask rules
  const askRules = [
    ...(projectPolicy?.ask || []),
    ...(globalPolicy?.ask || [])
  ];
  for (const pattern of askRules) {
    const re = new RegExp(pattern, 'i');
    if (re.test(cmd)) {
      return {
        decision: 'ask',
        reason: `Requires explicit user authorization: ${pattern}`,
        pattern
      };
    }
  }

  // 4. Default: ask for safety
  return {
    decision: 'ask',
    reason: 'Unmatched command defaults to requiring user authorization'
  };
}
