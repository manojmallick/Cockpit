# Background Service Deployment & Operations Guide

This guide describes how to configure Project Cockpit to run 24/7 as a reboot-proof background service on macOS, Windows, and Linux machines, with the Mac mini functioning as an always-on hub.

---

## 1. macOS Deployment (Launchd Service)

On macOS (MacBook Air, MacBook Pro, Mac mini), Cockpit runs as a user `LaunchAgent`, starting automatically at login and restarting on unexpected exit.

### Automated Installation
Run the installer script from the Cockpit directory:
```bash
./scripts/install-service.sh
```

### Manual Installation
1. Create directory for logs:
   ```bash
   mkdir -p ~/Library/Logs/Cockpit
   ```
2. Copy the plist service template:
   ```bash
   cp service/com.cockpit.agent.plist ~/Library/LaunchAgents/
   ```
3. Load and start the service:
   ```bash
   launchctl load -w ~/Library/LaunchAgents/com.cockpit.agent.plist
   ```
4. Verify service status:
   ```bash
   launchctl list | grep cockpit
   tail -f ~/Library/Logs/Cockpit/agent.log
   ```

### Stopping or Removing the Service
```bash
launchctl unload -w ~/Library/LaunchAgents/com.cockpit.agent.plist
```

---

## 2. Windows Deployment (Task Scheduler / Service)

On Windows, Cockpit can run via Windows Task Scheduler at logon with restart on failure.

### Automated PowerShell Setup
Run in an elevated PowerShell prompt:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-service.ps1
```

---

## 3. Linux Deployment (Systemd)

On headless Linux machines or servers:
1. Copy the systemd unit file:
   ```bash
   sudo cp service/cockpit.service /etc/systemd/system/
   ```
2. Enable and start:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now cockpit.service
   ```
3. Check logs:
   ```bash
   journalctl -u cockpit -f
   ```

---

## 4. Mac mini Always-On Hub Architecture

When the Mac mini is configured as the 24/7 always-on hub:
1. Prevent App Nap & Sleep:
   - In **System Settings** > **Energy Saver**:
     - Check **Prevent automatic sleeping when the display is off**.
     - Check **Wake for network access**.
     - Check **Start up automatically after a power failure**.
2. Run Cockpit with agent mode enabled (`--agent`).
3. Connect Tailscale on the Mac mini:
   - Ensure the Mac mini is accessible from anywhere outside home Wi-Fi.
4. The Cockpit mobile app discovers the Mac mini immediately on launch and aggregates state across any other machines currently online.

---

## 5. Automated Backups & Retention

Cockpit includes an automated backup engine that archives:
- `config.json` (machine and project definitions)
- `data/audit.jsonl` (complete immutable decision log)
- `data/devices.json` (paired device IDs and hashed secrets)
- `data/context/*.md` (project notes and context files)

### Running a Manual Backup
```bash
node server.mjs --backup
```

### Backup Storage & Retention
- Backups are stored in `data/backups/cockpit-backup-YYYY-MM-DD-HHmmss.json`.
- Cockpit automatically prunes old backups, maintaining a rolling window of the last **10 backups**.
