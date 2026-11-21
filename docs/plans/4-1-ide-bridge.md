# 4-1: IDE Bridge & Remote Task Execution

Goal:            Build a VS Code / Antigravity compatible extension bridge that connects to Cockpit agent, enabling remote file/diff opening, diagnostics reporting, and mobile task execution ("run tests").
Done when:       
  - `extension/` package created with manifest (`package.json`) and extension entry point compatible with both VS Code and Google Antigravity.
  - Extension registers with local Cockpit agent (`POST /api/v1/ide/register`) and handles open file, open diff, diagnostics, and tasks.
  - `agent/ide-bridge.mjs` manages IDE connection status, commands dispatch, diagnostics aggregation, and task execution with squeezed output formatting for mobile.
  - Server exposes endpoints:
    - `POST /api/v1/ide/register`
    - `GET /api/v1/ide/status`
    - `POST /api/v1/ide/open-file`
    - `POST /api/v1/ide/open-diff`
    - `GET /api/v1/ide/diagnostics`
    - `POST /api/v1/ide/run-task`
  - Mobile client (`mobile/`) adds:
    - IDE connection indicator.
    - "Run Tests" action button on project detail screen.
    - Squeezed task output viewer showing real test output.
    - Diagnostics display (errors/warnings).
  - Unit tests verify IDE registration, command routing, safe task execution, squeezed formatting, and mobile endpoints.
Touches:         `extension/*` (new package), `agent/ide-bridge.mjs` (new), `agent/endpoints.mjs`, `server.mjs`, `mobile/src/types.ts`, `mobile/src/services/api.ts`, `mobile/src/screens/ProjectDetailScreen.tsx`, `test/ide-bridge.test.mjs` (new).
Not touching:    Zero runtime dependencies invariant in Cockpit core. Production git repositories untouched directly (Hard Rule 2). Window automation for Codex (Codex remains managed terminal session).
Design:          
  - Protocol:
    - Extension connects to Cockpit agent at `http://127.0.0.1:4317/api/v1/ide/register`.
    - Bi-directional command exchange or agent command queue for IDE commands.
  - Squeezed Task Output:
    - Truncates verbose build spam, strips ANSI color codes, preserves failure traces and summary lines (e.g. `✔ 32 passed`).
  - Safe Task Runner:
    - Enforces safe-commands allowlist (`npm test`, `cargo test`, `pytest`) matching Phase 0/5 rules.
Security:        IDE commands and task execution authenticated via HMAC-SHA256 from mobile devices. Local extension registration restricted to loopback (`127.0.0.1`).
Steps:           
  1. Write tests in `test/ide-bridge.test.mjs` for registration, task execution, output squeezing, and endpoint routing.
  2. Implement `agent/ide-bridge.mjs`.
  3. Create `extension/` package with VS Code / Antigravity manifest and client bridge.
  4. Integrate IDE routes in `agent/endpoints.mjs` and `server.mjs`.
  5. Update mobile types, API services, and `ProjectDetailScreen.tsx`.
  6. Verify test suite and test runner output.
Tests:           `node --test test/ide-bridge.test.mjs` and `node --test test/*.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
