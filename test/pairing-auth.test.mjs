import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  initiatePairing,
  completePairing,
  revokeDevice,
  listDevices,
  resetPairingRateLimit
} from '../agent/pairing.mjs';
import {
  signRequest,
  verifyRequest
} from '../agent/auth.mjs';

test('initiatePairing generates valid one-time code and machine fingerprint', () => {
  resetPairingRateLimit();
  const session = initiatePairing({ host: '192.168.1.50', port: 4317 });
  assert.ok(session.code);
  assert.equal(session.code.length, 8);
  assert.ok(session.fingerprint);
  assert.ok(session.expiresAt > Date.now());
  assert.ok(session.qrPayload.includes('192.168.1.50'));
  assert.ok(session.qrPayload.includes('4317'));
});

test('completePairing records hashed key and returns deviceSecret once', () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-pairing-'));
  const devicesFile = path.join(tmpDir, 'devices.json');

  try {
    const session = initiatePairing({ host: '192.168.1.50', port: 4317 });
    const result = completePairing({
      code: session.code,
      deviceId: 'android-phone-1',
      deviceName: 'Pixel 7',
      devicesFile
    });

    assert.equal(result.success, true);
    assert.equal(result.deviceId, 'android-phone-1');
    assert.ok(result.deviceSecret);
    assert.ok(result.deviceSecret.length >= 32);

    const saved = JSON.parse(fs.readFileSync(devicesFile, 'utf8'));
    assert.equal(saved.devices.length, 1);
    assert.equal(saved.devices[0].id, 'android-phone-1');
    assert.equal(saved.devices[0].name, 'Pixel 7');
    assert.ok(saved.devices[0].keyHash);
    // Ensure plaintext secret is NEVER stored in devices.json
    assert.notEqual(saved.devices[0].keyHash, result.deviceSecret);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('completePairing enforces rate-limiting on failed attempts', () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-pairing-rl-'));
  const devicesFile = path.join(tmpDir, 'devices.json');

  try {
    initiatePairing({ host: '192.168.1.50', port: 4317 });
    for (let i = 0; i < 5; i++) {
      const res = completePairing({
        code: 'WRONG123',
        deviceId: 'attacker',
        deviceName: 'Bad Device',
        devicesFile
      });
      assert.equal(res.success, false);
    }

    const locked = completePairing({
      code: 'WRONG123',
      deviceId: 'attacker',
      deviceName: 'Bad Device',
      devicesFile
    });
    assert.equal(locked.success, false);
    assert.ok(locked.rateLimited);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HMAC request signing and verification succeeds for valid requests', () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-auth-'));
  const devicesFile = path.join(tmpDir, 'devices.json');

  try {
    const session = initiatePairing({ host: '192.168.1.50', port: 4317 });
    const { deviceSecret } = completePairing({
      code: session.code,
      deviceId: 'phone-2',
      deviceName: 'Galaxy S24',
      devicesFile
    });

    const timestamp = Date.now();
    const headers = signRequest({
      deviceId: 'phone-2',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/projects',
      body: '',
      timestamp
    });

    const authResult = verifyRequest({
      headers,
      method: 'GET',
      path: '/api/v1/projects',
      body: '',
      devicesFile
    });

    assert.equal(authResult.authenticated, true);
    assert.equal(authResult.deviceId, 'phone-2');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HMAC verification rejects tampered requests or expired timestamps', () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-auth-tamper-'));
  const devicesFile = path.join(tmpDir, 'devices.json');

  try {
    const session = initiatePairing({ host: '192.168.1.50', port: 4317 });
    const { deviceSecret } = completePairing({
      code: session.code,
      deviceId: 'phone-3',
      deviceName: 'Pixel Tablet',
      devicesFile
    });

    // 1. Tampered body
    const headers = signRequest({
      deviceId: 'phone-3',
      deviceSecret,
      method: 'POST',
      path: '/api/v1/rescan',
      body: '{"only":["sigmap"]}',
      timestamp: Date.now()
    });

    const tampered = verifyRequest({
      headers,
      method: 'POST',
      path: '/api/v1/rescan',
      body: '{"only":["techcast-studio"]}',
      devicesFile
    });
    assert.equal(tampered.authenticated, false);

    // 2. Expired timestamp (> 60s)
    const oldHeaders = signRequest({
      deviceId: 'phone-3',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/machine',
      body: '',
      timestamp: Date.now() - 120000
    });

    const expired = verifyRequest({
      headers: oldHeaders,
      method: 'GET',
      path: '/api/v1/machine',
      body: '',
      devicesFile
    });
    assert.equal(expired.authenticated, false);
    assert.equal(expired.code, 'TIMESTAMP_EXPIRED');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('revoking a device cuts off authorization immediately', () => {
  resetPairingRateLimit();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-auth-revoke-'));
  const devicesFile = path.join(tmpDir, 'devices.json');

  try {
    const session = initiatePairing({ host: '192.168.1.50', port: 4317 });
    const { deviceSecret } = completePairing({
      code: session.code,
      deviceId: 'phone-revoke-me',
      deviceName: 'Old Phone',
      devicesFile
    });

    // Works before revocation
    const headers = signRequest({
      deviceId: 'phone-revoke-me',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/machine',
      body: '',
      timestamp: Date.now()
    });
    assert.equal(verifyRequest({ headers, method: 'GET', path: '/api/v1/machine', body: '', devicesFile }).authenticated, true);

    // Revoke device
    const revRes = revokeDevice({ deviceId: 'phone-revoke-me', devicesFile });
    assert.equal(revRes.revoked, true);

    // Fails immediately after revocation
    const newHeaders = signRequest({
      deviceId: 'phone-revoke-me',
      deviceSecret,
      method: 'GET',
      path: '/api/v1/machine',
      body: '',
      timestamp: Date.now() + 50
    });
    const afterRevoke = verifyRequest({ headers: newHeaders, method: 'GET', path: '/api/v1/machine', body: '', devicesFile });
    assert.equal(afterRevoke.authenticated, false);
    assert.equal(afterRevoke.code, 'DEVICE_REVOKED');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
