import test from 'node:test';
import assert from 'node:assert/strict';
import { isTailscaleIp, getMeshNetworkStatus } from '../agent/mesh.mjs';
import { formatPairingCard } from '../agent/qr.mjs';

test('isTailscaleIp correctly identifies CGNAT 100.64.0.0/10 address range', () => {
  // Valid Tailscale IPs (100.64.0.0 - 100.127.255.255)
  assert.equal(isTailscaleIp('100.64.0.1'), true);
  assert.equal(isTailscaleIp('100.85.12.34'), true);
  assert.equal(isTailscaleIp('100.127.255.254'), true);
  assert.equal(isTailscaleIp('100.100.100.100'), true);

  // Invalid / non-Tailscale IPs
  assert.equal(isTailscaleIp('192.168.1.15'), false);
  assert.equal(isTailscaleIp('10.0.0.5'), false);
  assert.equal(isTailscaleIp('127.0.0.1'), false);
  assert.equal(isTailscaleIp('100.63.255.255'), false); // Below range
  assert.equal(isTailscaleIp('100.128.0.1'), false); // Above range
  assert.equal(isTailscaleIp('not-an-ip'), false);
  assert.equal(isTailscaleIp(null), false);
});

test('getMeshNetworkStatus returns structured mesh status', () => {
  const status = getMeshNetworkStatus();
  assert.ok(typeof status.active === 'boolean');
  assert.ok(status.provider === null || status.provider === 'tailscale');
  assert.ok(Array.isArray(status.interfaces));
});

test('formatPairingCard formats card with and without Tailscale mesh IP', () => {
  const basicCard = formatPairingCard({
    host: '192.168.1.15',
    port: 4317,
    code: 'A1B2-C3D4',
    fingerprint: 'abcdef0123456789',
    expiresAt: Date.now() + 60000,
    qrPayload: 'cockpit://pair?host=192.168.1.15'
  });
  assert.ok(basicCard.includes('192.168.1.15:4317'));
  assert.ok(basicCard.includes('A1B2-C3D4'));
  assert.equal(basicCard.includes('Tailscale Mesh'), false);

  const meshCard = formatPairingCard({
    host: '192.168.1.15',
    port: 4317,
    code: 'A1B2-C3D4',
    fingerprint: 'abcdef0123456789',
    expiresAt: Date.now() + 60000,
    qrPayload: 'cockpit://pair?host=192.168.1.15',
    tailscaleIp: '100.85.12.34'
  });
  assert.ok(meshCard.includes('192.168.1.15:4317'));
  assert.ok(meshCard.includes('Tailscale Mesh:  100.85.12.34:4317'));
  assert.ok(meshCard.includes('A1B2-C3D4'));
});
