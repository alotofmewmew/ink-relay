# Ink Relay 使用示意图 · Illustrated guide

[中文使用说明](../README.zh-CN.md) · [English guide](../README.md)

左边是 Windows 电脑，右边是 iPad 网页画板。蓝色箭头指向平板，红色箭头指向电脑。

Windows is on the left and the iPad is on the right. Blue arrows go to the tablet. Red arrows bring your sketches back to the PC.

## 01　扫码配对 · Pair the iPad

![电脑显示示意二维码，iPad 上的 Wi-Fi 和对勾表示已连接。](images/01-pairing.png)

让两台设备连到同一可信局域网。在电脑的 Ink Relay 网页点「配对设备」，用手机或平板扫码，在 Safari 或 Chrome 打开画板。图中的二维码仅作示意。

Connect both devices to the same trusted LAN. Scan the code shown by Ink Relay on your PC and open the board in Safari or Chrome. The drawing above is a placeholder.

## 02　随画随取 · Read an unsaved sketch

![平板上刚画出的网页线框图，通过「看手绘板」出现在左边的 Codex 会话里。](images/02-live-sketch.png)

在 iPad 上画出网页布局，保持画板打开。装好取图技能后，在电脑会话里说「看手绘板，按这个布局搭个页面」。无需先保存。

Sketch the layout and keep Safari open. With the skill installed, ask Codex to read the current draft using `$ink-relay`. You can do this before saving.

## 03　圈出要改的地方 · Mark up a screenshot

![电脑截取商品页，平板用红笔圈出购物车按钮，并画箭头指向杯子下方。](images/03-annotate.png)

用 `Win + Shift + S` 截图，托盘运行时按 `Ctrl + Alt + I` 推送到 iPad。圈出按钮并画个箭头，再告诉 Codex「看手绘板，把购物车按钮移到杯子下面」。

Capture the page with Win + Shift + S. With the tray app running, press Ctrl + Alt + I to send it to the iPad. Circle the cart button and draw an arrow to show exactly where it should go.

## 04　选一张，接着画 · Pick a design and draw the next change

![Codex 推送灯塔和山间小屋两张候选图，平板选中灯塔并用红笔在空中添了两只海鸥。](images/04-iterate.png)

让 Codex 把两张 PNG 发到画板。在 iPad 的「收图」里选中灯塔，画上海鸥。选好目标会话，点「放入会话」后，等你再发指令才会回复。若提示「已关联」，回到目标会话说「看手绘板，照红线的位置加两只海鸥」。

Ask Codex to send both PNGs to the board. Pick the lighthouse from the iPad inbox and draw two gulls. Choose a conversation and tap **放入会话** to hand off the picture without starting a reply. If the image is linked, ask the skill to read it in that conversation.

---

这些插图使用虚构内容，界面已简化。实际按钮和使用条件见[中文说明](../README.zh-CN.md)。

The illustrations use fictional examples and simplified screens. See the [English guide](../README.md) for the actual controls.
