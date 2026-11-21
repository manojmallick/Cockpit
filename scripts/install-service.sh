#!/usr/bin/env bash
# scripts/install-service.sh: Installs Project Cockpit as a user LaunchAgent on macOS.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COCKPIT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
PLIST_NAME="com.cockpit.agent.plist"
TARGET_DIR="${HOME}/Library/LaunchAgents"
TARGET_PLIST="${TARGET_DIR}/${PLIST_NAME}"
LOGS_DIR="${HOME}/Library/Logs/Cockpit"
NODE_PATH="$(which node || echo "/usr/local/bin/node")"

echo "=== Installing Project Cockpit Agent Service ==="
echo "Cockpit Directory: ${COCKPIT_DIR}"
echo "Node Executable:   ${NODE_PATH}"

mkdir -p "${TARGET_DIR}"
mkdir -p "${LOGS_DIR}"

# Generate customized plist with dynamic paths
cat <<EOF > "${TARGET_PLIST}"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.cockpit.agent</string>
    <key>ProgramArguments</key>
    <array>
        <string>${NODE_PATH}</string>
        <string>${COCKPIT_DIR}/server.mjs</string>
        <string>--agent</string>
    </array>
    <key>WorkingDirectory</key>
    <string>${COCKPIT_DIR}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${LOGS_DIR}/agent.log</string>
    <key>StandardErrorPath</key>
    <string>${LOGS_DIR}/agent.err</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>${PATH}</string>
    </dict>
</dict>
</plist>
EOF

# Unload previous instance if present
launchctl unload "${TARGET_PLIST}" 2>/dev/null || true

# Load and start
launchctl load -w "${TARGET_PLIST}"

echo "✔ Service installed and started successfully!"
echo "Logs: ${LOGS_DIR}/agent.log"
echo "To stop: launchctl unload -w ${TARGET_PLIST}"
