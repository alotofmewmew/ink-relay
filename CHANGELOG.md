# Changes · 更新记录

## Unreleased · 未发布

- Phones start with finger and capacitive stylus input. Pan with two fingers and pinch to zoom. Switch to pen mode or the full toolbar from **…**.
- 手机默认可用手指和普通电容笔画图，支持双指平移和缩放。精简工具栏保留 7 个常用工具，在「…」切换完整工具栏或手写笔防误触。
- 电脑端统一使用「配对设备」与「发到设备」。重新扫码仍会替换原设备。

## 0.2.0-beta.2 · iPad handwriting · 2026-12-16

- Prioritize pen strokes and erasing over resting touches on the tablet. Defer preview export until the pen pauses.
- 修复平板笔模式下手掌接触画布导致的连续丢笔。手写和擦除时优先处理笔输入，短暂停笔后再导出预览。
- Added a 12-stroke browser regression test that checks the saved stroke count and dimensions while a hand rests on the canvas.
- 新增 12 笔连续书写测试，核对落掌、移动和抬掌时写入草稿的笔数与笔画尺寸。

## 0.2.0-beta.1 · Source preview

- Personal Windows and iPad sketch tool with optional Codex integration. Source distribution only.
- Added English and Chinese setup guides, licensing notes and a privacy checklist.
- Added startup prerequisite checks and a preparation mode for Windows. Tested saving a sketch with no Codex executable.
- Updated locked indirect dependencies and added checks for private data in tracked files.

## Earlier personal builds

- 0.1.5 added the extended color palette, recent colors and editing of selected shapes.
- 0.1.4 added desktop image import, drag and drop, sending batches and opening saved files.
- 0.1.3 added the iPad image inbox and the local PNG sender.
- 0.1.2 added retrieval of unsaved previews and per-conversation history.
- 0.1.0–0.1.1 introduced the LAN board, pairing, Windows screenshots and conversation handoff.
