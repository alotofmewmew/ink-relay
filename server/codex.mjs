import { basename, join } from "node:path";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { connect } from "./rpc.mjs";

const projectKey = (cwd) => createHash("sha256").update(cwd).digest("hex").slice(0, 16);
const clean = (value) =>
  String(value || "")
    .replace(/[\r\n\t]/g, " ")
    .slice(0, 72);
const describe = (t) => ({
  id: t.id,
  name: clean(t.name) || "未命名会话 · " + t.id.slice(-6),
  project: basename(t.cwd) || t.cwd,
  updated: t.updatedAt,
});

// Keep the RPC surface private. Clients receive only names and opaque selectors.
// Reopen after each write so a long-lived process never reuses a stale prompt.
export function codexAdapter({ open = connect, known = () => [], root } = {}) {
  const targets = new Map(),
    projects = new Map();
  async function withServer(fn) {
    const rpc = await open();
    try {
      return await fn(rpc.call);
    } finally {
      rpc.close();
    }
  }
  async function list() {
    return withServer(async (call) => {
      const { data } = await call("thread/list", {
        limit: 40,
        sortKey: "updated_at",
        archived: false,
        sourceKinds: ["cli", "vscode", "appServer"],
      });
      const available = data.filter((t) => t.cwd && t.id && !t.ephemeral);
      projects.clear();
      for (const t of available) projects.set(projectKey(t.cwd), t.cwd);
      const recent = available.slice(0, 5).map(describe);
      targets.clear();
      for (const t of recent) targets.set(t.id, t);
      // A new silent thread may be missing from Codex's sidebar until its first turn.
      const created = [];
      for (const t of known().slice(0, 5)) {
        if (!targets.has(t.id) && !available.some((x) => x.id === t.id)) {
          created.push(t);
          targets.set(t.id, t);
        }
      }
      return {
        recent,
        created,
        projects: [...projects].map(([id, cwd]) => ({ id, name: basename(cwd) || cwd })),
      };
    });
  }
  async function deliver(target, png, stamp) {
    const existing = targets.get(target.id),
      cwd = projects.get(target.project);
    if (!existing && !cwd) throw Error("选择已过期，请刷新会话列表");
    return withServer(async (call) => {
      let thread;
      if (existing) {
        const threadId = existing.id;
        const { thread: meta } = await call("thread/read", { threadId, includeTurns: false });
        const { data } = await call("thread/turns/list", { threadId, limit: 1, sortDirection: "desc" });
        if (meta.status?.type === "active" || data[0]?.status === "inProgress") return { state: "busy" };
        try {
          ({ thread } = await call("thread/resume", { threadId, excludeTurns: true }));
        } catch (e) {
          if (!root || !/already has an active writer/i.test(e.message)) throw e;
          // A separate desktop writer owns this conversation. A stored reference
          // does not modify its ongoing turn and must never be shown as injected.
          await call("thread/attachment/add", {
            threadId,
            attachmentType: "ink_relay",
            identityKey: stamp,
            payload: { path: join(root, "history", stamp + ".png"), title: "Ink Relay · " + stamp },
          });
          return { state: "linked", thread: existing };
        }
        if (thread.status?.type !== "idle") return { state: "busy" };
      } else {
        if (!(await stat(cwd)).isDirectory()) throw Error("项目不可用");
        ({ thread } = await call("thread/start", { cwd, ephemeral: false }));
      }
      const threadId = thread.id;
      const label =
        "手绘草图 · " +
        new Date().toLocaleString("zh-CN", {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
      // No turn/start, queue, keyboard automation or instruction inferred from the image.
      await call("thread/inject_items", {
        threadId,
        items: [
          {
            type: "message",
            role: "user",
            content: [
              { type: "input_text", text: "[Ink Relay · " + stamp + "]" },
              { type: "input_image", image_url: "data:image/png;base64," + png.toString("base64") },
            ],
          },
        ],
      });
      if (!existing) await call("thread/name/set", { threadId, name: label }).catch(() => {});
      const item = existing || { ...describe(thread), name: label };
      targets.set(threadId, item);
      return { state: "placed", thread: item, created: !existing };
    });
  }
  return { list, deliver };
}
