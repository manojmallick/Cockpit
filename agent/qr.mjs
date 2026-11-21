// agent/qr.mjs: Zero-dependency terminal pairing card and QR renderer.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

/**
 * Formats a terminal card for mobile device pairing.
 */
export function formatPairingCard({ host, port, code, fingerprint, expiresAt, qrPayload, tailscaleIp }) {
  const expirySec = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  const lines = [
    '',
    '╔════════════════════════════════════════════════════════════════════════╗',
    '║                     PROJECT COCKPIT DEVICE PAIRING                     ║',
    '╠════════════════════════════════════════════════════════════════════════╣',
    `║  Machine Host:    ${(host + ':' + port).padEnd(52)} ║`
  ];

  if (tailscaleIp) {
    lines.push(`║  Tailscale Mesh:  ${(tailscaleIp + ':' + port).padEnd(52)} ║`);
  }

  lines.push(
    `║  One-Time Code:   ${code.padEnd(52)} ║`,
    `║  Fingerprint:     ${fingerprint.slice(0, 16).padEnd(52)} ║`,
    `║  Expires in:      ${(expirySec + ' seconds').padEnd(52)} ║`,
    '╠════════════════════════════════════════════════════════════════════════╣',
    '║  Scan with Cockpit Mobile or enter the pairing code manually.          ║',
    `║  Payload: ${qrPayload.slice(0, 60).padEnd(60)} ║`,
    '╚════════════════════════════════════════════════════════════════════════╝',
    ''
  );
  return lines.join('\n');
}
