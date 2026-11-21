# 1-2: Server network refactor, agent mode, and authenticated phone endpoints

Goal:            Refactor `server.mjs` to separate core API logic from network handling, support `--agent` mode for LAN binding, and expose HMAC-authenticated read-only mobile endpoints.
Done when:       `node --test test/server-agent-endpoints.test.mjs` passes all tests (pairing endpoint, HMAC-protected machine/projects/snapshot endpoints, rejection of unauthenticated external calls, and preservation of 127.0.0.1 browser CSRF protection).
Touches:         `server.mjs`, `agent/endpoints.mjs` (new), `test/server-agent-endpoints.test.mjs` (new), `docs/plans/1-2-server-network-endpoints.md`
Not touching:    Project repository files, tracked directories, client UI
Design:          
  - `agent/endpoints.mjs`:
    - Handlers for `/api/v1/*`:
      - `POST /api/v1/pair`: accepts `{ code, deviceId, deviceName }`, runs `completePairing`, returns `{ deviceId, deviceSecret, fingerprint, machineName }`.
      - `GET /api/v1/machine`: machine hostname, platform, arch, cpu count, uptime, project counts, version.
      - `GET /api/v1/projects`: returns list of projects with health, flags, uncommitted counts, recent agents.
      - `GET /api/v1/projects/:id`: returns single project snapshot with recent agent sessions and safe-commands.
      - `GET /api/v1/snapshot`: returns full snapshot.
      - `GET /api/v1/scan-status`: returns scan status (last scanned, duration, isScanning).
      - `POST /api/v1/rescan`: runs `rescan` with `{ only }`.
  - In `server.mjs`:
    - Mode checks:
      - Default: binds `127.0.0.1`.
      - `--agent` or `COCKPIT_AGENT=1`: binds `0.0.0.0` to permit paired LAN access.
      - CLI flags: `--pair` (initiates pairing session and displays code), `--devices` (lists paired devices), `--revoke <id>` (revokes device).
    - Request routing & security:
      - Requests to `/api/v1/*`:
        - If `/api/v1/pair`: routed to pairing handler.
        - Other `/api/v1/*`: verified with `verifyRequest`. If not authenticated, sends 401 with `{ error, code }`.
      - Requests from external IP to `/` or `/api/*` (browser UI): rejected if not localhost or paired.
Security:        Hard Rule 3 (Nothing listens beyond 127.0.0.1 without pairing/agent mode). Hard Rule 4 (View-only default; state-changing requests gated). No secrets in responses.
Steps:           
  1. Write tests in `test/server-agent-endpoints.test.mjs`.
  2. Implement `agent/endpoints.mjs`.
  3. Refactor `server.mjs` to integrate agent mode, CLI flags, and route `/api/v1/*`.
  4. Run tests and verify.
Tests:           `node --test test/server-agent-endpoints.test.mjs`
Rollback:        `git revert`
Open questions:  None
