# Project Cockpit: Security Review & Hardening Checklist

This document details the complete security architecture, threat model, and verification checklist for Project Cockpit across all phases of implementation.

---

## 1. Security Architecture & Threat Model

Project Cockpit enables remote oversight and command approval of AI agents across a fleet of machines. To protect user systems from unauthorized access, prompt injection, and destructive commands, Cockpit implements six distinct layers of defense:

```
┌────────────────────────────────────────────────────────┐
│ 1. Local Network / Encrypted Private Mesh Boundary     │
│    (Tailscale WireGuard mesh / LAN; Zero Open Ports)   │
├────────────────────────────────────────────────────────┤
│ 2. One-Time Cryptographic Pairing & Revocation Gate    │
│    (8-character high-entropy code, rate-limited)       │
├────────────────────────────────────────────────────────┤
│ 3. HMAC-SHA256 Request Signing & Replay Protection     │
│    (Headers: x-cockpit-device, timestamp, signature)   │
├────────────────────────────────────────────────────────┤
│ 4. Loopback & DNS-Rebinding Protection for Web UI      │
│    (Binds 127.0.0.1; custom x-cockpit header for CSRF) │
├────────────────────────────────────────────────────────┤
│ 5. Agent Policy Engine & Biometric Approvals           │
│    (auto-allow, ask, deny; timeouts default to reject) │
├────────────────────────────────────────────────────────┤
│ 6. Allowlisted Safe Test Runners & Release Barring     │
│    (Barred packaging/release pipelines in repos)       │
└────────────────────────────────────────────────────────┘
```

---

## 2. Security Verification Checklist

| Security Control | Implementation | Verification Status |
| :--- | :--- | :--- |
| **Zero Runtime Dependencies** | Core server and agent use 100% built-in Node 20+ APIs (`node:crypto`, `node:http`, `node:fs`). Zero supply chain attack surface. | ✅ Passed |
| **Hard Rule 2 (Read-Only)** | Cockpit never directly commits or alters tracked project repositories. | ✅ Passed |
| **Pairing Rate Limiting** | Max 5 failed pairing attempts within 15 minutes triggers a 900-second IP/device lockout. One-time codes expire after 5 minutes. | ✅ Passed |
| **Secret Storage** | Host stores only `SHA-256(deviceSecret)`; raw secrets are never persisted to disk. | ✅ Passed |
| **HMAC-SHA256 Signatures** | Every mobile API request (`/api/v1/*`) signs `method + path + timestamp + sha256(body)`. Secret never transmitted over the wire. | ✅ Passed |
| **Replay Attack Window** | Requests with timestamps outside a ±60-second window are rejected with `EXPIRED_TIMESTAMP`. | ✅ Passed |
| **Instant Device Revocation** | CLI revocation (`server.mjs --revoke <id>`) marks device revoked in `devices.json`, immediately denying any subsequent requests. | ✅ Passed |
| **DNS-Rebinding Defense** | Web server checks `Host` header for loopback addresses (`127.0.0.1`, `localhost`, `[::1]`) and enforces custom `x-cockpit` header for all mutating browser routes. | ✅ Passed |
| **Policy Engine Gates** | Destructive commands (`rm`, `git reset --hard`, `git push --force`) are auto-denied. Modifying commands (`npm install`, `git commit`) require mobile user approval. | ✅ Passed |
| **Approval Timeout Safety** | Agent approval prompts default to `reject` if the mobile user does not respond within the timeout window. | ✅ Passed |
| **Append-Only Audit Log** | Every approval, rejection, and policy denial is appended to `data/audit.jsonl` with device ID, timestamp, and command details. | ✅ Passed |
| **Barred Release Chains** | Release/packaging chains (`maccleaner` packaging, `techcast-studio` deploy scripts) remain barred from verification runner. | ✅ Passed |

---

## 3. Incident Response & Emergency Procedures

### Revoking a Lost or Compromised Phone
If a mobile device is lost or compromised:
1. Run on any host Mac:
   ```bash
   node server.mjs --revoke <deviceId>
   ```
2. Check active devices:
   ```bash
   node server.mjs --devices
   ```
3. The revoked device key is invalidated immediately on the next request.

### Emergency Agent Termination
If a rogue agent process runs on any machine:
1. Tap **Stop Session** in the Cockpit mobile app, OR
2. Kill the process directly on the machine:
   - macOS / Linux: `kill -9 <PID>`
   - Windows: `taskkill /pid <PID> /T /F`
