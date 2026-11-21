// agent/sessions.mjs: Managed agent child processes with interactive PTY/stream buffers,
// permission prompt detection, remote mobile approvals, and audit logging.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { evaluatePolicy, DEFAULT_POLICY } from './policy.mjs';
import { appendAuditLog } from './audit.mjs';

const PROMPT_PATTERNS = [
  /(?:execute|run|apply|do you want to proceed|allow this command|confirm)\s*:?\s*(.+?)\s*\((?:y\/n|Y\/n|y\/N)\)\??/i,
  /(?:execute|run|apply)\s*:?\s*(.+?)\?\s*$/i
];

export class AgentSessionManager {
  constructor({ auditFile, policy = DEFAULT_POLICY } = {}) {
    this.auditFile = auditFile;
    this.policy = policy;
    this.sessions = new Map();
    this.approvals = new Map();
  }

  startSession({
    projectId,
    projectPath,
    agent = 'claude',
    command,
    args = [],
    env = {},
    projectPolicy = null,
    approvalTimeoutMs = 300000 // 5 minutes default
  }) {
    const id = `session-${crypto.randomBytes(4).toString('hex')}`;
    const startTime = new Date().toISOString();

    const child = spawn(command, args, {
      cwd: projectPath,
      env: { ...process.env, ...env, FORCE_COLOR: '0', CI: '1' },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const session = {
      id,
      projectId,
      projectPath,
      agent,
      command,
      status: 'running', // 'running', 'waiting_approval', 'completed', 'stopped', 'failed'
      startTime,
      endTime: null,
      exitCode: null,
      output: '',
      lastPromptIndex: 0,
      child,
      projectPolicy,
      approvalTimeoutMs,
      pendingApproval: null
    };

    this.sessions.set(id, session);

    const onData = (chunk) => {
      const text = chunk.toString('utf8');
      session.output += text;

      // Keep last 128KB
      if (session.output.length > 131072) {
        session.output = session.output.slice(-131072);
      }

      if (session.status === 'running') {
        this.checkStreamForPrompt(session, text);
      }
    };

    child.stdout.on('data', onData);
    child.stderr.on('data', onData);

    child.on('error', (err) => {
      session.status = 'failed';
      session.endTime = new Date().toISOString();
      session.output += `\n[Cockpit Error] Process spawn error: ${err.message}\n`;
    });

    child.on('close', (code) => {
      if (session.status === 'waiting_approval' && session.pendingApproval) {
        this.clearPendingApproval(session, 'rejected', 'Session terminated before approval');
      }
      if (session.status !== 'stopped' && session.status !== 'failed') {
        session.status = code === 0 ? 'completed' : 'failed';
      }
      session.exitCode = code;
      session.endTime = new Date().toISOString();
    });

    return {
      id: session.id,
      projectId: session.projectId,
      agent: session.agent,
      status: session.status,
      startTime: session.startTime
    };
  }

  checkStreamForPrompt(session, chunk) {
    const uninspected = session.output.slice(session.lastPromptIndex);
    const lines = uninspected.split('\n');
    const recent = lines.slice(-5).join(' ');

    for (const pattern of PROMPT_PATTERNS) {
      const match = recent.match(pattern);
      if (match) {
        session.lastPromptIndex = session.output.length;
        const rawCommand = (match[1] || '').trim();
        this.handleDetectedPrompt(session, rawCommand);
        break;
      }
    }
  }

  handleDetectedPrompt(session, rawCommand) {
    const policyResult = evaluatePolicy(rawCommand, {
      policy: this.policy,
      projectPolicy: session.projectPolicy
    });

    // 1. If policy denies, block immediately
    if (policyResult.decision === 'deny') {
      try {
        session.child.stdin.write('n\n');
      } catch {}
      appendAuditLog({
        auditFile: this.auditFile,
        projectId: session.projectId,
        agent: session.agent,
        command: rawCommand,
        decision: 'deny_policy',
        reason: policyResult.reason
      });
      session.output += `\n[Cockpit Policy Guard] Denied command: ${rawCommand} (${policyResult.reason})\n`;
      return;
    }

    // 2. If policy auto-allows, approve immediately
    if (policyResult.decision === 'allow') {
      try {
        session.child.stdin.write('y\n');
      } catch {}
      appendAuditLog({
        auditFile: this.auditFile,
        projectId: session.projectId,
        agent: session.agent,
        command: rawCommand,
        decision: 'auto_allow',
        reason: policyResult.reason
      });
      return;
    }

    // 3. Otherwise, create pending approval and wait for user decision
    session.status = 'waiting_approval';
    const approvalId = `appr-${crypto.randomBytes(4).toString('hex')}`;
    const approval = {
      id: approvalId,
      sessionId: session.id,
      projectId: session.projectId,
      agent: session.agent,
      command: rawCommand,
      diff: null,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + session.approvalTimeoutMs).toISOString(),
      status: 'pending',
      timer: null
    };

    approval.timer = setTimeout(() => {
      this.decideApproval(
        {
          approvalId: approval.id,
          decision: 'reject',
          reason: 'Approval timed out (default reject)'
        },
        true
      );
    }, session.approvalTimeoutMs);

    this.approvals.set(approvalId, approval);
    session.pendingApproval = approval;
  }

  decideApproval(
    { approvalId, decision, deviceId = null, reason = null },
    isTimeout = false
  ) {
    const approval = this.approvals.get(approvalId);
    if (!approval || approval.status !== 'pending') {
      return { success: false, error: 'Approval request not found or already decided' };
    }

    if (approval.timer) {
      clearTimeout(approval.timer);
      approval.timer = null;
    }

    const isApprove = decision === 'approve';
    approval.status = isApprove ? 'approved' : 'rejected';
    approval.decidedAt = new Date().toISOString();
    approval.decidedByDevice = deviceId;

    const session = this.sessions.get(approval.sessionId);
    if (session) {
      session.status = 'running';
      session.pendingApproval = null;
      try {
        session.child.stdin.write(isApprove ? 'y\n' : 'n\n');
      } catch (err) {
        session.output += `\n[Cockpit Error] Failed to write decision to agent stdin: ${err.message}\n`;
      }
    }

    const logDecision = isTimeout
      ? 'timed_out'
      : isApprove
      ? 'approved'
      : 'rejected';

    appendAuditLog({
      auditFile: this.auditFile,
      approvalId,
      projectId: approval.projectId,
      agent: approval.agent,
      command: approval.command,
      decision: logDecision,
      deviceId,
      reason
    });

    return { success: true, decision: approval.status };
  }

  clearPendingApproval(session, decision = 'rejected', reason = null) {
    if (session.pendingApproval) {
      const appr = session.pendingApproval;
      if (appr.timer) clearTimeout(appr.timer);
      appr.status = decision;
      session.pendingApproval = null;
      appendAuditLog({
        auditFile: this.auditFile,
        approvalId: appr.id,
        projectId: appr.projectId,
        agent: appr.agent,
        command: appr.command,
        decision,
        reason
      });
    }
  }

  getSession(id) {
    const s = this.sessions.get(id);
    if (!s) return null;
    return {
      id: s.id,
      projectId: s.projectId,
      agent: s.agent,
      status: s.status,
      startTime: s.startTime,
      endTime: s.endTime,
      exitCode: s.exitCode,
      output: s.output,
      pendingApproval: s.pendingApproval
        ? {
            id: s.pendingApproval.id,
            command: s.pendingApproval.command,
            createdAt: s.pendingApproval.createdAt,
            expiresAt: s.pendingApproval.expiresAt
          }
        : null
    };
  }

  listSessions() {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      projectId: s.projectId,
      agent: s.agent,
      status: s.status,
      startTime: s.startTime,
      endTime: s.endTime,
      hasPendingApproval: !!s.pendingApproval
    }));
  }

  listPendingApprovals() {
    return Array.from(this.approvals.values())
      .filter((a) => a.status === 'pending')
      .map((a) => ({
        id: a.id,
        sessionId: a.sessionId,
        projectId: a.projectId,
        agent: a.agent,
        command: a.command,
        diff: a.diff,
        createdAt: a.createdAt,
        expiresAt: a.expiresAt
      }));
  }

  stopSession(id) {
    const session = this.sessions.get(id);
    if (!session) return { success: false, error: 'Session not found' };

    if (session.child && !session.child.killed) {
      this.clearPendingApproval(session, 'rejected', 'Session stopped by user');
      session.status = 'stopped';
      if (process.platform === 'win32') {
        try {
          spawn('taskkill', ['/pid', String(session.child.pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {
          session.child.kill();
        }
      } else {
        session.child.kill('SIGTERM');
        setTimeout(() => {
          if (!session.child.killed) {
            try { session.child.kill('SIGKILL'); } catch {}
          }
        }, 1000);
      }
    }
    return { success: true };
  }

  cleanup() {
    for (const [, s] of this.sessions) {
      if (s.child && !s.child.killed) {
        try { s.child.kill('SIGKILL'); } catch {}
      }
      if (s.pendingApproval?.timer) {
        clearTimeout(s.pendingApproval.timer);
      }
    }
    this.sessions.clear();
    this.approvals.clear();
  }
}
