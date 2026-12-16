# Ink Relay

[中文使用说明](README.zh-CN.md) · [Security and privacy](SECURITY.md) · [Changes](CHANGELOG.md)

I use Ink Relay to explain changes that are easier to draw than to type. I send a screenshot from Windows to an iPad, mark it up in Safari, then ask Codex to look at the sketch. You can also start with a blank canvas.

![Codex sends two designs to the iPad. On the tablet, the user chooses the lighthouse and sketches two gulls to show what to add.](docs/images/04-iterate.png)

[See all four examples](docs/illustrations.md) · Pair the iPad, read a live sketch, mark up a screenshot and review design options.

This is a small personal tool. You're welcome to try it or reuse parts of it. The interface is in Simplified Chinese. Drawing, exchanging pictures and saving sketches work without Codex.

> **Use a trusted private network.** The Windows tray app listens on private IPv4 interfaces and uses unencrypted HTTP. A paired device can browse saved sketches, see recent project and conversation names, and place images in conversations. Keep the service off the public internet.

## Try it on one PC

Use Windows and [Node.js](https://nodejs.org/) 22.14 or newer. I test with Node.js 24. Extract the source into a writable directory without a `#` anywhere in its path. That character interferes with the Vite build. Open PowerShell there and run the following commands.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd start -- --local
```

Open [the local board](http://127.0.0.1:4862/), draw a line and click **仅保存** (Save). **保存目录** opens the folder with a PNG and an editable Excalidraw file. Press Ctrl + C to stop. This mode only listens on loopback.

## Draw on a phone or tablet

1. Stop the command-line server. Double-click `Start Ink Relay.cmd` on Windows. On first use it installs dependencies, builds the board and compiles a tray app with the Windows .NET Framework compiler. Setup needs internet access.
2. Connect both devices to the same trusted LAN. On the PC click **配对设备** (Pair device) and scan the code with your phone or tablet. Use Safari on iOS or Chrome on Android. Pairing a new device replaces the previous one. Save important drafts on the old device first.
3. Drag an image onto the PC canvas, click **发到设备** (Send), then choose it under **收图** (Inbox) on the paired device. Or take a screenshot with Win + Shift + S and send it with Ctrl + Alt + I while the tray app is running.
4. Draw in the mobile browser. Use **预览** (Preview) on the PC to check the live draft. Tap **仅保存** on your device to keep a version on disk. Use **退出** (Quit) in the tray menu to stop the service.

On a phone, draw with one finger or a passive capacitive stylus. Drag with two fingers to pan and pinch to zoom. Use **…** for a new canvas, screenshots, history, fitting the drawing on screen and switching to the full toolbar. You can also switch to pen-only input for a supported active stylus. Tablets default to pen mode. Input preferences stay in each browser.

If the tray compiler is unavailable, run the commands above without `--local` to serve the board on the LAN without the global hotkey.

## Update from an earlier beta

Save any important drafts first. In the Windows tray menu choose **退出** (Quit), extract the [new source ZIP](https://github.com/alotofmewmew/ink-relay/releases) to a fresh folder and run `Start Ink Relay.cmd` there. Refresh the mobile browser once the board is running. Reusing a folder with an old `dist` directory can leave the previous board in place.

## Optional Codex integration

Sign in to Codex on the PC. Review and copy the [read-only skill](integrations/codex/ink-relay) into `%USERPROFILE%\.codex\skills\ink-relay` or the skills directory under your custom `CODEX_HOME`. Reopen Codex if needed.

Keep the mobile board in the foreground and type `$ink-relay` or `看手绘板` in a conversation to read its latest preview. Select a conversation on the board to limit which thread can retrieve the draft through the skill. Without a selection, any local thread can ask for it.

**放入会话** (Place in conversation) saves the image and tries to attach it without starting a model turn. When the desktop app owns the thread, use the skill to read the associated image. The integration is experimental and depends on the installed Codex version. Copying an image from **历史** (History) is the manual fallback.

## Project notes

- [Chinese guide](README.zh-CN.md) covers network troubleshooting, custom ports, image limits and the optional command-line sender.
- [Code map](docs/architecture.md), [checks](CONTRIBUTING.md) and [test notes](docs/verification.md) explain what has been tested.
- Save drafts and keep copies of inbox images before quitting. To upgrade, stop the old tray app and extract the new source into a fresh folder. Saved files stay under `%LOCALAPPDATA%\InkRelay` by default.

Ink Relay is an independent project, unaffiliated with OpenAI or Excalidraw. Its original code uses the [MIT License](LICENSE). The drawing surface uses [Excalidraw](https://github.com/excalidraw/excalidraw). Dependencies and fonts have [separate terms](THIRD_PARTY_NOTICES.md). This beta is distributed as source only.
