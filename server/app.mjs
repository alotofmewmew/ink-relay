import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, stat, lstat } from "node:fs/promises";
import { join, extname } from "node:path";
import QRCode from "qrcode";
import { storage, checkImage, atomic, newId, validId } from "./store.mjs";
import { showInExplorer } from "./folder.mjs";
import { createInbox } from "./inbox.mjs";
import { previewCache } from "./preview.mjs";
import { codexAdapter } from "./codex.mjs";

const token = () => randomBytes(32).toString("base64url");
const json = (b) => JSON.parse(b.toString());
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
async function body(req, max = 1024) {
  let n = 0;
  const chunks = [];
  for await (const chunk of req) {
    n += chunk.length;
    if (n > max) throw Error("请求过大");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
const readOptional = async (path) =>
  readFile(path, "utf8").catch((e) => {
    if (e.code !== "ENOENT") throw e;
    return "";
  });

export async function createRelay({
  root,
  dist,
  addresses,
  adapter,
  hotkey = false,
  openFolder = showInExplorer,
}) {
  const files = await storage(root);
  const keyFile = join(root, "device.key");
  let device = await readOptional(keyFile);
  const createdFile = join(root, "created.json");
  let created = JSON.parse((await readOptional(createdFile)) || "[]");
  const agent = adapter || codexAdapter({ known: () => created, root });
  const inbox = createInbox();
  const streams = new Map();
  const hasPad = () => [...streams.values()].includes(false);
  const cache = previewCache(root);
  let closed = false;
  let pairing,
    preview,
    shot,
    busy = false;
  const broadcast = (data, role) => {
    for (const [res, isHost] of streams)
      if (role === undefined || isHost === role) res.write("data: " + JSON.stringify(data) + "\n\n");
  };
  function resetPreview(state) {
    preview = null;
    broadcast({ preview: "" }, true);
    return cache.publish(null, null, state);
  }
  function revoke() {
    device = "";
    pairing = null;
    inbox.clear();
    shot = undefined;
    for (const [res, isHost] of streams)
      if (!isHost) {
        streams.delete(res);
        res.end();
      }
    return resetPreview("offline");
  }
  function screenshot(bytes) {
    shot = { id: newId(), bytes: checkImage(bytes) };
    broadcast({ shot: shot.id });
  }
  let lastWrite = Date.now();
  const poll =
    hotkey &&
    setInterval(async () => {
      const path = join(root, "incoming.png");
      try {
        const { mtimeMs, size } = await stat(path);
        if (mtimeMs > lastWrite && size <= 16777216) {
          screenshot(await readFile(path));
          lastWrite = mtimeMs;
        }
      } catch {
        /* No new clipboard image yet. */
      }
    }, 650);
  const tick = setInterval(() => {
    if (hasPad()) void cache.heartbeat();
    for (const res of streams.keys()) res.write(": heartbeat\n\n");
  }, 15000);
  async function handle(req, res) {
    const send = (data, code = 200, mime = "application/json; charset=utf-8") => {
      res.writeHead(code, { "Content-Type": mime });
      res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    const fail = (msg, code = 400) => send({ error: msg }, code);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    const host = req.headers.host;
    const port = req.socket.localPort;
    const local = req.socket.localAddress === "127.0.0.1";
    const expected = req.socket.localAddress + ":" + port;
    if (host !== expected && !(local && host === "localhost:" + port)) return fail("地址不匹配", 403);
    const isHost = local && req.socket.remoteAddress === "127.0.0.1";
    const post = req.method === "POST";
    if (
      (req.headers.origin && req.headers.origin !== "http://" + host) ||
      (post && req.headers["x-ink-relay"] !== "1") ||
      (!post && req.method !== "GET")
    )
      return fail("禁止跨站请求", 403);
    const path = new URL(req.url, "http://" + host).pathname;
    if (!path.startsWith("/api/")) {
      const file = path === "/" ? "index.html" : path.slice(1);
      const type = types[extname(file)];
      if (!type || !/^([a-z0-9_.-]+\/)*[a-z0-9_.-]+$/i.test(file) || file.includes(".."))
        return fail("没有这个页面", 404);
      const data = await readFile(join(dist, file)).catch(() => null);
      if (!data) return fail("资源不可用", 404);
      if (file.startsWith("assets/") || file.startsWith("fonts/"))
        res.setHeader("Cache-Control", "private,max-age=86400");
      return send(data, 200, type);
    }
    const route = req.method + " " + path.slice(5);
    if (route === "POST pair") {
      const { code } = json(await body(req));
      if (!pairing || pairing.expires < Date.now() || code !== pairing.code)
        return fail("二维码已失效，请在电脑上重新配对", 403);
      await revoke();
      const next = token();
      await atomic(keyFile, next);
      device = next;
      res.setHeader(
        "Set-Cookie",
        "ink=" + device + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000"
      );
      broadcast({ paired: true }, true);
      return send({ ok: true });
    }
    const cookies = req.headers.cookie?.split(/; */) || [];
    if (!isHost && (!device || !cookies.includes("ink=" + device)))
      return fail("请扫描电脑上的配对码", 401);
    if (route === "GET info")
      return send({
        host: isHost,
        paired: !!device,
        shot: shot?.id,
        root: isHost ? root : undefined,
        hotkey: isHost && hotkey,
      });
    if (route === "GET events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", Connection: "keep-alive" });
      if (!isHost && !hasPad()) void resetPreview("pending");
      streams.set(res, isHost);
      res.on("close", () => {
        if (streams.delete(res) && !isHost && !hasPad() && !closed) void resetPreview("offline");
      });
      res.write(
        "data: " +
          JSON.stringify({
            hello: true,
            inbox: isHost ? undefined : inbox.list(),
            shot: shot?.id,
            paired: !!device,
            preview: isHost && preview?.id,
          }) +
          "\n\n"
      );
      return;
    }
    if (isHost && route === "POST qr") {
      const { address } = json(await body(req));
      const ip = addresses.includes(address) ? address : addresses[0];
      if (!ip) return fail("未检测到可用的局域网网卡");
      pairing = { code: token(), expires: Date.now() + 180000 };
      const url = "http://" + ip + ":" + port + "/";
      const qr = await QRCode.toDataURL(url + "#pair=" + pairing.code, { margin: 2, width: 300 });
      return send({ qr, url, addresses, ip });
    }
    if (isHost && route === "POST revoke") {
      await atomic(keyFile, "");
      await revoke();
      broadcast({ paired: false }, true);
      return send({ ok: true });
    }
    if (isHost && route === "POST inbox") {
      if (!device) return fail("请先配对手机或平板", 409);
      const session = device;
      const payload = json(await body(req, 48 * 1024 * 1024));
      if (device !== session) return fail("设备已切换，请重试", 409);
      let items;
      try {
        items = inbox.push(payload?.items);
      } catch {
        return fail("请发送 1 到 8 张有效 PNG，每批合计不超过 32 MiB");
      }
      broadcast({ inbox: inbox.list() }, false);
      return send({ connected: hasPad(), items });
    }
    if (isHost && route === "GET inbox") return send({ connected: hasPad(), items: inbox.list() });
    if (!isHost && route === "POST inbox/received") {
      const frame = inbox.find(json(await body(req)).id);
      if (!frame) return fail("图片已过期", 404);
      frame.received = true;
      return send({ ok: true });
    }
    if (!post && path.startsWith("/api/inbox/")) {
      const frame = inbox.find(path.slice("/api/inbox/".length));
      if (!frame) return fail("图片已过期", 404);
      return send(frame.bytes, 200, "image/png");
    }
    if (isHost && route === "POST shot") {
      screenshot(await body(req, 16777216));
      return send({ id: shot.id });
    }
    if (!post && path === "/api/shot/" + shot?.id && shot) return send(shot.bytes, 200, "image/png");
    if (route === "POST preview") {
      if (isHost) return fail("只接收移动端预览", 403);
      // Older iPad pages publish an unbound preview until their next reload.
      const target = req.headers["x-ink-target"] || null;
      if (target && target !== "~new" && !/^[a-z0-9_-]{1,128}$/i.test(target))
        return fail("预览目标无效");
      const session = device;
      const bytes = await body(req, 4 * 1024 * 1024);
      if (!hasPad() || device !== session) return fail("移动设备已断开", 409);
      const frame = bytes.length ? { id: newId(), bytes: checkImage(bytes) } : null;
      const update = cache.publish(frame, target);
      preview = frame;
      broadcast({ preview: preview?.id || "" }, true);
      await update;
      return send({ ok: true });
    }
    if (isHost && route === "GET preview" && preview) return send(preview.bytes, 200, "image/png");
    if (route === "GET targets") {
      try {
        return send(await agent.list());
      } catch {
        return fail("Codex 暂不可用，请检查登录与本机 CLI。画板仍可保存。", 503);
      }
    }
    if (route === "POST open-folder") {
      if (!isHost) return fail("仅限电脑端操作", 403);
      const input = json(await body(req));
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some((k) => k !== "id") ||
        ("id" in input && (typeof input.id !== "string" || !validId(input.id)))
      )
        return fail("无效的保存记录");
      const target = input.id ? join(root, "history", input.id + ".png") : root;
      if (input.id) {
        const file = await lstat(target).catch(() => null);
        if (!file?.isFile()) return fail("未找到该版本的图片，请刷新历史记录", 404);
      }
      try {
        await openFolder(target, !!input.id);
        return send({ ok: true });
      } catch {
        return fail("无法启动资源管理器，请复制保存路径手动打开", 503);
      }
    }
    if (route === "GET history") return send(await files.history());
    const match = path.match(/^\/api\/history\/(\d{13}-[a-f0-9]{8})\.(png|excalidraw)$/);
    if (match && !post)
      return send(
        await files.read(match[1], match[2]),
        200,
        match[2] === "png" ? "image/png" : "application/json"
      );
    if (route === "POST save") {
      const { png, scene, target } = json(await body(req, 48 * 1024 * 1024));
      if (busy) return fail("上一张正在保存，请稍后再试", 409);
      busy = true;
      try {
        const bytes = Buffer.from(png, "base64");
        const row = await files.save(bytes, scene);
        if (target) {
          let result;
          try {
            result = await agent.deliver(target, bytes, row.id);
          } catch {
            result = { state: "unconfirmed" };
          }
          Object.assign(row, result);
          await files.update(row);
          if (row.created) {
            created = [row.thread, ...created].slice(0, 5);
            await atomic(createdFile, JSON.stringify(created));
          }
        }
        broadcast({ saved: row });
        return send(row);
      } finally {
        busy = false;
      }
    }
    return fail("接口不可用", 404);
  }
  const servers = [];
  return {
    async listen(address, port) {
      const server = createServer((req, res) =>
        handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "请求处理失败，请检查图片大小和存储目录" }));
        })
      );
      await new Promise((ok, no) => server.once("error", no).listen(port, address, ok));
      servers.push(server);
      if (servers.length === 1) await cache.start();
      return server.address().port;
    },
    close() {
      closed = true;
      clearInterval(tick);
      if (poll) clearInterval(poll);
      for (const res of streams.keys()) res.end();
      for (const server of servers) {
        server.close();
        server.closeAllConnections();
      }
      if (servers.length) return resetPreview("offline");
    },
  };
}
