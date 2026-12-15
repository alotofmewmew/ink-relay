import { mkdir, readdir, unlink, utimes } from "node:fs/promises";
import { join } from "node:path";
import { atomic, validId } from "./store.mjs";

// Only one preview is current. Give every frame its own filename so a view_image
// call delayed by a target change can never open the next conversation's frame.
export function previewCache(root) {
  const dir = join(root, "preview");
  const manifest = join(dir, "current.json");
  let last,
    pending = Promise.resolve();
  function enqueue(work) {
    const result = pending.then(work);
    pending = result.catch((e) => console.warn("无法更新临时预览，请检查数据目录", e.code, e.syscall));
    return result;
  }
  const remove = async (file) =>
    unlink(file).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  function start() {
    return enqueue(async () => {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await atomic(manifest, JSON.stringify({ state: "offline" }));
      for (const name of await readdir(dir)) {
        if (name.endsWith(".png") && validId(name.slice(0, -4))) await remove(join(dir, name));
      }
    });
  }
  function publish(frame, target = null, state = frame ? "draft" : "empty") {
    return enqueue(async () => {
      const next = frame && join(dir, frame.id + ".png");
      if (next) await atomic(next, frame.bytes);
      try {
        await atomic(manifest, JSON.stringify({ state, id: frame?.id, target }));
      } catch (e) {
        if (next) await remove(next);
        throw e;
      }
      const old = last;
      last = next;
      if (old) await remove(old);
    });
  }
  function heartbeat() {
    return enqueue(async () => {
      const now = new Date();
      await utimes(manifest, now, now);
    });
  }
  return { start, publish, heartbeat };
}
