# Tailscale Remote Access Guide (Outside Home Wi-Fi)

Project Cockpit connects your Android phone with all your fleet machines (MacBook Air, MacBook Pro, Mac mini, and Windows machines) even when you are outside your home Wi-Fi network, using an encrypted private mesh network powered by [Tailscale](https://tailscale.com/).

---

## 1. Why Tailscale? (Zero Open Router Ports)

- **Strict Security Policy**: Cockpit **never** requires opening or forwarding ports on your home Wi-Fi router.
- **End-to-End Encryption**: Direct peer-to-peer tunnels using WireGuard.
- **Automatic NAT Traversal**: Seamlessly connects across LTE/5G cellular networks, hotel Wi-Fi, coffee shops, and home networks.
- **Same Authentication & Gates**: All Cockpit commands remain HMAC-SHA256 signed with replay protection and biometric approval gates.

---

## 2. Setup Instructions

### Step 1: Install Tailscale on your Machines
1. **macOS**:
   - Download the standalone package or Mac App Store version from [tailscale.com/download/mac](https://tailscale.com/download/mac) or via Homebrew:
     ```bash
     brew install --cask tailscale
     ```
   - Launch Tailscale and log in.
2. **Windows**:
   - Download the Windows installer from [tailscale.com/download/windows](https://tailscale.com/download/windows).
   - Install and log in with your Tailscale identity.
3. **Android (Phone)**:
   - Install Tailscale from the Google Play Store or F-Droid.
   - Log in using the same Tailscale account.

---

## 3. How Cockpit Detects Tailscale

Tailscale allocates private IP addresses in the `100.64.0.0/10` CGNAT range (e.g. `100.85.12.34`).

Cockpit's agent automatically inspects local network interfaces on startup. When Tailscale is active:
1. It exposes the Tailscale IP under `GET /api/v1/machine`:
   ```json
   {
     "mesh": {
       "active": true,
       "provider": "tailscale",
       "ip": "100.85.12.34"
     }
   }
   ```
2. The terminal pairing card (`npm start -- --pair`) prints both your LAN address and your Tailscale address:
   ```
   ┌──────────────────────────────────────────────────────────┐
   │                  PROJECT COCKPIT AGENT                   │
   ├──────────────────────────────────────────────────────────┤
   │  LAN URL:       http://192.168.1.15:4317                 │
   │  Tailscale URL: http://100.85.12.34:4317                 │
   │  Pairing Code:  X9K2-M7L1                                │
   └──────────────────────────────────────────────────────────┘
   ```
3. You can pair your phone over Tailscale by scanning the QR code or typing the Tailscale IP into the mobile app.

---

## 4. Remote Screen via RustDesk over Tailscale

RustDesk automatically works across the Tailscale encrypted mesh network:
- Direct IP connection: `rustdesk://100.85.12.34:21118`
- One tap on the Cockpit mobile app launches RustDesk over your private encrypted Tailnet with no public exposure.

---

## 5. Security & Access Control

- **Tailnet Isolation**: Only devices in your private Tailscale network can reach the Cockpit port.
- **HMAC Signatures**: Even inside the Tailnet, all requests require valid HMAC-SHA256 device signatures.
- **Immediate Revocation**: Revoking a paired device cuts off access instantly.
