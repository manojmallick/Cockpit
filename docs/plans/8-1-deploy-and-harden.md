# 8-1: Deploy and Harden (Background Service, Backups & Security Review)

Goal:            Make Project Cockpit reboot-proof as a 24/7 background service across machines (launchd on macOS, Task Scheduler on Windows, systemd on Linux), provide automated versioned backups of critical configurations and audit logs, and document a comprehensive security review.
Done when:       
  - `service/com.cockpit.agent.plist` provides a complete macOS `launchd` service definition with `KeepAlive` and `RunAtLoad`.
  - `service/cockpit.service` provides a `systemd` unit file for Linux / headless hosts.
  - `scripts/install-service.sh` and `scripts/install-service.ps1` automate service installation, log configuration, and status checking.
  - `agent/backup.mjs` creates timestamped backups of `config.json`, `data/context/*.md`, `data/audit.jsonl`, and `data/devices.json` with configurable retention pruning.
  - `server.mjs --backup` runs a clean backup from the command line.
  - `docs/service-deployment.md` documents installation, verification, reboot-resilience, and Mac mini always-on hub setup.
  - `docs/security-review.md` documents a complete security audit checklist (auth, replay window, rate limits, CSRF, policy gates, and barred release pipelines).
  - Unit tests in `test/backup-service.test.mjs` verify backup generation, file inclusion, and retention pruning.
Touches:         `service/` (new), `scripts/` (new), `agent/backup.mjs` (new), `server.mjs`, `docs/service-deployment.md` (new), `docs/security-review.md` (new), `test/backup-service.test.mjs` (new).
Not touching:    Zero runtime dependencies invariant in Cockpit core. Hard Rule 2 (read-only toward project repositories).
Design:          
  - Background Service (macOS launchd):
    - Placed in `~/Library/LaunchAgents/com.cockpit.agent.plist`.
    - Automatically started on user login.
    - `KeepAlive: true` automatically restarts agent if process terminates.
    - Redirects standard out and err to `~/Library/Logs/Cockpit/agent.log`.
  - Backup Engine:
    - Bundles critical state (`config.json`, `data/audit.jsonl`, `data/devices.json`, `data/context/*.md`) into a structured timestamped JSON/tar archive in `data/backups/`.
    - Prunes backups exceeding retention limit (default: 10 backups).
  - Security Review:
    - Checklist verifying all security invariants, HMAC-SHA256 verification, 60s replay protection, rate limiting, and destructive command policy rules.
Steps:           
  1. Author `docs/security-review.md` and `docs/service-deployment.md`.
  2. Create service definitions `service/com.cockpit.agent.plist` and `service/cockpit.service`.
  3. Create installer scripts `scripts/install-service.sh` and `scripts/install-service.ps1`.
  4. Implement `agent/backup.mjs` and wire `--backup` into `server.mjs`.
  5. Author `test/backup-service.test.mjs`.
  6. Verify full test suite across the repository and commit with git author Manoj Mallick.
Tests:           `node --test test/backup-service.test.mjs` and `node --test test/*.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
