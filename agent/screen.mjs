// agent/screen.mjs: RustDesk remote screen integration and deep link generator.
// Zero runtime dependencies. Plain ESM JavaScript.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * Standard paths where RustDesk app binary is located.
 */
export function getStandardRustDeskAppPaths() {
  const platform = os.platform();
  if (platform === 'darwin') {
    return [
      '/Applications/RustDesk.app',
      path.join(os.homedir(), 'Applications/RustDesk.app')
    ];
  } else if (platform === 'win32') {
    const progFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
    const localAppData = process.env['LOCALAPPDATA'] || '';
    return [
      path.join(progFiles, 'RustDesk', 'rustdesk.exe'),
      path.join(localAppData, 'RustDesk', 'rustdesk.exe')
    ];
  } else {
    return ['/usr/bin/rustdesk', '/usr/local/bin/rustdesk'];
  }
}

/**
 * Standard paths where RustDesk stores configuration and machine ID.
 */
export function getStandardRustDeskConfigPaths() {
  const home = os.homedir();
  const platform = os.platform();

  if (platform === 'darwin') {
    return [
      path.join(home, 'Library/Preferences/com.carriez.rustdesk/RustDesk.toml'),
      path.join(home, 'Library/Application Support/RustDesk/config/RustDesk2.toml'),
      '/Library/Preferences/com.carriez.rustdesk/RustDesk.toml'
    ];
  } else if (platform === 'win32') {
    const appData = process.env['APPDATA'] || path.join(home, 'AppData', 'Roaming');
    return [
      path.join(appData, 'RustDesk', 'config', 'RustDesk.toml'),
      path.join(appData, 'RustDesk', 'config', 'RustDesk2.toml')
    ];
  } else {
    return [
      path.join(home, '.config/rustdesk/RustDesk.toml'),
      '/etc/rustdesk/rustdesk.toml'
    ];
  }
}

/**
 * Parses RustDesk ID from config file content.
 */
export function parseRustDeskId(content) {
  if (typeof content !== 'string') return null;
  // RustDesk TOML config typically has `id = '123456789'` or `id = "123456789"` or `id = 123456789`
  const match = content.match(/^\s*id\s*=\s*['"]?([a-zA-Z0-9_-]+)['"]?/m);
  return match ? match[1] : null;
}

/**
 * Retrieves the primary LAN IPv4 address of this machine.
 */
export function getPrimaryLanIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const list = interfaces[name];
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

/**
 * Discovers RustDesk installation and configures connection status.
 */
export function getScreenStatus({ config = {}, appPath = null, configPath = null } = {}) {
  // 1. Check if RustDesk is installed
  const appPaths = appPath ? [appPath] : getStandardRustDeskAppPaths();
  const isInstalled = appPaths.some((p) => fs.existsSync(p));

  // 2. Resolve RustDesk ID (from config.json override, or config files)
  let rustdeskId = config?.machine?.rustdeskId || config?.screen?.rustdeskId || null;

  if (!rustdeskId) {
    const confPaths = configPath ? [configPath] : getStandardRustDeskConfigPaths();
    for (const cp of confPaths) {
      try {
        if (fs.existsSync(cp)) {
          const raw = fs.readFileSync(cp, 'utf8');
          const parsed = parseRustDeskId(raw);
          if (parsed) {
            rustdeskId = parsed;
            break;
          }
        }
      } catch {}
    }
  }

  const directIp = getPrimaryLanIp();
  const directPort = 21118; // default RustDesk direct port

  // 3. Generate deep link URI
  let screenUri = null;
  if (rustdeskId) {
    screenUri = `rustdesk://${rustdeskId}`;
  } else if (directIp && directIp !== '127.0.0.1') {
    screenUri = `rustdesk://${directIp}:${directPort}`;
  }

  return {
    installed: isInstalled,
    rustdeskId,
    directIp,
    directPort,
    screenUri,
    downloadUri: 'https://rustdesk.com/download',
    marketUri: 'market://details?id=com.carriez.rustdesk',
    setupDoc: 'docs/screen-setup.md'
  };
}
