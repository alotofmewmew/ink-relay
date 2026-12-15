import { homedir, networkInterfaces } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRelay } from "./app.mjs";

const root = resolve(
  process.env.INK_RELAY_HOME || join(process.env.LOCALAPPDATA || homedir(), "InkRelay")
);
const dist = fileURLToPath(new URL("../dist", import.meta.url));
const addresses = Object.values(networkInterfaces())
  .flat()
  .filter(
    (i) =>
      i?.family === "IPv4" &&
      !i.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)
  )
  .map((i) => i.address);
const selected = process.env.INK_RELAY_IP;
if (selected && !addresses.includes(selected)) throw Error("INK_RELAY_IP 需要是本机的私有 IPv4 地址");
const lan = [];
const relay = await createRelay({
  root,
  dist,
  addresses: lan,
  hotkey: process.argv.includes("--hotkey"),
});
const port = await relay.listen("127.0.0.1", Number(process.env.INK_RELAY_PORT || 4862));
if (!process.argv.includes("--local"))
  for (const ip of new Set(selected ? [selected] : addresses)) {
    try {
      await relay.listen(ip, port);
      lan.push(ip);
    } catch {
      console.warn("连接网卡失败", ip);
    }
  }
console.log("Ink Relay  http://127.0.0.1:" + port + "/");
console.log("草图目录", root);
if (!lan.length) console.log("当前仅限本机使用");
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => relay.close());
