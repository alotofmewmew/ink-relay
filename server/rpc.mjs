import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import manifest from "../package.json" with { type: "json" };

let detected;
function executable(env) {
  if (env.INK_RELAY_CODEX) return env.INK_RELAY_CODEX;
  if (process.platform !== "win32") return "codex";
  if (detected && existsSync(detected)) return detected;
  for (const dir of (env.PATH || env.Path || "").split(";")) {
    if (isAbsolute(dir) && existsSync(join(dir, "codex.exe")))
      return (detected = join(dir, "codex.exe"));
  }
  // The Store desktop app does not always put its bundled CLI on the user's PATH.
  const ps = join(
    env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe"
  );
  const base = execFileSync(
    ps,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "(Get-AppxPackage -Name OpenAI.Codex).InstallLocation",
    ],
    { encoding: "utf8", windowsHide: true, timeout: 9000 }
  ).trim();
  if (!isAbsolute(base)) throw Error("未找到 Codex，请设置 INK_RELAY_CODEX");
  return (detected = join(base, "app", "resources", "codex.exe"));
}

export async function connect({ env = process.env, args = [], onEvent = () => {} } = {}) {
  const child = spawn(executable(env), ["app-server", "--listen", "stdio://", ...args], {
    windowsHide: true,
    env,
  });
  const pending = new Map();
  let seq = 0,
    stopped = false;
  const stop = (reason) => {
    stopped = true;
    for (const entry of pending.values()) entry.reject(reason);
    pending.clear();
  };
  child.on("error", stop);
  child.once("exit", () => stop(Error("Codex 服务已退出")));
  child.stderr.resume();
  child.stdin.on("error", stop);
  const send = (data) => child.stdin.write(JSON.stringify(data) + "\n");
  createInterface({ input: child.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.method) {
      if (msg.id != null) send({ id: msg.id, error: { code: -32601, message: "Unsupported request" } });
      else onEvent(msg);
      return;
    }
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.error) entry.reject(Error(msg.error.message));
    else entry.resolve(msg.result);
  });
  const call = (method, params = {}, ms = 25000) =>
    new Promise((resolve, reject) => {
      if (stopped) return reject(Error("Codex 未连接"));
      const id = ++seq;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(Error("Codex 超时 " + method));
      }, ms);
      pending.set(id, {
        resolve: (x) => {
          clearTimeout(timeout);
          resolve(x);
        },
        reject: (e) => {
          clearTimeout(timeout);
          reject(e);
        },
      });
      send({ id, method, params });
    });
  const close = () => {
    if (stopped) return;
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 1800);
    timer.unref();
    child.once("exit", () => clearTimeout(timer));
    stop(Error("连接已关闭"));
  };
  try {
    await call("initialize", {
      clientInfo: { name: "ink_relay", title: "Ink Relay", version: manifest.version },
    });
    send({ method: "initialized" });
    return { call, close, alive: () => !stopped };
  } catch (e) {
    close();
    throw e;
  }
}
