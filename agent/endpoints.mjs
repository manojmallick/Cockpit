// agent/endpoints.mjs: Mobile phone API routes (/api/v1/*) for Cockpit machine agent.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { completePairing } from './pairing.mjs';
import { verifyRequest } from './auth.mjs';
import { computeProjectIdentity } from './identity.mjs';
import { AgentSessionManager } from './sessions.mjs';
import { readAuditLog } from './audit.mjs';
import { IdeBridgeManager, launchEditor } from './ide-bridge.mjs';
import { VerificationRunner, formatVerificationTrend } from './verification.mjs';
import { getScreenStatus, ensureRustDeskRunning } from './screen.mjs';
import { getMeshNetworkStatus } from './mesh.mjs';

const defaultSessionManager = new AgentSessionManager();
const defaultIdeManager = new IdeBridgeManager();
const defaultVerificationRunner = new VerificationRunner();

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function findProjectInSnapshot(snap, idOrKey) {
  if (!idOrKey) return null;
  let decoded = idOrKey;
  try { decoded = decodeURIComponent(idOrKey); } catch {}
  const list = snap?.projects || [];
  return list.find((x) =>
    x.id === decoded ||
    x.id === idOrKey ||
    x.identityKey === decoded ||
    x.identityKey === idOrKey ||
    x.path === decoded ||
    x.path === idOrKey ||
    (x.name && x.name.toLowerCase() === decoded.toLowerCase()) ||
    (x.name && x.name.toLowerCase() === idOrKey.toLowerCase())
  ) || null;
}

/**
 * Routes and handles /api/v1/* requests.
 * Returns true if the route was handled, false otherwise.
 */
export async function handleV1Route({
  req,
  res,
  url,
  body = '',
  devicesFile,
  getSnapshot = () => ({ projects: [] }),
  getScanStatus = () => ({ isScanning: false }),
  triggerRescan = async () => {},
  sessionManager = defaultSessionManager,
  ideManager = defaultIdeManager,
  verificationRunner = defaultVerificationRunner,
  auditFile = null,
  config = {}
}) {
  const p = url.pathname;
  if (!p.startsWith('/api/v1/')) return false;

  // 1. Pairing endpoint (unauthenticated, rate-limited and one-time code gated)
  if (p === '/api/v1/pair' && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {
      sendJson(res, 400, { error: 'invalid json body' });
      return true;
    }

    const { code, deviceId, deviceName } = payload;
    if (!code || !deviceId) {
      sendJson(res, 400, { error: 'missing code or deviceId' });
      return true;
    }

    const pairingFile = devicesFile ? path.join(path.dirname(devicesFile), 'pairing.json') : null;
    const result = completePairing({
      code,
      deviceId,
      deviceName,
      devicesFile,
      pairingFile
    });

    if (!result.success) {
      const codeStatus = result.rateLimited ? 429 : 400;
      sendJson(res, codeStatus, { error: result.reason, rateLimited: !!result.rateLimited });
      return true;
    }

    sendJson(res, 200, {
      deviceId: result.deviceId,
      deviceSecret: result.deviceSecret,
      fingerprint: result.fingerprint,
      machineName: result.machineName
    });
    return true;
  }

  // 2. Loopback IDE extension endpoints
  const isLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1', undefined].includes(req.socket?.remoteAddress);
  if (isLoopback && req.headers['x-cockpit-source'] === 'ide-extension') {
    if (p === '/api/v1/ide/register' && req.method === 'POST') {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch {}
      const session = ideManager.registerIde(payload);
      sendJson(res, 200, { ok: true, session });
      return true;
    }
    if (p === '/api/v1/ide/diagnostics' && req.method === 'POST') {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch {}
      ideManager.updateDiagnostics(payload.workspacePath, payload.diagnostics);
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/v1/ide/commands' && req.method === 'GET') {
      sendJson(res, 200, { commands: ideManager.getPendingCommands() });
      return true;
    }
  }

  // 3. All other /api/v1 routes require valid HMAC authorization
  const fullPath = req.url || (url.pathname + (url.search || ''));
  const auth = verifyRequest({
    headers: req.headers,
    method: req.method,
    path: fullPath,
    pathname: p,
    body,
    devicesFile
  });

  if (!auth.authenticated) {
    sendJson(res, 401, {
      error: auth.reason,
      code: auth.code
    });
    return true;
  }

  const snap = getSnapshot() || { projects: [] };

  // Machine info endpoint
  if (p === '/api/v1/machine' && req.method === 'GET') {
    const screen = getScreenStatus({ config });
    const mesh = getMeshNetworkStatus();
    sendJson(res, 200, {
      machineId: os.hostname(),
      machineName: os.hostname(),
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      uptime: Math.floor(os.uptime()),
      cpus: os.cpus()?.length || 1,
      version: '0.2.0',
      projectsCount: (snap.projects || []).length,
      activeProjectsCount: (snap.projects || []).filter((x) => !x.missing).length,
      scannedAt: snap.scannedAt || null,
      screen,
      mesh
    });
    return true;
  }

  // Projects list endpoint
  if (p === '/api/v1/projects' && req.method === 'GET') {
    const list = (snap.projects || []).map((x) => {
      const remote = x.remote || x.git?.remote || null;
      const identityKey = x.identityKey || computeProjectIdentity({
        remote,
        path: x.path,
        machineId: os.hostname()
      });
      return {
        id: x.id,
        identityKey,
        name: x.name,
        path: x.path,
        remote,
        group: x.group,
        client: x.client || null,
        health: x.health || 'ok',
        flags: (x.flags || []).map((f) => ({ level: f.level, code: f.code })),
        branch: x.git?.branch || null,
        dirtyCount: x.git?.dirty?.total || 0,
        ahead: x.git?.ahead || 0,
        behind: x.git?.behind || 0,
        lastCommit: x.git?.lastCommit || null,
        agents: x.agents || [],
        sessionsCount: x.agentSessions?.length || 0
      };
    });

    sendJson(res, 200, {
      scannedAt: snap.scannedAt || null,
      projects: list
    });
    return true;
  }

  // Single project detail endpoint
  const projMatch = p.match(/^\/api\/v1\/projects\/(.+)$/);
  if (projMatch && req.method === 'GET') {
    const rawProjectId = projMatch[1];
    const project = findProjectInSnapshot(snap, rawProjectId);
    if (!project) {
      sendJson(res, 404, { error: 'project not found', id: rawProjectId });
      return true;
    }
    const remote = project.remote || project.git?.remote || null;
    const identityKey = project.identityKey || computeProjectIdentity({
      remote,
      path: project.path,
      machineId: os.hostname()
    });
    sendJson(res, 200, { project: { ...project, identityKey } });
    return true;
  }

  // Full snapshot endpoint
  if (p === '/api/v1/snapshot' && req.method === 'GET') {
    sendJson(res, 200, snap);
    return true;
  }

  // Scan status endpoint
  if (p === '/api/v1/scan-status' && req.method === 'GET') {
    sendJson(res, 200, {
      ...getScanStatus(),
      scannedAt: snap.scannedAt || null,
      durationMs: snap.durationMs || 0
    });
    return true;
  }

  // Trigger rescan endpoint
  if (p === '/api/v1/rescan' && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const only = Array.isArray(payload.only) ? payload.only : null;
    await triggerRescan(only);
    sendJson(res, 200, { ok: true, scannedAt: getSnapshot()?.scannedAt });
    return true;
  }

  // Active Sessions list
  if (p === '/api/v1/sessions' && req.method === 'GET') {
    sendJson(res, 200, { sessions: sessionManager.listSessions() });
    return true;
  }

  // Start Agent Session
  if (p === '/api/v1/sessions/start' && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const { projectId, agent = 'claude', command, args = [] } = payload;
    if (!projectId) {
      sendJson(res, 400, { error: 'projectId is required' });
      return true;
    }
    const project = findProjectInSnapshot(snap, projectId);
    if (!project) {
      sendJson(res, 404, { error: `project ${projectId} not found in snapshot` });
      return true;
    }

    const execCmd = command || (agent === 'claude' ? 'claude' : agent === 'codex' ? 'codex' : 'agy');
    const session = sessionManager.startSession({
      projectId,
      projectPath: project.path,
      agent,
      command: execCmd,
      args
    });
    sendJson(res, 201, { session });
    return true;
  }

  // Single Session detail
  const sessionMatch = p.match(/^\/api\/v1\/sessions\/([\w.-]+)$/);
  if (sessionMatch && req.method === 'GET') {
    const sId = sessionMatch[1];
    const s = sessionManager.getSession(sId);
    if (!s) {
      sendJson(res, 404, { error: 'session not found', id: sId });
      return true;
    }
    sendJson(res, 200, { session: s });
    return true;
  }

  // Stop Session
  const stopMatch = p.match(/^\/api\/v1\/sessions\/([\w.-]+)\/stop$/);
  if (stopMatch && req.method === 'POST') {
    const sId = stopMatch[1];
    const result = sessionManager.stopSession(sId);
    sendJson(res, result.success ? 200 : 404, result);
    return true;
  }

  // Pending Approvals list
  if (p === '/api/v1/approvals' && req.method === 'GET') {
    sendJson(res, 200, { approvals: sessionManager.listPendingApprovals() });
    return true;
  }

  // Decide Approval
  const decideMatch = p.match(/^\/api\/v1\/approvals\/([\w.-]+)\/decide$/);
  if (decideMatch && req.method === 'POST') {
    const apprId = decideMatch[1];
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const { decision, reason } = payload;
    if (!['approve', 'reject'].includes(decision)) {
      sendJson(res, 400, { error: 'decision must be "approve" or "reject"' });
      return true;
    }
    const result = sessionManager.decideApproval({
      approvalId: apprId,
      decision,
      deviceId: auth.deviceId || null,
      reason
    });
    sendJson(res, result.success ? 200 : 400, result);
    return true;
  }

  // Audit Log endpoint
  if (p === '/api/v1/audit' && req.method === 'GET') {
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10)));
    const filterProj = url.searchParams.get('projectId') || null;
    const entries = readAuditLog({
      auditFile: auditFile || sessionManager.auditFile,
      limit,
      projectId: filterProj
    });
    sendJson(res, 200, { count: entries.length, audit: entries });
    return true;
  }

  // IDE Status
  if (p === '/api/v1/ide/status' && req.method === 'GET') {
    sendJson(res, 200, { ide: ideManager.getIdeStatus() });
    return true;
  }

  // IDE Diagnostics
  if (p === '/api/v1/ide/diagnostics' && req.method === 'GET') {
    const ws = url.searchParams.get('workspacePath') || null;
    sendJson(res, 200, { diagnostics: ideManager.getDiagnostics(ws) });
    return true;
  }

  // Open file in IDE
  if ((p === '/api/v1/ide/open-file' || p === '/api/v1/ide/open') && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const { projectId, file, line, col } = payload;
    const project = findProjectInSnapshot(snap, projectId);
    const projectPath = project ? project.path : (projectId && fs.existsSync(projectId) ? projectId : null);
    const targetPath = projectPath ? (file ? path.resolve(projectPath, file) : projectPath) : (file && fs.existsSync(file) ? file : null);

    const result = ideManager.openFile({ projectId, file, line, col });
    if (targetPath) {
      launchEditor(targetPath, {
        line,
        col,
        preferredEditor: config?.ide?.editor || config?.editor || null
      });
    }
    sendJson(res, 200, { ...result, opened: !!targetPath, path: targetPath });
    return true;
  }

  // Open diff in IDE
  if (p === '/api/v1/ide/open-diff' && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const { projectId, file, left, right } = payload;
    const result = ideManager.openDiff({ projectId, file, left, right });
    sendJson(res, 200, result);
    return true;
  }

  // Run task in project
  if (p === '/api/v1/ide/run-task' && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const { projectId, task = 'test', command = null, args = [] } = payload;
    if (!projectId) {
      sendJson(res, 400, { error: 'projectId is required' });
      return true;
    }
    const project = findProjectInSnapshot(snap, projectId);
    if (!project) {
      sendJson(res, 404, { error: `project ${projectId} not found` });
      return true;
    }

    try {
      const result = await ideManager.runTask({
        projectPath: project.path,
        task,
        command,
        args
      });
      sendJson(res, 200, { ok: true, result });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // Verification Run endpoint (Phase 5 Truth Engine)
  if (p === '/api/v1/verification/run' && req.method === 'POST') {
    let payload = {};
    try { payload = JSON.parse(body || '{}'); } catch {}
    const { projectId, commandId = null } = payload;
    if (!projectId) {
      sendJson(res, 400, { error: 'projectId is required' });
      return true;
    }
    const project = findProjectInSnapshot(snap, projectId);
    if (!project) {
      sendJson(res, 404, { error: `project ${projectId} not found` });
      return true;
    }

    const recentSession = (project.sessions && project.sessions[0]) || (project.agentSessions && project.agentSessions[0]) || null;
    try {
      const result = await verificationRunner.runVerification({
        project,
        commandId,
        session: recentSession,
        deviceId: auth.deviceId || null
      });
      const history = verificationRunner.getHistory(projectId);
      const trend = formatVerificationTrend(history);
      sendJson(res, 200, { ok: true, result, flags: result.flags, trend });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  // Verification History & Trends endpoint
  const verifHistMatch = p.match(/^\/api\/v1\/verification\/history\/(.+)$/);
  if (verifHistMatch && req.method === 'GET') {
    const projId = decodeURIComponent(verifHistMatch[1]);
    const history = verificationRunner.getHistory(projId);
    const trend = formatVerificationTrend(history);
    sendJson(res, 200, { projectId: projId, history, trend });
    return true;
  }

  // Remote Screen status endpoint (Phase 6 RustDesk Integration)
  if (p === '/api/v1/screen/status' && req.method === 'GET') {
    ensureRustDeskRunning();
    const screen = getScreenStatus({ config });
    sendJson(res, 200, { ok: true, screen });
    return true;
  }

  sendJson(res, 404, { error: 'not found', path: p });
  return true;
}
