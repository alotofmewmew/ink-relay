import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { checkImage } from "../server/store.mjs";

const args = process.argv.slice(2);
async function run() {
  const port = Number(process.env.INK_RELAY_PORT || 4862);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("端口无效");
  const status = args.length === 1 && args[0] === "--status";
  if (!args.length || args.length > 8)
    throw Error("用法：node scripts/push.mjs 图片1.png [图片2.png …] 或 --status");
  const items = [];
  let total = 0;
  if (!status)
    for (const file of args) {
      const info = await stat(file);
      if (!info.isFile() || info.size > 16 * 1024 * 1024 || (total += info.size) > 32 * 1024 * 1024)
        throw Error("请使用单张不超过 16 MiB、合计不超过 32 MiB 的 PNG 文件");
      const bytes = checkImage(await readFile(file));
      items.push({ name: basename(file, extname(file)), png: bytes.toString("base64") });
    }
  const response = await fetch("http://127.0.0.1:" + port + "/api/inbox", {
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    ...(status
      ? {}
      : {
          method: "POST",
          headers: { "X-Ink-Relay": "1", "Content-Type": "application/json" },
          body: JSON.stringify({ items }),
        }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "手绘板服务不可用");
  console.log(JSON.stringify(result));
}
run().catch((e) => {
  console.error(e.cause?.code || e.message);
  process.exitCode = 1;
});
