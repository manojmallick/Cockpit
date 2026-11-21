// agent/verification.mjs: Verification runner, agent claim comparison, and regression trend tracking.
// Zero runtime dependencies. Plain ESM JavaScript.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { validateSafeCommand } from '../safe-commands.mjs';
import { squeezeOutput } from './ide-bridge.mjs';
import { appendAuditLog } from './audit.mjs';

const TEST_RUNNER_RE = /\b(npm|pnpm|yarn|cargo|pytest|python|node|go|vitest|jest)\s+(test|t)\b/i;
const CLAIM_PASS_RE = /\b(test[s]?\s+pass|all\s+pass|passed|clean|succeed)\b/i;

/**
 * Compares a real verification run against an agent's claimed session outcome.
 * Detects agent-test-mismatch (high) and agent-no-tests (warn).
 */
export function compareClaimWithRun(runResult, session = null) {
  const flags = [];
  let status = runResult.success ? 'verified' : 'failed';

  if (!session) {
    return { status, flags, verified: runResult.success, mismatch: false };
  }

  // 1. Check if agent touched files without executing any tests
  const filesCount = session.filesTouched?.length || 0;
  const ranTest = (session.commandsRun || []).some((c) => TEST_RUNNER_RE.test(c));

  if (filesCount > 0 && !ranTest) {
    flags.push({
      level: 'warn',
      code: 'agent-no-tests',
      label: 'Agent touched code without running tests',
      evidence: `Session modified ${filesCount} file(s) without executing allowlisted test commands`
    });
  }

  // 2. Check if agent claimed tests pass but the real run failed
  const claimedPass = CLAIM_PASS_RE.test(session.claimedOutcome || '');

  if (claimedPass && !runResult.success) {
    status = 'mismatch';
    flags.push({
      level: 'high',
      code: 'agent-test-mismatch',
      label: 'Agent test mismatch: real tests failed',
      evidence: `Agent claimed "${session.claimedOutcome}", but host run exited with code ${runResult.exitCode}`
    });
  } else if (claimedPass && runResult.success) {
    status = 'verified';
  }

  return {
    status,
    flags,
    verified: status === 'verified',
    mismatch: status === 'mismatch'
  };
}

/**
 * Computes regression trends and identifies the last known good run.
 */
export function formatVerificationTrend(history = []) {
  if (!Array.isArray(history) || history.length === 0) {
    return { totalRuns: 0, lastRunSuccess: null, lastGoodRun: null, regressionNotice: null };
  }

  const lastRun = history[0];
  const lastGoodRun = history.find((h) => h.success === true) || null;
  let regressionNotice = null;

  if (lastRun && !lastRun.success && lastGoodRun) {
    const fromCommit = lastRun.commitHash ? ` on ${lastRun.commitHash}` : '';
    const goodCommit = lastGoodRun.commitHash ? ` (last passed at ${lastGoodRun.commitHash})` : '';
    regressionNotice = `Regression detected: verification failed${fromCommit}${goodCommit}`;
  }

  return {
    totalRuns: history.length,
    lastRunSuccess: lastRun.success,
    lastGoodRun,
    regressionNotice
  };
}

export class VerificationRunner {
  constructor({ verificationFile, auditFile } = {}) {
    this.verificationFile = verificationFile;
    this.auditFile = auditFile;
  }

  async runVerification({
    project,
    commandId = null,
    session = null,
    deviceId = null,
    timeoutMs = 60000
  }) {
    if (!project || !project.path || !fs.existsSync(project.path)) {
      throw new Error(`Project path does not exist: ${project?.path}`);
    }

    const safeCommands = project.safeCommands || [];
    let target = null;

    if (commandId) {
      target = safeCommands.find((c) => c.id === commandId);
      if (!target) {
        throw new Error(`Command "${commandId}" is not on the project safeCommands allowlist`);
      }
    } else if (safeCommands.length > 0) {
      target = safeCommands[0];
    } else {
      // Default fallback test runner
      target = { id: 'default-test', name: 'Default Test', command: 'npm test' };
    }

    // Enforce safety policies
    const validation = validateSafeCommand(target);
    if (!validation.valid) {
      throw new Error(`Command not allowed: ${validation.reason}`);
    }

    const fullCmd = target.command.trim();
    const start = Date.now();

    const runResult = await new Promise((resolve, reject) => {
      let output = '';
      const child = spawn(fullCmd, {
        shell: true,
        cwd: project.path,
        env: { ...process.env, CI: '1', FORCE_COLOR: '0', ...(target.env || {}) },
        stdio: ['ignore', 'pipe', 'pipe']
      });

      child.stdout.on('data', (d) => { output += d.toString('utf8'); });
      child.stderr.on('data', (d) => { output += d.toString('utf8'); });

      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 1000);
        reject(new Error(`Verification command timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`Failed to execute verification command: ${err.message}`));
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        const durationMs = Date.now() - start;
        const squeezedOutput = squeezeOutput(output);
        resolve({
          success: code === 0,
          exitCode: code,
          command: fullCmd,
          rawOutput: output,
          squeezedOutput,
          durationMs
        });
      });
    });

    // Compare with agent claims
    const comparison = compareClaimWithRun(runResult, session);

    // Record verification entry
    if (this.verificationFile) {
      const entry = {
        timestamp: new Date().toISOString(),
        projectId: project.id,
        commitHash: project.git?.lastCommit?.hash || null,
        command: fullCmd,
        success: runResult.success,
        exitCode: runResult.exitCode,
        durationMs: runResult.durationMs,
        agentClaim: session?.claimedOutcome || null,
        status: comparison.status,
        flags: comparison.flags
      };
      const dir = path.dirname(this.verificationFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(this.verificationFile, JSON.stringify(entry) + '\n', 'utf8');
    }

    // Write audit record
    if (this.auditFile) {
      appendAuditLog({
        auditFile: this.auditFile,
        projectId: project.id,
        agent: session?.agent || 'system',
        command: fullCmd,
        decision: runResult.success ? 'verified' : 'verification_failed',
        deviceId,
        reason: comparison.status
      });
    }

    return {
      success: runResult.success,
      exitCode: runResult.exitCode,
      status: comparison.status,
      flags: comparison.flags,
      command: fullCmd,
      durationMs: runResult.durationMs,
      squeezedOutput: runResult.squeezedOutput,
      rawOutput: runResult.rawOutput
    };
  }

  getHistory(projectId = null, limit = 50) {
    if (!this.verificationFile || !fs.existsSync(this.verificationFile)) {
      return [];
    }

    try {
      const raw = fs.readFileSync(this.verificationFile, 'utf8');
      const lines = raw.trim().split('\n').filter(Boolean);
      const results = [];

      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const item = JSON.parse(lines[i]);
          if (projectId && item.projectId !== projectId) continue;
          results.push(item);
          if (results.length >= limit) break;
        } catch {}
      }
      return results;
    } catch {
      return [];
    }
  }
}
