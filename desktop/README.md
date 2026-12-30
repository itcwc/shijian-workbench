# Shijian for Windows

[Download for Windows x64](https://github.com/itcwc/shijian-workbench/releases/latest) · [中文使用说明](../README_zh.md)

The Electron window uses the same Vue build as the browser app. The Windows installer includes the web assets and the local server. No separate Node installation is needed to use the installed app.

## Development

From the repository root, use Node.js 24 and npm.

```sh
npm ci
npm ci --prefix desktop
npm test
npm run desktop
```

Run `npm run desktop:build` on Windows to create the x64 NSIS installer in `desktop/release/`. Electron and the Windows build tools are separate dependencies so GitHub Pages can build without them. Use the same version in the root and desktop packages.

## Update checks

To enable update alerts on v0.3.0 or earlier, or on a preview build of v0.3.1, manually install the [official Windows release](https://github.com/itcwc/shijian-workbench/releases/latest) over the previous version.

Starting with the official v0.3.1 release, the desktop app checks GitHub Releases for the latest stable version after startup and roughly every 24 hours while running. It retries failed checks later. **Settings → Desktop tools** offers a manual check and a switch to disable automatic checks.

Only public release metadata is requested. No workspace content is uploaded. Update alerts link to the official release page. Downloads and installation remain manual.

## Windows integration

- The main window owns the task board. Desktop cards and the quick task window use a restricted preload and send actions back to that window. Their layout, tray preference and global bindings are local to the desktop profile.
- Health reminders use a main-process timer and native Windows notifications. The app ID matches the NSIS installer. The installed app is recommended for notification testing. Keep the app running to keep reminders active.
- Screen capture starts only on request. The overlay returns a selection to the main process. Offline OCR sends the selected PNG over standard input to Windows PowerShell 5.1 and the installed Windows OCR engine. The OCR helper needs no network access or temporary image file.
- Task attachments use IndexedDB on the workspace origin. Backups containing images use version 2 and embed the PNG data. Text-only backups retain version 1.

## Local service

- The desktop app loads bundled files at `http://127.0.0.1:5191/`. Keep this origin stable to retain the app's local storage. The standalone `npm run local` command uses port 5190 and the browser's own storage.
- Start a session under **Workspace → File transfer**. Only the computer can open or end a session. The phone uses a private IPv4 address and a temporary invitation. Select the network adapter on the computer if several are available.
- Only use trusted networks. Traffic is unencrypted HTTP. If a firewall blocks the connection, check access for Shijian on the private network. Guest Wi-Fi may isolate devices from one another.
- Each session allows up to 128 batches and 2 GiB of data. Received files go directly to dated subfolders under `Shijian` in the user's Downloads folder. Only outgoing ZIPs are temporary. Download them on the phone before ending the session, closing the computer app or leaving it idle for 30 minutes.
- Transfer history lives in `transfer-history.json` in the desktop user data directory or `~/.shijian` for the standalone service. It contains file metadata and relative batch paths. It is separate from task backups.
