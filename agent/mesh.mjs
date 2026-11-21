// agent/mesh.mjs: Encrypted private mesh network (Tailscale / WireGuard) detection.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import os from 'node:os';

// Tailscale IPv4 CGNAT address range: 100.64.0.0 to 100.127.255.255
const TAILSCALE_IPV4_RE = /^100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\.\d+\.\d+$/;

/**
 * Checks if an IPv4 address is in the Tailscale CGNAT address range.
 */
export function isTailscaleIp(ip) {
  if (typeof ip !== 'string') return false;
  return TAILSCALE_IPV4_RE.test(ip.trim());
}

/**
 * Discovers any active Tailscale or private mesh network interface.
 */
export function getMeshNetworkStatus() {
  const interfaces = os.networkInterfaces();
  let tailscaleIp = null;
  const matchedInterfaces = [];

  for (const name of Object.keys(interfaces)) {
    const list = interfaces[name];
    if (!Array.isArray(list)) continue;

    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        if (isTailscaleIp(iface.address) || name.toLowerCase().includes('tailscale')) {
          tailscaleIp = iface.address;
          matchedInterfaces.push({ name, address: iface.address });
          break;
        }
      }
    }
    if (tailscaleIp) break;
  }

  return {
    active: !!tailscaleIp,
    provider: tailscaleIp ? 'tailscale' : null,
    ip: tailscaleIp,
    interfaces: matchedInterfaces
  };
}
