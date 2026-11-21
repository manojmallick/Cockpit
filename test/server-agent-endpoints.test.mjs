import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { initiatePairing, resetPairingRateLimit } from '../agent/pairing.mjs';
import { signRequest } from '../agent/auth.mjs';
import { handleV1Route } from '../agent/endpoints.mjs';
import { VerificationRunner } from '../agent/verification.mjs';

function request(server, { method = 'GET', path: reqPath = '/', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const req = http.request({
      host: '127.0.0.1',
      port: addr.port,
      method,
      path: reqPath,
      headers: {
        'content-type': 'application/json',
        ...headers
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body: json || data });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('API v1 phone endpoints lifecycle', async () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-server-test-'));
  const devicesFile = path.join(tmpDir, 'devices.json');
  const verificationRunner = new VerificationRunner({
    verificationFile: path.join(tmpDir, 'verification.jsonl'),
    auditFile: path.join(tmpDir, 'audit.jsonl')
  });

  const mockSnapshot = {
    scannedAt: new Date().toISOString(),
    durationMs: 120,
    staleDays: 30,
    projects: [
      {
        id: 'sigmap',
        name: 'SigMap',
        path: tmpDir,
        group: 'personal',
        health: 'ok',
        flags: [],
        safeCommands: [{ id: 'unit-tests', command: 'node -e "console.log(\'✔ verif tests passed\');"' }]
      },
      { id: 'techcast-studio', name: 'TechCast', path: tmpDir, group: 'personal', health: 'attention', flags: [{ code: 'secret-tracked' }] }
    ]
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    let reqBody = '';
    req.on('data', (c) => { reqBody += c; });
    req.on('end', async () => {
      const handled = await handleV1Route({
        req,
        res,
        url,
        body: reqBody,
        devicesFile,
        verificationRunner,
        getSnapshot: () => mockSnapshot,
        getScanStatus: () => ({ isScanning: false, lastScannedAt: mockSnapshot.scannedAt })
      });
      if (!handled) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    // 1. Unauthenticated request to /api/v1/machine must fail with 401
    const unauth = await request(server, { path: '/api/v1/machine' });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.body.code, 'MISSING_AUTH_HEADERS');

    // 2. Initiate pairing on host and pair mobile device
    const session = initiatePairing({ host: '127.0.0.1', port: server.address().port });
    const pairRes = await request(server, {
      method: 'POST',
      path: '/api/v1/pair',
      body: JSON.stringify({
        code: session.code,
        deviceId: 'phone-test-1',
        deviceName: 'Pixel 8'
      })
    });

    assert.equal(pairRes.status, 200);
    assert.equal(pairRes.body.deviceId, 'phone-test-1');
    assert.ok(pairRes.body.deviceSecret);
    const deviceSecret = pairRes.body.deviceSecret;

    // 3. Authenticated request to /api/v1/machine
    const machineHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/machine',
      body: '',
      timestamp: Date.now()
    });

    const machineRes = await request(server, {
      path: '/api/v1/machine',
      headers: machineHeaders
    });

    assert.equal(machineRes.status, 200);
    assert.ok(machineRes.body.hostname);
    assert.ok(machineRes.body.platform);
    assert.equal(machineRes.body.projectsCount, 2);
    assert.ok(machineRes.body.screen);

    // 4. Authenticated request to /api/v1/projects
    const projectsHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/projects',
      body: '',
      timestamp: Date.now()
    });

    const projectsRes = await request(server, {
      path: '/api/v1/projects',
      headers: projectsHeaders
    });

    assert.equal(projectsRes.status, 200);
    assert.equal(projectsRes.body.projects.length, 2);
    assert.equal(projectsRes.body.projects[0].id, 'sigmap');
    assert.ok(projectsRes.body.projects[0].identityKey, 'Project summary must include identityKey');

    // 5. Authenticated request to /api/v1/projects/sigmap
    const sigmapHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/projects/sigmap',
      body: '',
      timestamp: Date.now()
    });

    const sigmapRes = await request(server, {
      path: '/api/v1/projects/sigmap',
      headers: sigmapHeaders
    });

    assert.equal(sigmapRes.status, 200);
    assert.equal(sigmapRes.body.project.id, 'sigmap');

    // 6. Non-existent project
    const missingHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/projects/nonexistent',
      body: '',
      timestamp: Date.now()
    });

    const missingRes = await request(server, {
      path: '/api/v1/projects/nonexistent',
      headers: missingHeaders
    });

    assert.equal(missingRes.status, 404);

    // 7. Sessions list endpoint
    const sessionsHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/sessions',
      body: '',
      timestamp: Date.now()
    });
    const sessionsRes = await request(server, { path: '/api/v1/sessions', headers: sessionsHeaders });
    assert.equal(sessionsRes.status, 200);
    assert.ok(Array.isArray(sessionsRes.body.sessions));

    // 8. Approvals list endpoint
    const approvalsHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/approvals',
      body: '',
      timestamp: Date.now()
    });
    const approvalsRes = await request(server, { path: '/api/v1/approvals', headers: approvalsHeaders });
    assert.equal(approvalsRes.status, 200);
    assert.ok(Array.isArray(approvalsRes.body.approvals));

    // 9. Audit log endpoint
    const auditHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/audit',
      body: '',
      timestamp: Date.now()
    });
    const auditRes = await request(server, { path: '/api/v1/audit', headers: auditHeaders });
    assert.equal(auditRes.status, 200);
    assert.ok(Array.isArray(auditRes.body.audit));

    // 9b. Audit log endpoint with query params signed by client
    const auditQueryHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/audit?limit=25',
      body: '',
      timestamp: Date.now()
    });
    const auditQueryRes = await request(server, { path: '/api/v1/audit?limit=25', headers: auditQueryHeaders });
    assert.equal(auditQueryRes.status, 200);
    assert.ok(Array.isArray(auditQueryRes.body.audit));

    // 10. IDE extension loopback registration
    const ideRegRes = await request(server, {
      method: 'POST',
      path: '/api/v1/ide/register',
      headers: {
        'content-type': 'application/json',
        'x-cockpit-source': 'ide-extension'
      },
      body: JSON.stringify({
        name: 'Antigravity IDE',
        version: '2.0.0',
        workspaceFolders: [tmpDir]
      })
    });
    assert.equal(ideRegRes.status, 200);
    assert.equal(ideRegRes.body.session.name, 'Antigravity IDE');

    // 11. Authenticated query of IDE status
    const ideStatusHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/ide/status',
      body: '',
      timestamp: Date.now()
    });
    const ideStatusRes = await request(server, { path: '/api/v1/ide/status', headers: ideStatusHeaders });
    assert.equal(ideStatusRes.status, 200);
    assert.equal(ideStatusRes.body.ide.connected, true);
    assert.equal(ideStatusRes.body.ide.name, 'Antigravity IDE');

    // 12. Authenticated task execution (run-task)
    const runTaskBody = JSON.stringify({
      projectId: 'sigmap',
      task: 'test',
      command: 'node',
      args: ['-e', 'console.log("✔ all unit tests pass (14ms)");']
    });
    const runTaskHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'POST',
      path: '/api/v1/ide/run-task',
      body: runTaskBody,
      timestamp: Date.now()
    });
    const runTaskRes = await request(server, {
      method: 'POST',
      path: '/api/v1/ide/run-task',
      headers: runTaskHeaders,
      body: runTaskBody
    });
    assert.equal(runTaskRes.status, 200);
    assert.equal(runTaskRes.body.ok, true);
    assert.ok(runTaskRes.body.result.squeezedOutput.includes('✔ all unit tests pass'));

    // 13. Authenticated verification run
    const verifBody = JSON.stringify({ projectId: 'sigmap', commandId: 'unit-tests' });
    const verifHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'POST',
      path: '/api/v1/verification/run',
      body: verifBody,
      timestamp: Date.now()
    });
    const verifRes = await request(server, {
      method: 'POST',
      path: '/api/v1/verification/run',
      headers: verifHeaders,
      body: verifBody
    });
    assert.equal(verifRes.status, 200);
    assert.equal(verifRes.body.ok, true);
    assert.equal(verifRes.body.result.success, true);
    assert.ok(verifRes.body.result.squeezedOutput.includes('✔ verif tests passed'));

    // 14. Verification history query
    const histHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/verification/history/sigmap',
      body: '',
      timestamp: Date.now()
    });
    const histRes = await request(server, { path: '/api/v1/verification/history/sigmap', headers: histHeaders });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.history.length, 1);
    assert.equal(histRes.body.history[0].projectId, 'sigmap');

    // 15. Authenticated screen status query (Phase 6 Remote Screen)
    const screenHeaders = signRequest({
      deviceId: 'phone-test-1',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/screen/status',
      body: '',
      timestamp: Date.now()
    });
    const screenRes = await request(server, { path: '/api/v1/screen/status', headers: screenHeaders });
    assert.equal(screenRes.status, 200);
    assert.equal(screenRes.body.ok, true);
    assert.ok(screenRes.body.screen);
    assert.ok(screenRes.body.screen.downloadUri);
    assert.ok(screenRes.body.screen.setupDoc);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
