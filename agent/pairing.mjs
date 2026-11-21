// agent/pairing.mjs: Cryptographic device pairing protocol for Cockpit machine agent.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

let activePairing = null;
let failedAttempts = 0;
let lockoutUntil = 0;

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

export function resetPairingRateLimit() {
  failedAttempts = 0;
  lockoutUntil = 0;
  activePairing = null;
}

export function getMachineFingerprint() {
  const seed = `${os.hostname()}:${os.platform()}:${os.arch()}:${os.cpus()?.length || 1}`;
  return crypto.createHash('sha256').update(seed).digest('hex');
}

/**
 * Initiates a new one-time pairing session.
 */
export function initiatePairing({ host = '127.0.0.1', port = 4317, ttlMs = 3600000, pairingFile = null } = {}) {
  failedAttempts = 0;
  lockoutUntil = 0;
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const fingerprint = getMachineFingerprint();
  const expiresAt = Date.now() + ttlMs;

  activePairing = {
    code,
    expiresAt,
    fingerprint,
    host,
    port
  };

  if (pairingFile) {
    try {
      const dir = path.dirname(pairingFile);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(pairingFile, JSON.stringify(activePairing, null, 2), 'utf8');
    } catch {}
  }

  const qrPayload = `cockpit://pair?host=${encodeURIComponent(host)}&port=${port}&code=${code}&fp=${fingerprint.slice(0, 12)}`;

  return {
    code,
    expiresAt,
    fingerprint,
    host,
    port,
    qrPayload
  };
}

/**
 * Completes pairing with a mobile device using the one-time code.
 */
export function completePairing({ code, deviceId, deviceName, devicesFile, pairingFile = null }) {
  const now = Date.now();

  if (lockoutUntil > now) {
    return {
      success: false,
      rateLimited: true,
      reason: `Too many failed attempts. Locked out for ${Math.ceil((lockoutUntil - now) / 1000)}s`
    };
  }

  // Load from pairingFile if provided, ensuring in-sync state with any active or new CLI pairing session
  if (pairingFile && fs.existsSync(pairingFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(pairingFile, 'utf8'));
      if (saved && saved.expiresAt >= now) {
        if (!activePairing || saved.expiresAt > activePairing.expiresAt || saved.code !== activePairing.code) {
          activePairing = saved;
        }
      }
    } catch {}
  }

  if (!activePairing || activePairing.expiresAt < now) {
    return { success: false, reason: 'Pairing session expired or not initiated' };
  }

  const cleanInput = String(code || '').trim().toUpperCase();
  const targetCode = String(activePairing.code || '').toUpperCase();

  const isMatch = cleanInput.length === targetCode.length &&
    crypto.timingSafeEqual(Buffer.from(cleanInput), Buffer.from(targetCode));

  if (!isMatch) {
    failedAttempts++;
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      lockoutUntil = now + LOCKOUT_MS;
      return { success: false, rateLimited: true, reason: 'Max pairing attempts exceeded' };
    }
    return { success: false, reason: 'Invalid pairing code' };
  }

  // Pairing successful: clear session & rate limit counter
  activePairing = null;
  if (pairingFile && fs.existsSync(pairingFile)) {
    try { fs.unlinkSync(pairingFile); } catch {}
  }
  failedAttempts = 0;
  lockoutUntil = 0;

  // Generate 256-bit device secret key
  const deviceSecret = crypto.randomBytes(32).toString('hex');
  const keyHash = crypto.createHash('sha256').update(deviceSecret).digest('hex');

  const dir = path.dirname(devicesFile);
  fs.mkdirSync(dir, { recursive: true });

  let data = { version: 1, devices: [] };
  if (fs.existsSync(devicesFile)) {
    try { data = JSON.parse(fs.readFileSync(devicesFile, 'utf8')); } catch {}
  }
  data.devices = Array.isArray(data.devices) ? data.devices : [];

  // Remove previous entry with same deviceId if present
  data.devices = data.devices.filter((d) => d.id !== deviceId);

  data.devices.push({
    id: deviceId,
    name: String(deviceName || 'Mobile Device').slice(0, 60),
    keyHash,
    pairedAt: new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    revoked: false
  });

  const tmpFile = `${devicesFile}.tmp.${Date.now()}`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2));
  fs.renameSync(tmpFile, devicesFile);

  return {
    success: true,
    deviceId,
    deviceSecret,
    fingerprint: getMachineFingerprint(),
    machineName: os.hostname()
  };
}

/**
 * Revokes an existing paired device immediately.
 */
export function revokeDevice({ deviceId, devicesFile }) {
  if (!fs.existsSync(devicesFile)) return { revoked: false, error: 'No devices file found' };

  let data = null;
  try { data = JSON.parse(fs.readFileSync(devicesFile, 'utf8')); } catch { return { revoked: false }; }

  const device = (data.devices || []).find((d) => d.id === deviceId);
  if (!device) return { revoked: false, error: 'Device not found' };

  device.revoked = true;
  device.revokedAt = new Date().toISOString();

  const tmpFile = `${devicesFile}.tmp.${Date.now()}`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2));
  fs.renameSync(tmpFile, devicesFile);

  return { revoked: true, deviceId };
}

/**
 * Lists registered paired devices (without secrets or hashes).
 */
export function listDevices({ devicesFile }) {
  if (!fs.existsSync(devicesFile)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(devicesFile, 'utf8'));
    return (data.devices || []).map((d) => ({
      id: d.id,
      name: d.name,
      pairedAt: d.pairedAt,
      lastSeenAt: d.lastSeenAt,
      revoked: !!d.revoked
    }));
  } catch {
    return [];
  }
}
