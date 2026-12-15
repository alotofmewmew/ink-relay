# 安全与隐私 · Security and privacy

Ink Relay 面向自己的 Windows 电脑和可信平板。请在可信的私人网络中使用，避免在公共 Wi-Fi、多人共用电脑或公司共享网络上运行。

## 使用前先了解

- 仅在电脑试用时，运行 `npm.cmd start -- --local`。该模式只监听回环地址，本机进程仍能访问管理端。
- 托盘和普通 `npm start` 默认监听电脑的私有 IPv4 地址，可能包括虚拟网卡。可以用 `INK_RELAY_IP` 限定实际使用的网卡。HTTP 没有传输加密。不要开放公网端口、配置端口转发或把链接发给陌生人。
- 配对二维码含一次性凭据，3 分钟后过期。不要公开它的截图。配对成功后，浏览器会保留 Cookie。只配对自己的设备。丢失设备时，在电脑的配对窗口解除配对。
- 已配对设备可以读取保存历史、接收图片、查看最近项目和会话名称、保存草图并请求放图。解除配对无法擦除对方已下载的内容或浏览器草稿。
- 只打开来源可信的文件，尤其是可编辑的 Excalidraw 场景。不要把第三方文件或图片里的文字当作执行指令。上游有一条[尚未审核的导入报告](https://github.com/advisories/ghsa-v2vq-3h6w-9r3c)，对当前集成的影响尚未确认。npm 审计不能覆盖全部风险。

## 数据留在哪里

| 位置 | 内容和保留方式 |
| --- | --- |
| 浏览器 | 当前可编辑草稿、最近颜色和配对状态。清除网站数据前先保存需要的版本。 |
| Windows 数据目录 | 默认在 `%LOCALAPPDATA%\InkRelay`。包含设备凭据、最近文件、历史画布、目标会话记录和可能留存的托盘截图。历史不会自动清理。请勿放入源码目录、共享目录或公开备份。 |
| 实时预览 | iPad 画板打开时，未保存的画面也会同步到电脑。服务临时保留预览，断开连接后清理。异常退出可能有残留。电脑网页的画布是独立的。 |
| 收图 | 服务在内存中暂存最近的图片，退出、重新配对或解除配对会清空。已经选作底图的副本可能还在本地草稿中。 |
| Codex | 使用技能读取或把图放入会话后，后续请求可能把图传给本机配置的模型服务。已经进入会话的内容不会随本地历史的删除而撤回。 |

未指定目标时，任一本机会话都可以通过技能请求 iPad 预览。选中会话后，技能按会话编号筛选。这个筛选无法阻止同一 Windows 账户下的其他程序读取文件。无需 AI 时只使用画板和「仅保存」。

## 反馈问题

普通问题请使用虚构图片和脱敏步骤。安全问题如有 GitHub 私密报告入口，请使用该入口。若暂未开放，可先发一条仅请求私下联系的 Issue。请勿公开敏感细节、真实会话、配对链接、凭据或完整日志。个人项目按精力维护，无法承诺修复时间。

## English summary

Use your own devices on a trusted LAN. The default server uses unencrypted HTTP on private IPv4 interfaces. Never expose it to the internet. For a PC-only trial use `npm.cmd start -- --local`. The loopback management endpoint trusts local processes.

Treat the pairing QR code and data folder as private. Revoke a lost device from the PC. Paired devices can see history, receive images and access conversation controls. Unsaved iPad previews sync automatically. Any local thread may ask the skill for an unassigned preview. A selected thread limits skill lookup only. Saved history persists until you remove it. Model requests may include artwork after you use Codex. Open only trusted scene files.

Use private vulnerability reporting if available. Otherwise request a private contact in an issue without posting sensitive details. Please remove credentials, personal paths, images, QR codes and session information from all public reports.
