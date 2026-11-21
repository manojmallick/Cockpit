// agent/auth.mjs: HMAC request verification and replay protection for Cockpit machine agent.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import crypto from 'node:crypto';
import fs from 'node:fs';

const seenSignatures = new Map();

function cleanupSeenSignatures(now, windowMs) {
  for (const [sig, ts] of seenSignatures) {
    if (now - ts > windowMs) {
      seenSignatures.delete(sig);
    }
  }
}

/**
 * Signs an HTTP request with HMAC-SHA256 and generates required authentication headers.
 */
export function signRequest({
  deviceId,
  deviceSecret,
  method = 'GET',
  path: reqPath = '/',
  body = '',
  timestamp = Date.now()
}) {
  const ts = String(timestamp);
  const bodyHash = crypto.createHash('sha256').update(body || '').digest('hex');
  const canonical = `${String(method || 'GET').toUpperCase()}\n${reqPath}\n${ts}\n${bodyHash}`;
  const signature = crypto.createHmac('sha256', deviceSecret).update(canonical).digest('hex');

  return {
    'x-cockpit-device': deviceId,
    'x-cockpit-timestamp': ts,
    'x-cockpit-token': deviceSecret,
    'x-cockpit-signature': signature
  };
}

/**
 * Verifies an incoming HTTP request from a mobile device.
 */
export function verifyRequest({
  headers = {},
  method = 'GET',
  path: reqPath = '/',
  pathname = null,
  body = '',
  devicesFile,
  windowMs = 60000
}) {
  const getHeader = (k) => {
    const lk = k.toLowerCase();
    for (const [key, val] of Object.entries(headers)) {
      if (key.toLowerCase() === lk) return Array.isArray(val) ? val[0] : val;
    }
    return null;
  };

  const deviceId = getHeader('x-cockpit-device');
  const timestamp = getHeader('x-cockpit-timestamp');
  const signature = getHeader('x-cockpit-signature');
  const token = getHeader('x-cockpit-token');

  if (!deviceId || !timestamp || !signature || !token) {
    return {
      authenticated: false,
      code: 'MISSING_AUTH_HEADERS',
      reason: 'Missing required authentication headers (device, timestamp, token, signature)'
    };
  }

  const ts = Number(timestamp);
  const now = Date.now();
  if (isNaN(ts) || Math.abs(now - ts) > windowMs) {
    return {
      authenticated: false,
      code: 'TIMESTAMP_EXPIRED',
      reason: `Timestamp is outside the ${windowMs / 1000}s replay window`
    };
  }

  // Replay attack defense
  cleanupSeenSignatures(now, windowMs);
  if (seenSignatures.has(signature)) {
    return {
      authenticated: false,
      code: 'REPLAY_DETECTED',
      reason: 'Duplicate request signature detected within window'
    };
  }

  if (!fs.existsSync(devicesFile)) {
    return {
      authenticated: false,
      code: 'NO_DEVICES_CONFIGURED',
      reason: 'No paired devices found on this machine'
    };
  }

  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(devicesFile, 'utf8'));
  } catch {
    return {
      authenticated: false,
      code: 'DEVICES_READ_ERROR',
      reason: 'Could not parse devices configuration'
    };
  }

  const device = (data.devices || []).find((d) => d.id === deviceId);
  if (!device) {
    return {
      authenticated: false,
      code: 'DEVICE_NOT_FOUND',
      reason: 'Device not registered on this machine'
    };
  }

  if (device.revoked) {
    return {
      authenticated: false,
      code: 'DEVICE_REVOKED',
      reason: 'Device access has been revoked'
    };
  }

  // 1. Verify token hash against stored keyHash (constant-time)
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const storedHashBuf = Buffer.from(device.keyHash);
  const tokenHashBuf = Buffer.from(tokenHash);

  if (storedHashBuf.length !== tokenHashBuf.length || !crypto.timingSafeEqual(storedHashBuf, tokenHashBuf)) {
    return {
      authenticated: false,
      code: 'INVALID_CREDENTIALS',
      reason: 'Device key mismatch'
    };
  }

  // 2. Verify HMAC signature against canonical request
  const bodyHash = crypto.createHash('sha256').update(body || '').digest('hex');
  const sigBuf = Buffer.from(signature);

  // Accept signatures calculated against the full path (including query) or the pathname alone
  const candidatePaths = new Set();
  if (reqPath) candidatePaths.add(reqPath);
  if (pathname) candidatePaths.add(pathname);
  if (typeof reqPath === 'string' && reqPath.includes('?')) {
    candidatePaths.add(reqPath.split('?')[0]);
  }

  let isMatch = false;
  for (const candidate of candidatePaths) {
    const canonical = `${String(method || 'GET').toUpperCase()}\n${candidate}\n${timestamp}\n${bodyHash}`;
    const expectedSig = crypto.createHmac('sha256', token).update(canonical).digest('hex');
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
      isMatch = true;
      break;
    }
  }

  if (!isMatch) {
    return {
      authenticated: false,
      code: 'INVALID_SIGNATURE',
      reason: 'HMAC signature verification failed'
    };
  }

  // Signature valid and not replayed: record it in cache
  seenSignatures.set(signature, now);

  return {
    authenticated: true,
    deviceId,
    deviceName: device.name
  };
}
