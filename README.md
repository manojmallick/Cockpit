# Project Cockpit

**Local-first engineering cockpit for your projects, multi-machine fleet, and AI coding agents.**  
Read-only toward project repositories. Zero runtime dependencies in core and agent. Node 20+. Plain ESM JavaScript.

---

## 🌟 Highlights & Capabilities

- **Zero Runtime Dependencies**: Agent and core server use native Node.js built-ins (`node:crypto`, `node:http`, `node:fs`, `node:child_process`).
- **Cryptographic Mobile Pairing**: HMAC-SHA256 authenticated REST API with 60-second replay window protection, constant-time comparisons, and one-time code pairing.
- **Multi-Machine Fleet Intelligence**: Aggregates work across your Macs (MacBook Air, MacBook Pro, Mac mini) and Windows machines, tracking dirty uncommitted edits, branch divergence, and ahead/behind counts.
- **Mobile Control Center (Android & iOS)**: Expo React Native app providing fleet status, live project monitoring, pending approval gates, audit trails, and agent session streams.
- **Agent Session Manager (PTY)**: Live agent session execution (Claude, Codex, Antigravity) with permission prompt interception and mobile push approvals.
- **Truth Engine & Verification Runner**: Independently executes project test runners, compares agent claims against actual runs, and detects test-suite avoidance or unverified completions.
- **IDE Bridge & Remote Tasks**: One-tap "Open in IDE" (Antigravity IDE & Visual Studio Code) and remote safe test execution.
- **Remote Screen Access**: Integrated [RustDesk](https://rustdesk.com/) launcher with automatic machine ID discovery and direct LAN / deep link connectivity (`rustdesk://<id>`).
- **Encrypted Mesh Access (Tailscale)**: Automatic detection of CGNAT `100.64.0.0/10` mesh IPs for secure access from anywhere outside your home network without opening router ports.
- **24/7 Background Service & Backups**: Automated `launchd` (macOS), `systemd` (Linux), and PowerShell (Windows) service installers with timestamped backup archives (`--backup`).

---

## 🚀 Quick Start

### 1. Start Cockpit Agent

```bash
# Clone and enter workspace
git clone https://github.com/manojmallick/Cockpit.git ~/Cockpit
cd ~/Cockpit

# Start local server and machine agent (listens on 127.0.0.1:4317)
node server.mjs
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317) in your browser for the web cockpit.

---

### 2. Pair Cockpit Mobile App

1. Run the pairing command on your Mac:
   ```bash
   node server.mjs --pair
   ```
2. The terminal displays your machine host, fingerprint, and an 8-character one-time pairing code.
3. In **Cockpit Mobile**, enter the Host IP (e.g. `192.168.2.39` or `127.0.0.1` via ADB reverse) and the 8-character code, or scan the QR code.
4. The agent issues a unique 256-bit device secret key stored in your phone's encrypted storage.

To view or revoke paired devices:
```bash
node server.mjs --devices
node server.mjs --revoke <deviceId>
```

---

### 3. Launch Mobile Client

```bash
cd mobile
npm install
npm run start
```

Press `a` in the terminal to launch on a connected Android phone or emulator.

---

## 💻 Command Line Interface

| Command | Description |
| :--- | :--- |
| `node server.mjs` | Starts the web UI and agent daemon on port `4317`. |
| `node server.mjs --pair` | Generates a 1-hour one-time code for mobile pairing. |
| `node server.mjs --devices` | Lists registered mobile devices and revocation statuses. |
| `node server.mjs --revoke <id>` | Immediately revokes cryptographic access for a device. |
| `node server.mjs --backup` | Creates a timestamped archive in `data/backups/`. |
| `node scanner.mjs` | Scans all tracked projects for dirty git state, ahead/behind, and health. |
| `COCKPIT_ONLY=homepilot node scanner.mjs` | Scans a targeted subset of projects. |
| `node discover.mjs` | Discovers untracked repos across `~`, `Documents`, and `Downloads`. |

---

## 🔒 Security Architecture & Invariants

1. **Hard Rule 1 — Zero Runtime Dependencies**: Cockpit core and agent have zero dependencies. No external npm libraries are executed on the host.
2. **Hard Rule 2 — Read-Only Repository Safety**: Cockpit never runs `git commit`, `git checkout`, `git stash`, `git push`, or `git fetch` on your project repositories. Scans are strictly read-only.
3. **Hard Rule 3 — Localhost First**: Cockpit listens exclusively on `127.0.0.1` until cryptographic device pairing exists.
4. **Hard Rule 4 — Human Confirmation & Audit Trail**: Destructive actions and mutations require phone authorization. Every decision is immutably logged to `data/audit.jsonl`.
5. **HMAC-SHA256 Signing**: Every mobile request is signed using constant-time verification over method, request path/query, timestamp, and body hash with replay defense.

---

## 🛠 Service Installation (Always-On)

### macOS (LaunchAgent)

```bash
./scripts/install-service.sh
```

Installs `~/Library/LaunchAgents/com.cockpit.agent.plist` configured with `KeepAlive: true` and logs to `~/Library/Logs/Cockpit/`.

### Linux (systemd)

```bash
sudo cp service/cockpit.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cockpit
```

### Windows (PowerShell Task Scheduler)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-service.ps1
```

---

## 🧪 Testing

Project Cockpit includes an exhaustive test suite verifying zero-dependency invariants, cryptographic signing, policy gates, multi-machine aggregator logic, and cross-platform compatibility:

```bash
# Run complete test suite (49 tests)
node --test test/*.test.mjs

# Run TypeScript checks for mobile app
cd mobile && npm run typecheck
```
