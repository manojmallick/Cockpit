# 6-1: Remote Screen (RustDesk Integration)

Goal:            Integrate RustDesk for one-tap remote screen access to any chosen Mac from the phone, without building custom video streaming.
Done when:       
  - `agent/screen.mjs` detects local RustDesk installation, resolves machine ID from standard config paths (or `config.json`), and generates `rustdesk://` deep-links.
  - `GET /api/v1/screen/status` endpoint exposes installation state, RustDesk ID, LAN IP, and deep link URI.
  - `docs/screen-setup.md` provides complete setup guide for macOS permissions (Accessibility, Screen Recording, Input Monitoring) and unattended access across fleet machines (Air, Pro, Mac mini).
  - Mobile client (`mobile/src/screens/DashboardScreen.tsx` and `mobile/src/screens/ProjectDetailScreen.tsx`) adds a one-tap "🖥 Remote Screen" button invoking `Linking.openURL(screenUri)` with graceful fallback to download links.
  - Unit tests verify screen detection, config parsing, deep link generation, and API endpoints.
Touches:         `agent/screen.mjs` (new), `agent/endpoints.mjs`, `server.mjs`, `docs/screen-setup.md` (new), `mobile/src/types.ts`, `mobile/src/services/api.ts`, `mobile/src/screens/DashboardScreen.tsx`, `mobile/App.tsx`, `test/screen-bridge.test.mjs` (new).
Not touching:    Zero runtime dependencies invariant in Cockpit core. Production repos untouched directly.
Design:          
  - Host Detection:
    - Checks macOS `/Applications/RustDesk.app`.
    - Reads RustDesk config to parse `id = "..."` from:
      - `~/Library/Preferences/com.carriez.rustdesk/RustDesk.toml`
      - `~/Library/Application Support/RustDesk/config/RustDesk2.toml`
      - `/Library/Preferences/com.carriez.rustdesk/RustDesk.toml`
    - Supports optional override in `config.json` (`machine.rustdeskId`).
  - Deep Linking:
    - Scheme: `rustdesk://<id>` (or `rustdesk://<lan-ip>`).
    - Fallback: Play Store / App Store link if URI scheme handler is not registered.
  - Security:
    - HMAC-SHA256 authenticated endpoints.
    - Read-only detection on host machine; no arbitrary process spawning or network interception.
Steps:           
  1. Author `docs/screen-setup.md` documenting macOS permissions and unattended configuration.
  2. Author `agent/screen.mjs` with zero runtime dependencies.
  3. Author `test/screen-bridge.test.mjs` verifying config detection, ID parsing, and URI generation.
  4. Register `GET /api/v1/screen/status` in `agent/endpoints.mjs` and wire in `server.mjs`.
  5. Update mobile types (`mobile/src/types.ts`), API service (`mobile/src/services/api.ts`), Dashboard, and App.
  6. Verify full test suite across the repository and commit with git author Manoj Mallick.
Tests:           `node --test test/screen-bridge.test.mjs` and `node --test test/*.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
