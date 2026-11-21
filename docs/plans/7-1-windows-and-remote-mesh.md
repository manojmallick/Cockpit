# 7-1: Windows Portability and Encrypted Remote Mesh Access (Tailscale)

Goal:            Enable Project Cockpit to run seamlessly on Windows (path normalization, process handling, shell differences) and connect from anywhere outside home Wi-Fi via an encrypted private mesh network (Tailscale) without opening router ports.
Done when:       
  - `agent/mesh.mjs` automatically detects Tailscale CGNAT IP addresses (`100.64.0.0/10`) and MagicDNS hostnames across platforms.
  - Pairing card (`server.mjs` and `agent/pairing.mjs`) presents Tailscale address alongside local LAN IP when active.
  - Windows portability implemented across agent core:
    - `agent/identity.mjs`: normalizes Windows drive letters and backslashes for cross-platform deterministic project identity.
    - `agent/sessions.mjs`: supports Windows process termination (`taskkill /pid ... /T /F`) for complete child process tree cleanup.
    - `agent-logs.mjs`: discovers agent logs in standard Windows locations (`%USERPROFILE%`, `%APPDATA%`, `%LOCALAPPDATA%`).
    - `safe-commands.mjs`: handles Windows binary extensions (`.exe`, `.cmd`, `.bat`).
  - `docs/tailscale-remote-access.md` documents encrypted zero-open-port remote setup for Android and fleet machines.
  - Unit tests verify Windows path handling, process termination, Tailscale detection, and API endpoints.
Touches:         `agent/mesh.mjs` (new), `agent/identity.mjs`, `agent/sessions.mjs`, `agent-logs.mjs`, `safe-commands.mjs`, `agent/endpoints.mjs`, `server.mjs`, `docs/tailscale-remote-access.md` (new), `test/windows-portability.test.mjs` (new), `test/mesh-network.test.mjs` (new).
Not touching:    Zero runtime dependencies invariant in Cockpit core. Hard Rule 2 (read-only toward project repositories).
Design:          
  - Mesh Network Discovery:
    - Tailscale uses the CGNAT IPv4 range `100.64.0.0/10` (`100.64.0.0` - `100.127.255.255`).
    - Inspects `os.networkInterfaces()` for interfaces named `tailscale*`, `utun*`, or matching IPv4 CGNAT range.
    - Exposes mesh status in `GET /api/v1/machine`: `{ active: boolean, ip: string | null, provider: 'tailscale' }`.
  - Windows Process Handling:
    - Uses `taskkill` with `/T` (tree) and `/F` (force) on `win32` platform to avoid orphaned child processes.
  - Windows Path Normalization:
    - Normalizes paths using forward slashes and lowercased drive letters (`c:/users/...`) before hashing in identity calculations.
Steps:           
  1. Author `docs/tailscale-remote-access.md` detailing encrypted private mesh configuration.
  2. Implement `agent/mesh.mjs` with Tailscale detection.
  3. Update `agent/identity.mjs`, `agent/sessions.mjs`, `agent-logs.mjs`, and `safe-commands.mjs` with Windows compatibility.
  4. Integrate mesh status into `agent/endpoints.mjs` and `server.mjs` pairing display.
  5. Author `test/windows-portability.test.mjs` and `test/mesh-network.test.mjs`.
  6. Verify full test suite across the repository and commit with git author Manoj Mallick.
Tests:           `node --test test/windows-portability.test.mjs test/mesh-network.test.mjs` and `node --test test/*.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
