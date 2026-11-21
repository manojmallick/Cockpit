# Remote Screen Setup Guide (RustDesk Integration)

Project Cockpit integrates with [RustDesk](https://rustdesk.com/) to provide fast, secure, low-latency remote screen viewing and control from your phone to any Mac in the fleet (MacBook Air, MacBook Pro, Mac mini) without building custom video streaming services.

---

## 1. Prerequisites

1. Install **RustDesk** on each Mac in your fleet:
   - Download the macOS `.dmg` from [rustdesk.com](https://rustdesk.com/) or via Homebrew:
     ```bash
     brew install --cask rustdesk
     ```
2. Install **RustDesk** on your mobile device (Android / iOS):
   - Available on Google Play Store or F-Droid.

---

## 2. Required macOS Permissions (Per Machine)

For RustDesk to capture the display and allow remote mouse and keyboard input on macOS (macOS 12 Monterey, macOS 13 Ventura, macOS 14 Sonoma, macOS 15 Sequoia), you must grant three specific permissions in **System Settings** > **Privacy & Security**:

### A. Screen Recording (Capture Display)
Allows the phone to see the Mac display.
1. Open **System Settings** > **Privacy & Security** > **Screen Recording** (or **Screen & System Audio Recording** on macOS 15).
2. Click the `+` icon or toggle switch next to **RustDesk**.
3. If prompted to restart RustDesk, select **Quit & Reopen**.

### B. Accessibility (Mouse & Window Navigation)
Allows mouse clicks, scrolling, and dragging from the mobile touch screen.
1. Open **System Settings** > **Privacy & Security** > **Accessibility**.
2. Click the `+` icon (or unlock with Touch ID / password).
3. Add and enable **RustDesk**.

### C. Input Monitoring (Keyboard & Keystrokes)
Allows sending keyboard strokes and modifier keys from your mobile device.
1. Open **System Settings** > **Privacy & Security** > **Input Monitoring**.
2. Add and toggle on **RustDesk**.

---

## 3. Recommended Unattended Access Settings

To enable seamless one-tap connection from the phone without needing to manually accept a prompt on the Mac screen:

1. Open RustDesk on the Mac.
2. Go to **Settings** (gear icon) > **Security**.
3. Under **Permissions**:
   - Set **Accept Sessions** to `Accept incoming sessions`.
4. Under **Password**:
   - Check **Enable permanent password**.
   - Set a strong permanent password.
5. Save this password in your mobile RustDesk client so that connecting from Cockpit is instantaneous.

---

## 4. Local Network Direct Connection (Fastest)

Within your home Wi-Fi:
1. In RustDesk on the Mac, open **Settings** > **Network**.
2. Ensure **Enable Direct IP Access** is checked.
3. Cockpit automatically detects your Mac's LAN IP address and RustDesk machine ID, exposing a one-tap deep link:
   ```
   rustdesk://<id>
   ```
   Or direct LAN address:
   ```
   rustdesk://<lan-ip>:21118
   ```

---

## 5. Machine ID Discovery in Cockpit

Cockpit's agent inspects standard macOS configuration paths to discover your machine's unique RustDesk ID:
- `~/Library/Preferences/com.carriez.rustdesk/RustDesk.toml`
- `~/Library/Application Support/RustDesk/config/RustDesk2.toml`

### Optional Manual Override in `config.json`
If you use a custom or self-hosted relay configuration, you can explicitly configure the RustDesk ID in `config.json`:
```json
{
  "machine": {
    "name": "MacBook Pro",
    "rustdeskId": "123456789"
  }
}
```

When you tap **🖥 Remote Screen** in the Cockpit mobile app on your phone, the app invokes the `rustdesk://` deep link, instantly opening RustDesk connected directly to that Mac.
