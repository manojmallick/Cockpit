// agent/screen.mjs: RustDesk remote screen integration and deep link generator.
// Zero runtime dependencies. Plain ESM JavaScript.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import child_process from 'node:child_process';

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

let cachedRustDeskId = null;

export function resetScreenStatusCache() {
  cachedRustDeskId = null;
}

/**
 * Discovers RustDesk installation and configures connection status.
 */
export function getScreenStatus({ config = {}, appPath = null, configPath = null } = {}) {
  // 1. Check if RustDesk is installed
  const appPaths = appPath ? [appPath] : getStandardRustDeskAppPaths();
  const isInstalled = appPaths.some((p) => fs.existsSync(p));

  // 2. Resolve RustDesk ID (from config.json override, in-memory cache, or config files)
  let rustdeskId = config?.machine?.rustdeskId || config?.screen?.rustdeskId || cachedRustDeskId || null;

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

  // 2b. Query RustDesk binary CLI directly if ID is encrypted or not in TOML
  if (!rustdeskId && isInstalled && !configPath) {
    const platform = os.platform();
    for (const app of appPaths) {
      const binPath = platform === 'darwin'
        ? path.join(app, 'Contents/MacOS/RustDesk')
        : (platform === 'win32' ? app : '/usr/bin/rustdesk');
      if (fs.existsSync(binPath)) {
        try {
          const out = child_process.execFileSync(binPath, ['--get-id'], {
            encoding: 'utf8',
            timeout: 8000,
            stdio: ['ignore', 'pipe', 'ignore']
          }).trim();
          if (out && /^[a-zA-Z0-9_-]+$/.test(out)) {
            rustdeskId = out;
            break;
          }
        } catch {}
      }
    }
  }

  if (rustdeskId) {
    cachedRustDeskId = rustdeskId;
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
    marketUri: 'market://details?id=com.carriez.flutter_hbb',
    setupDoc: 'docs/screen-setup.md'
  };
}

/**
 * Ensures RustDesk application is running on this machine.
 */
export function ensureRustDeskRunning() {
  const platform = os.platform();
  if (platform === 'darwin') {
    try {
      // Check if RustDesk is already running to avoid redundant activations
      const running = child_process.execSync('pgrep -x RustDesk || true', { encoding: 'utf8', timeout: 1000 }).trim();
      if (!running) {
        child_process.spawn('open', ['-a', 'RustDesk'], { detached: true, stdio: 'ignore' }).unref();
      }
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
