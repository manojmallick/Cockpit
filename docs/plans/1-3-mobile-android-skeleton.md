# 1-3: Mobile Android App Skeleton (Expo & TypeScript)

Goal:            Build the Android mobile app skeleton in `mobile/` with Expo & TypeScript, supporting machine pairing, HMAC request signing, and live multi-project status monitoring.
Done when:       `mobile/` directory contains complete Expo TypeScript app; unit tests in `test/mobile-client.test.mjs` verify client HMAC request signing, pairing client flow, and payload handling; app types typecheck.
Touches:         `mobile/*` (new package), `test/mobile-client.test.mjs` (new)
Not touching:    Cockpit core zero-dependency invariant (mobile is an isolated package in `mobile/`)
Design:          
  - Directory structure:
    ```
    mobile/
      package.json
      app.json
      tsconfig.json
      App.tsx
      src/
        types.ts
        services/
          api.ts
          signer.ts
          storage.ts
        screens/
          PairingScreen.tsx
          DashboardScreen.tsx
          ProjectDetailScreen.tsx
    ```
  - Client HMAC Signer (`mobile/src/services/signer.ts`):
    - Implements WebCrypto / Node-compatible HMAC-SHA256 signing matching `agent/auth.mjs`.
    - Generates headers: `x-cockpit-device`, `x-cockpit-timestamp`, `x-cockpit-token`, `x-cockpit-signature`.
  - API Client (`mobile/src/services/api.ts`):
    - `pairMachine({ host, port, code, deviceName })`: calls `POST /api/v1/pair`.
    - `getMachineInfo()`: calls `GET /api/v1/machine`.
    - `getProjects()`: calls `GET /api/v1/projects`.
    - `getProject(id)`: calls `GET /api/v1/projects/:id`.
  - Screens:
    - `PairingScreen`: Allows entering host + one-time code or scanning QR.
    - `DashboardScreen`: Lists connected machines, active projects grouped by health (`attention`, `watch`, `ok`), uncommitted badges, and agent session chips.
    - `ProjectDetailScreen`: Full project view with git branch, flags with evidence, recent commits, and agent sessions.
Security:        Device secret keys stored in secure local storage. All requests signed with HMAC-SHA256 within 60s replay window. View-only mode enforced.
Steps:           
  1. Write tests in `test/mobile-client.test.mjs` verifying client signing and communication with `server.mjs`.
  2. Implement client signer and API service.
  3. Author mobile package configuration (`package.json`, `app.json`, `tsconfig.json`).
  4. Implement UI screens and navigation in `mobile/src/`.
  5. Run tests to verify end-to-end client compatibility.
Tests:           `node --test test/mobile-client.test.mjs`
Rollback:        `git revert`
Open questions:  None
