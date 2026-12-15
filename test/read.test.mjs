import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, rm, utimes, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { previewCache } from "../server/preview.mjs";
import { newId } from "../server/store.mjs";
import { findSketches, readBoard } from "../integrations/codex/ink-relay/scripts/read.mjs";
import QRCode from "qrcode";

test("read only the exact thread, skip saved and other images, deduplicate, never use global latest", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ink-session-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const history = join(root, "history");
  await mkdir(history);
  const a = await QRCode.toBuffer("a"),
    b = await QRCode.toBuffer("b");
  async function add(n, thread, state, bytes) {
    const id = "179735384099" + n + "-abcdef12";
    await writeFile(join(history, id + ".json"), JSON.stringify({ id, thread: { id: thread }, state }));
    if (bytes) await writeFile(join(history, id + ".png"), bytes);
    return join(history, id + ".png");
  }
  await writeFile(join(root, "latest.png"), a);
  const first = await add(1, "one", "placed", a);
  await add(2, "one", "linked", b);
  const last = await add(3, "one", "linked", b);
  await add(4, "other", "linked");
  await add(5, "one", "saved");
  await add(6, "one", "unconfirmed");
  assert.deepEqual(
    (await findSketches({ root, thread: "one" })).map((i) => i.path),
    [last]
  );
  assert.deepEqual(
    (await findSketches({ root, thread: "one", count: 5 })).map((i) => i.path),
    [last, first]
  );
  assert.deepEqual(await findSketches({ root, thread: "none" }), []);
  await assert.rejects(findSketches({ root, thread: "" }));
  await assert.rejects(findSketches({ root, thread: "one", count: 11 }));
  const cache = previewCache(root);
  await cache.start();
  const read = (options = {}) => readBoard({ root, thread: "one", ...options });
  assert.equal((await read()).status, "offline");
  assert.equal((await read()).images[0].path, last);
  await cache.publish(null, null, "pending");
  assert.deepEqual(await read(), { status: "pending", images: [] });
  await cache.publish({ id: newId(), bytes: a });
  assert.equal((await read()).images[0].state, "draft");
  assert.equal((await read({ history: true })).images[0].path, last);
  await assert.rejects(read({ thread: "" }));
  await cache.publish(null);
  assert.deepEqual(await read(), { status: "empty", images: [] });
  const id = newId();
  await Promise.all([cache.publish({ id: newId(), bytes: a }), cache.publish({ id, bytes: b }, "one")]);
  assert.equal((await read()).images[0].path, join(root, "preview", id + ".png"));
  assert.equal((await readdir(join(root, "preview"))).length, 2);
  const manifest = join(root, "preview", "current.json");
  await utimes(manifest, 1, 1);
  assert.equal((await read()).status, "offline");
  await cache.heartbeat();
  assert.equal((await read()).status, "draft");
  await writeFile(manifest, JSON.stringify({ state: "draft", id: "../latest", target: null }));
  await assert.rejects(read());
  await previewCache(root).start();
  assert.deepEqual(await readdir(join(root, "preview")), ["current.json"]);
});
