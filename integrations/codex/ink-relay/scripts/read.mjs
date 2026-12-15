import { readdir, readFile, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

function defaultRoot() {
  if (process.env.INK_RELAY_HOME) return resolve(process.env.INK_RELAY_HOME);
  if (process.platform !== "win32") return join(homedir(), "InkRelay");
  // Windows sandbox sessions redirect LOCALAPPDATA. The tray runs under the desktop profile.
  const local = process.env.LOCALAPPDATA;
  const base = local && !local.includes("#!sandbox.") ? local : join(homedir(), "AppData", "Local");
  return join(base, "InkRelay");
}
function checkThread(thread) {
  if (!thread || !/^[a-z0-9_-]+$/i.test(thread)) throw Error("当前环境没有可用的 Codex 会话编号");
}

// Read one immutable preview. A subsequent frame may replace it while we're
// checking the file. Retry that race without ever guessing a filename.
async function current(root, thread) {
  const dir = join(root, "preview");
  const manifest = join(dir, "current.json");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const meta = await lstat(manifest);
      if (!meta.isFile() || meta.size > 1024) throw Error("预览记录异常");
      if (Date.now() - meta.mtimeMs > 45000) return { status: "offline", images: [] };
      const raw = await readFile(manifest, "utf8");
      const { state, target, id } = JSON.parse(raw);
      if (state === "offline" || state === "pending") return { status: state, images: [] };
      if (target === "~new") return { status: "new-thread", images: [] };
      if (target !== null && target !== thread) return { status: "other-thread", images: [] };
      if (state === "empty") return { status: "empty", images: [] };
      if (state !== "draft" || typeof id !== "string" || !/^\d{13}-[a-f0-9]{8}$/.test(id))
        throw Error("预览记录异常");
      const path = join(dir, id + ".png");
      const file = await lstat(path);
      if (!file.isFile() || file.size > 4 * 1024 * 1024) throw Error("草稿图片异常");
      const bytes = await readFile(path);
      if (bytes.length < 24 || bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an)
        throw Error("草稿不是 PNG");
      if (raw !== (await readFile(manifest, "utf8"))) continue;
      return {
        status: "draft",
        images: [
          {
            path,
            state,
            scope: target === null ? "unbound" : "thread",
            time: new Date(Number(id.slice(0, 13))).toISOString(),
            width: bytes.readUInt32BE(16),
            height: bytes.readUInt32BE(20),
          },
        ],
      };
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      if (e.path === manifest) return { status: "offline", images: [] };
    }
  }
  return { status: "pending", images: [] };
}

export async function readBoard({
  root = defaultRoot(),
  thread = process.env.CODEX_THREAD_ID,
  count = 1,
  history = false,
} = {}) {
  checkThread(thread);
  if (history || count !== 1)
    return { status: "history", images: await findSketches({ root, thread, count }) };
  const result = await current(root, thread);
  if (result.status === "offline") result.images = await findSketches({ root, thread });
  return result;
}

export async function findSketches({
  root = defaultRoot(),
  thread = process.env.CODEX_THREAD_ID,
  count = 1,
} = {}) {
  checkThread(thread);
  if (!Number.isInteger(count) || count < 1 || count > 10) throw Error("数量须为 1 至 10 的整数");
  const dir = join(root, "history");
  const items = [],
    seen = new Set();
  const files = await readdir(dir, { withFileTypes: true }).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const ids = files
    .filter((f) => f.isFile() && /^\d{13}-[a-f0-9]{8}\.json$/.test(f.name))
    .map((f) => f.name.slice(0, -5))
    .sort()
    .reverse();
  for (const id of ids) {
    let row;
    try {
      row = JSON.parse(await readFile(join(dir, id + ".json"), "utf8"));
    } catch (e) {
      if (e instanceof SyntaxError || e.code === "ENOENT") continue;
      throw e;
    }
    if (row?.thread?.id !== thread || row.id !== id || !["linked", "placed"].includes(row.state))
      continue;
    const path = join(dir, id + ".png");
    const file = await lstat(path);
    if (!file.isFile() || file.size > 16 * 1024 * 1024) throw Error("关联图片异常，无法读取");
    const bytes = await readFile(path);
    if (bytes.length < 24 || bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an)
      throw Error("关联文件不是 PNG");
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (seen.has(sha)) continue;
    seen.add(sha);
    items.push({
      path,
      state: row.state,
      time: new Date(Number(id.slice(0, 13))).toISOString(),
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    });
    if (items.length === count) break;
  }
  return items;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const history = args[0] === "--history" || args[0] === "--count";
    if (args[0] === "--history") args.shift();
    if (args.length && (args.length !== 2 || args[0] !== "--count"))
      throw Error("仅支持 --history 和 --count 1 至 10");
    console.log(JSON.stringify(await readBoard({ history, count: args.length ? Number(args[1]) : 1 })));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
