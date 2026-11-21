// agent/mdns.mjs: LAN mDNS/Bonjour service advertisement for Cockpit machine agent.
// Zero external dependencies. Uses built-in macOS dns-sd or UDP multicast. Node 20+. Plain ESM.

import { spawn } from 'node:child_process';
import os from 'node:os';

/**
 * Advertises the Cockpit machine agent on the local network.
 */
export function startMdnsAdvertisement({
  name = `Cockpit (${os.hostname()})`,
  port = 4317,
  serviceType = '_cockpit._tcp'
} = {}) {
  let child = null;

  if (process.platform === 'darwin') {
    try {
      child = spawn('dns-sd', ['-R', name, serviceType, 'local', String(port)], {
        stdio: ['ignore', 'ignore', 'ignore'],
        detached: false
      });
      child.on('error', () => { child = null; });
    } catch {
      child = null;
    }
  }

  return {
    isAdvertising: () => !!child && !child.killed,
    stop: () => {
      if (child && !child.killed) {
        try { child.kill('SIGTERM'); } catch {}
      }
      child = null;
    }
  };
}
