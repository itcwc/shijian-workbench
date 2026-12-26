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

## Local service

- The desktop app loads bundled files at `http://127.0.0.1:5191/`. Keep this origin stable to retain the app's local storage. The standalone `npm run local` command uses port 5190 and the browser's own storage.
- Start a session under **Workspace → File transfer**. Only the computer can open or end a session. The phone uses a private IPv4 address and a temporary invitation. Select the network adapter on the computer if several are available.
- Only use trusted networks. Traffic is unencrypted HTTP. If a firewall blocks the connection, check access for Shijian on the private network. Guest Wi-Fi may isolate devices from one another.
- Each session allows up to 128 batches and 2 GiB of data. Received files go directly to dated subfolders under `Shijian` in the user's Downloads folder. Only outgoing ZIPs are temporary. Download them on the phone before ending the session, closing the computer app or leaving it idle for 30 minutes.
- Transfer history lives in `transfer-history.json` in the desktop user data directory or `~/.shijian` for the standalone service. It contains file metadata and relative batch paths. It is separate from task backups.
