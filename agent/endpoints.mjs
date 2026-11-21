// agent/endpoints.mjs: Mobile phone API routes (/api/v1/*) for Cockpit machine agent.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import os from 'node:os';
import { completePairing } from './pairing.mjs';
import { verifyRequest } from './auth.mjs';
import { computeProjectIdentity } from './identity.mjs';

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(payload)
  });
  res.end(payload);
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
  triggerRescan = async () => {}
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

    const result = completePairing({
      code,
      deviceId,
      deviceName,
      devicesFile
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

  // 2. All other /api/v1 routes require valid HMAC authorization
  const auth = verifyRequest({
    headers: req.headers,
    method: req.method,
    path: p,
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
      scannedAt: snap.scannedAt || null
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
  const projMatch = p.match(/^\/api\/v1\/projects\/([\w.-]+)$/);
  if (projMatch && req.method === 'GET') {
    const projectId = projMatch[1];
    const project = (snap.projects || []).find((x) => x.id === projectId);
    if (!project) {
      sendJson(res, 404, { error: 'project not found', id: projectId });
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

  sendJson(res, 404, { error: 'not found', path: p });
  return true;
}
