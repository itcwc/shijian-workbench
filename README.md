# Shijian

English · [简体中文](README_zh.md)

Shijian is a local-first personal workspace. Capture tasks, review your month, set reminders for a glass of water or a short walk, and move files between your computer and phone.

[Download for Windows x64](https://github.com/itcwc/shijian-workbench/releases/latest) · [Open web app](https://itcwc.github.io/shijian-workbench/app/?lang=en) · [打开网页版](https://itcwc.github.io/shijian-workbench/app/?lang=zh-CN) · [Website](https://itcwc.github.io/shijian-workbench/) · [中文官网](https://itcwc.github.io/shijian-workbench/zh/)

## Windows desktop tools (v0.3.2)

Choose English or Simplified Chinese during setup. The installer names the shortcuts **Shijian** or **事间** and sets the language on first launch. Upgrades keep your existing app language.

| What you want to do | How to do it |
| --- | --- |
| Keep a task in view | Right-click a card and choose **Show on desktop**. Click the title or notes to edit. Changes save when you leave the field. Click the colored dot to toggle completion or drag the top edge to move the card. Hover to pin, open details or close the card. |
| Add a task from another app | Press `Ctrl + Alt + N`. Press Enter in the title or Ctrl + Enter in notes to save. Select **Show on desktop** to open the new card immediately. |
| Capture and read text offline | Press `Ctrl + Alt + S` or click **Screenshot & OCR**. Drag to select a region on the display under your pointer. Double-click for the full display or press Esc to cancel. |
| Receive reminders in the background | Enable and save water or movement reminders in the health reminders panel. Send a test notification, then minimize Shijian or hide it in the tray. |

By default, closing the main window hides it in the system tray. Desktop cards stay visible, and reminders and shortcuts keep working. Click the tray icon to return or right-click and choose **Quit Shijian** to exit. Closing an individual desktop card keeps the task.

Change shortcuts and **Hide to tray when closing the main window** in **Settings → Desktop tools**. If you use the v0.3.0 installer, turn this option on manually. Sleep and Do not disturb can affect notifications. Use the installed app to test Windows notifications.

Copy a screenshot, save a PNG, or recognize text offline with an installed Windows Chinese or English OCR language pack. Review the text, then copy it or add the image, text or both to a new task, an existing task or the open draft. Save the draft to keep your changes. Screenshots stay on this device. Backups with screenshots include the original images and require v0.3.0 or later to restore. Earlier backups still work.

### Update Shijian

**Using v0.3.0 or earlier, or a preview build of v0.3.1?** [Download the official installer](https://github.com/itcwc/shijian-workbench/releases/latest) to start receiving update alerts. Save your work and quit Shijian. If the tray icon is still visible, right-click it and choose **Quit Shijian**. Run the installer and keep the existing installation folder. No uninstall is needed.

Starting with the official v0.3.1 release, Shijian checks GitHub Releases for the latest stable version after startup and about every 24 hours while running. If a check fails, Shijian tries again later. Go to **Settings → Desktop tools** to check now or turn off automatic checks.

Checks request only public release information. Your workspace content stays on your device. When an update is available, the alert lets you open the official release page. You choose when to download and install it.

## Transfer files between your computer and phone

Use the **Windows x64 app** or [run Shijian locally](#run-locally). The public web app on GitHub Pages supports the workspace features below. File transfer requires a local service on your computer.

1. Connect both devices to the same trusted Wi-Fi network.
2. On your computer, open **Workspace → File transfer → Start transfer**.
3. Scan the QR code with your phone and open the link in its browser. No mobile app is required.
4. Send up to **500 files** and **512 MiB** per batch. Starting in v0.2.0, files sent from the phone go directly into `Downloads/Shijian/YYYY-MM-DD/` on the computer, in a separate folder for each batch. Use **Open folder** or the folder icon beside a received file to find it.
5. Files sent from the computer are shared as a dated ZIP. Download it on the phone before ending the session. The link and temporary ZIPs expire after 30 minutes of inactivity or when you end the session.

Received files and transfer history stay on your computer after the session ends. **Transfer history** shows file names, sizes, directions and timestamps. **Refresh status** checks for moved, deleted or modified files. Outgoing status describes the shared copy only. The phone cannot browse your saved files or local history.

Files travel over your local network without a cloud service. **HTTP traffic is unencrypted.** Anyone on the network with the temporary link can send and receive files. Keep the link and QR code private.

## Workspace features

- **Tasks** — Filter by keyword, color or status. Pin important tasks or drag cards to reorder them.
- **Quick capture** — Drag the floating button to a convenient spot or snap it to an edge.
- **Monthly review** — Pick a date to see completed tasks. Filter by color and hover to preview details.
- **Health reminders** — Set separate hours and intervals for water and movement breaks. Allow notifications and keep the app open.
- **Appearance and backups** — Switch between light and dark themes. Export and restore tasks and your theme as JSON.

You can use Shijian without an account. The web and desktop apps store data separately. To move tasks and your theme, open **Settings → General → Backup**, export your JSON file, then import it in the other app. Importing replaces the destination's tasks. Set up reminders again after moving. Back up before changing devices, switching web addresses or clearing browser data.

The website opens the app in the language you selected. Opening the app directly uses your last preference and defaults to English on first use. Switch languages at the top right or in **Settings → General → Language**. Task text stays in its original language.

## Run locally

Use Node.js 24 and npm. From the repository root, build and start the workspace with the local transfer service.

```sh
npm ci
npm run local
```

Open [http://127.0.0.1:5190](http://127.0.0.1:5190) on your computer. Keep the service running while you transfer files.

### Windows desktop

After installing the root dependencies, install the desktop dependencies and start the app.

```sh
npm ci --prefix desktop
npm run desktop
```

Run `npm run desktop:build` to build the Windows x64 installer.

### Web development

- `npm run dev` starts the workspace at `http://127.0.0.1:5188`.
- `npm run dev:site` starts the website at `http://127.0.0.1:5189`. When both servers are running, the website opens the workspace on port 5188.
- `npm run typecheck` checks the Vue and TypeScript sources. Run `npm test` for the automated tests.
- `npm run build:web` builds the workspace into `dist/`. Preview it with `npm run preview`.
- `npm run build:site` copies the website to `product-site/dist/` and preserves any existing app build.
- `npm run build` builds both the website and workspace for GitHub Pages. Run `npm run preview:site` afterward to preview them at `http://127.0.0.1:5181`.

## Project layout

```text
web/             Vue workspace, Vite and TypeScript configuration
site/            Website pages, styles and screenshots
desktop/         Windows app, installer and local transfer service
mobile/          Reserved for a mobile client
packages/brand/  Shared styles and icons
scripts/         Build and development scripts
docs/            Design reviews and project structure
```

[GitHub Pages](.github/workflows/pages.yml) serves the website at the project root and the workspace under `/app/`. For details, see the [project structure](docs/PROJECT_STRUCTURE.md).

The website uses `site/tokens.css` for design tokens and `site/product.css` for layout. The [screenshot guide](site/screenshots/README.md) covers the 1440 × 1000 app previews. Use sample data and run `npm run build:site` after updating screenshots. The [design audit](docs/DESIGN_AUDIT.md) and [visual update report](docs/VISUAL_UPDATE_REPORT.md) refer to the directory structure at the time.

## Related projects

- [Yejian](https://itcwc.github.io/yejian-reader/?lang=en) — Read offline and sync progress with your own WebDAV server. [GitHub](https://github.com/itcwc/yejian-reader)
- [Cnotely](https://cnotely.com/) — Turn highlights from the web into notes and review cards.

## License

[MIT](LICENSE)
