# Code map · 代码导航

Ink Relay 在 Windows 运行一个 Node.js 服务。电脑、手机和平板浏览器加载同一套 React 画板，各自拥有独立的本地草稿。文件保存、预览和会话操作由服务区分。

| 想参考的部分 | 从这里读起 | 关键行为 |
| --- | --- | --- |
| 两端启动和配对 | [前端入口](../src/main.tsx)、[监听地址](../server/index.mjs)、[路由](../server/app.mjs) | 先处理一次性配对，再载入画板资源。通过事件流通知另一端。 |
| 笔迹、颜色和导出 | [画板](../src/App.tsx)、[选色板](../src/Palette.tsx)、[场景](../src/board.ts) | 保留可编辑场景，导出 PNG 用于预览或沟通。 |
| 手机输入与工具 | [手机菜单](../src/Mobile.tsx)、[小屏样式](../src/mobile.css)、[手机测试](../test/mobile.mjs) | 窗口尺寸切换布局，设备短边决定首次输入模式，后续优先使用浏览器偏好。单指书写与双指手势沿用 Excalidraw。 |
| 平板落掌书写 | [笔与触控](../src/pen.ts)、[连续书写测试](../test/pen.mjs) | 笔模式下手写和擦除优先。落笔时取消已进入绘图库的触点，忽略这些触点直到抬手，停笔后再生成预览。 |
| 图片互传 | [桌面置入](../src/DesktopImages.tsx)、[服务收图](../server/inbox.mjs)、[平板收图](../src/Inbox.tsx) | 电脑推送到暂存列表，平板选择后才替换草稿。收到回执仅表示设备已解码。 |
| 草稿和历史 | [临时预览](../server/preview.mjs)、[持久存储](../server/store.mjs) | 预览不写入历史。明确保存后保留 PNG、可编辑文件和记录。 |
| 桌面助手 | [会话适配器](../server/codex.mjs)、[进程通信](../server/rpc.mjs)、[只读取图](../integrations/codex/ink-relay/scripts/read.mjs) | 通过本机标准输入输出调用 Codex。会话忙碌或被占用时区分存档、关联和实际放入。 |
| Windows 托盘 | [托盘源码](../scripts/Tray.cs)、[打开目录](../server/folder.mjs) | 仅在手动触发截图时读取剪贴板，程序退出时终止子服务。 |

要接入其他助手，可以先参考 [测试替身](../test/browser.mjs)，为 `createRelay` 提供支持 `list` 和 `deliver` 的适配器。保持桌面端信息最小化，避免向平板提供通用文件读取或任意命令执行能力。
