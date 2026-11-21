import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { initiatePairing, resetPairingRateLimit } from '../agent/pairing.mjs';
import { handleV1Route } from '../agent/endpoints.mjs';
import { VerificationRunner } from '../agent/verification.mjs';
import { clientSignRequest, CockpitClient } from '../mobile/src/services/client-core.mjs';
import {
  pairMachine,
  fetchMachineInfo,
  fetchProjects,
  fetchProjectDetail,
  runVerification,
  fetchVerificationHistory,
  fetchScreenStatus
} from '../mobile/src/services/api.ts';

test('clientSignRequest creates valid HMAC headers that pass server verification', async () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-mobile-test-'));
  const devicesFile = path.join(tmpDir, 'devices.json');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    let reqBody = '';
    req.on('data', (c) => { reqBody += c; });
    req.on('end', async () => {
      await handleV1Route({
        req,
        res,
        url,
        body: reqBody,
        devicesFile,
        getSnapshot: () => ({
          scannedAt: '2026-11-21T14:00:00Z',
          projects: [
            { id: 'sigmap', name: 'SigMap', health: 'ok' },
            { id: 'techcast-studio', name: 'TechCast', health: 'attention' }
          ]
        })
      });
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const client = new CockpitClient({ host: '127.0.0.1', port, deviceId: 'pixel-7', deviceName: 'Pixel 7' });

    // Step 1: Host initiates pairing
    const session = initiatePairing({ host: '127.0.0.1', port });

    // Step 2: Client pairs with one-time code
    const paired = await client.pair(session.code);
    assert.equal(paired.success, true);
    assert.ok(client.deviceSecret);

    // Step 3: Client fetches machine info
    const machine = await client.getMachine();
    assert.ok(machine.hostname);
    assert.equal(machine.projectsCount, 2);

    // Step 4: Client fetches projects
    const projects = await client.getProjects();
    assert.equal(projects.length, 2);
    assert.equal(projects[0].id, 'sigmap');

    // Step 5: Client fetches single project
    const proj = await client.getProject('sigmap');
    assert.equal(proj.id, 'sigmap');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mobile/src/services/api.ts WebCrypto client pairs and queries server', async () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-mobile-api-test-'));
  const devicesFile = path.join(tmpDir, 'devices.json');
  const verificationFile = path.join(tmpDir, 'verification.jsonl');
  const verificationRunner = new VerificationRunner({ verificationFile });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    let reqBody = '';
    req.on('data', (c) => { reqBody += c; });
    req.on('end', async () => {
      await handleV1Route({
        req,
        res,
        url,
        body: reqBody,
        devicesFile,
        verificationRunner,
        getSnapshot: () => ({
          scannedAt: '2026-11-21T14:30:00Z',
          projects: [
            {
              id: 'cockpit',
              name: 'Cockpit',
              path: tmpDir,
              health: 'ok',
              branch: 'main',
              safeCommands: [
                { id: 'unit-test', name: 'Unit Test', command: 'node -e "console.log(\'✔ pass\');"' }
              ]
            }
          ]
        })
      });
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const session = initiatePairing({ host: '127.0.0.1', port });

    // 1. Pair via api.ts
    const machine = await pairMachine({
      host: '127.0.0.1',
      port,
      code: session.code,
      deviceName: 'Pixel 9 Pro'
    });
    assert.ok(machine.deviceId);
    assert.ok(machine.deviceSecret);
    assert.ok(machine.fingerprint);

    // 2. Fetch machine info
    const info = await fetchMachineInfo(machine);
    assert.ok(info.hostname);
    assert.equal(info.projectsCount, 1);

    // 3. Fetch projects list
    const projects = await fetchProjects(machine);
    assert.equal(projects.length, 1);
    assert.equal(projects[0].name, 'Cockpit');

    // 4. Fetch project detail
    const detail = await fetchProjectDetail(machine, 'cockpit');
    assert.equal(detail.id, 'cockpit');
    assert.equal(detail.health, 'ok');

    // 5. Run verification (Phase 5 Truth Engine)
    const verif = await runVerification(machine, 'cockpit', 'unit-test');
    assert.equal(verif.ok, true);
    assert.equal(verif.result.success, true);
    assert.equal(verif.result.status, 'verified');
    assert.ok(verif.result.durationMs >= 0);

    // 6. Fetch verification history & trends
    const hist = await fetchVerificationHistory(machine, 'cockpit');
    assert.equal(hist.projectId, 'cockpit');
    assert.equal(hist.history.length, 1);
    assert.equal(hist.history[0].success, true);
    assert.equal(hist.trend.lastRunSuccess, true);

    // 7. Fetch remote screen status (Phase 6 RustDesk Integration)
    const screen = await fetchScreenStatus(machine);
    assert.ok(screen.downloadUri);
    assert.ok(screen.marketUri);
    assert.ok(screen.setupDoc);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
