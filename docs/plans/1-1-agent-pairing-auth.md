# 1-1: Machine agent pairing protocol and HMAC authentication layer

Goal:            Implement secure pairing and HMAC-SHA256 request authentication for project cockpit, storing hashed device keys with rate-limiting, replay protection, and instant revocation.
Done when:       `node --test test/pairing-auth.test.mjs` passes all tests (pairing code generation, rate-limiting, device registration with hashed keys, HMAC request signing/verification, replay window rejection, and revocation).
Touches:         `agent/pairing.mjs` (new), `agent/auth.mjs` (new), `test/pairing-auth.test.mjs` (new)
Not touching:    `server.mjs` (wired in Task 1-2), client UI
Design:          
  - `agent/pairing.mjs`:
    - `initiatePairing({ host, port, ttlMs = 300000 })`: Generates 8-char high-entropy pairing code, machine fingerprint, expiration timestamp, and terminal QR string.
    - `completePairing({ code, deviceId, deviceName, devicesFile })`: Rate-limits verification attempts (max 5 failed attempts per 15 min window). Compares code with timing-safe comparison. Generates 256-bit device secret key, stores SHA-256 hash in `data/devices.json`, returns `{ deviceId, deviceSecret, fingerprint }`.
    - `revokeDevice({ deviceId, devicesFile })`: Revokes a device; cut-off is immediate.
    - `listDevices({ devicesFile })`: Returns list of paired devices with names, dates, and active status (keys never returned).
  - `agent/auth.mjs`:
    - `signRequest({ deviceId, deviceSecret, method, path, body, timestamp })`: Helper used by client/agent tests to create headers.
    - `verifyRequest({ headers, method, path, body, devicesFile, windowMs = 60000 })`:
      - Checks `x-cockpit-device`, `x-cockpit-timestamp`, `x-cockpit-signature`.
      - Validates timestamp is within `windowMs` (replay defense).
      - Tracks seen signatures within the window to prevent replay.
      - Resolves device by ID; verifies hashed key and timing-safe HMAC match.
Security:        Zero runtime dependencies. Timing-safe comparisons (`crypto.timingSafeEqual`). Keys hashed with SHA-256 in `data/devices.json`. No secrets logged or printed in plaintext.
Steps:           
  1. Write comprehensive tests in `test/pairing-auth.test.mjs`.
  2. Implement `agent/pairing.mjs`.
  3. Implement `agent/auth.mjs`.
  4. Run unit tests and verify.
Tests:           `node --test test/pairing-auth.test.mjs`
Rollback:        `git revert`
Open questions:  None
