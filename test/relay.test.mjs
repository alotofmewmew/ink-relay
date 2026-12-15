import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import QRCode from "qrcode";
import { createRelay } from "../server/app.mjs";
import { codexAdapter } from "../server/codex.mjs";
import { readBoard } from "../integrations/codex/ink-relay/scripts/read.mjs";
import { storage } from "../server/store.mjs";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const scene = { type: "excalidraw", elements: [{ type: "rectangle" }], files: {} };
async function directory(t) {
  const root = await mkdtemp(join(tmpdir(), "ink-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
test("recent list is bounded, project IDs are opaque and busy threads get no input", async () => {
  const messages = [];
  const adapter = codexAdapter({
    open: async () => ({
      close() {},
      async call(method) {
        messages.push(method);
        if (method === "thread/list")
          return {
            data: Array.from({ length: 8 }, (_, i) => ({
              id: String(i),
              cwd: join(tmpdir(), "example"),
              name: "title",
            })),
          };
        if (method === "thread/read") return { thread: { status: { type: "notLoaded" } } };
        if (method === "thread/turns/list") return { data: [{ status: "inProgress" }] };
        throw Error("unexpected " + method);
      },
    }),
  });
  const list = await adapter.list();
  assert.equal(list.recent.length, 5);
  assert.equal(list.projects.length, 1);
  assert.ok(!JSON.stringify(list).includes("cwd"));
  await assert.rejects(adapter.deliver({ id: "7" }));
  await assert.rejects(adapter.deliver({ project: "not a listed project" }));
  assert.deepEqual(await adapter.deliver({ id: "1" }), { state: "busy" });
  assert.deepEqual(messages, ["thread/list", "thread/read", "thread/turns/list"]);
});
test("history keeps earlier versions, traversal and invalid images are rejected", async (t) => {
  const root = await directory(t);
  const store = await storage(root);
  await assert.rejects(store.save(Buffer.from("not png"), scene));
  const bytes = Buffer.from(png, "base64");
  const a = await store.save(bytes, scene);
  await store.save(bytes, { ...scene, elements: [{ type: "line" }] });
  assert.deepEqual(JSON.parse(await store.read(a.id, "excalidraw")), scene);
  assert.equal(JSON.parse(await readFile(join(root, "latest.excalidraw"))).elements[0].type, "line");
  assert.equal((await store.history()).length, 2);
  assert.throws(() => store.read("../invalid", "png"));
});
test("LAN needs a single-use code, host-only actions stay local, failed delivery preserves artwork", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ink-connect-"));
  const ip = "127.0.0.2";
  const opened = [];
  const relay = await createRelay({
    root,
    dist: resolve("dist"),
    addresses: [ip],
    openFolder: async (...args) => {
      opened.push(args);
    },
    adapter: {
      deliver: async () => {
        throw Error("unavailable");
      },
    },
  });
  t.after(async () => {
    await relay.close();
    await rm(root, { recursive: true, force: true });
  });
  const port = await relay.listen("127.0.0.1", 0);
  await relay.listen(ip, port);
  const host = "http://127.0.0.1:" + port + "/api/",
    pad = "http://" + ip + ":" + port + "/api/";
  const post = (url, payload = {}, extra = {}) =>
    fetch(url, {
      method: "POST",
      headers: { "X-Ink-Relay": "1", ...extra },
      body: JSON.stringify(payload),
    });
  assert.equal((await fetch(pad + "history")).status, 401);
  assert.equal((await post(host + "qr", {}, { Origin: "http://foreign.invalid" })).status, 403);
  assert.equal((await fetch(host + "revoke", { method: "POST" })).status, 403);
  const batch = {
    items: [
      { name: "one", png },
      { name: "two", png },
    ],
  };
  assert.equal((await post(host + "inbox", batch)).status, 409);
  let code;
  const original = QRCode.toDataURL;
  QRCode.toDataURL = async (url) => {
    code = url.split("#pair=")[1];
    return "mock";
  };
  try {
    assert.ok((await post(host + "qr")).ok);
  } finally {
    QRCode.toDataURL = original;
  }
  const pair = await post(pad + "pair", { code });
  const cookie = pair.headers.get("set-cookie").split(";")[0];
  assert.equal((await post(pad + "pair", { code })).status, 403);
  const info = await (await fetch(pad + "info", { headers: { cookie } })).json();
  assert.equal(info.host, false);
  assert.equal(info.root, undefined);
  assert.ok(!(await post(pad + "qr", {}, { cookie })).ok);
  assert.ok(!(await post(pad + "shot", {}, { cookie })).ok);
  const publish = (bytes, target) =>
    fetch(pad + "preview", {
      method: "POST",
      headers: { cookie, "X-Ink-Relay": "1", ...(target ? { "X-Ink-Target": target } : {}) },
      body: bytes,
    });
  const read = (thread = "first") => readBoard({ root, thread });
  const stream = await fetch(pad + "events", { headers: { cookie } });
  const bytes = Buffer.from(png, "base64");
  assert.equal((await post(pad + "inbox", batch, { cookie })).status, 404);
  const pushed = await (await post(host + "inbox", batch)).json();
  assert.equal(pushed.connected, true);
  assert.equal(pushed.items.length, 2);
  const { id } = pushed.items[0];
  assert.equal((await fetch(pad + "inbox/" + id)).status, 401);
  assert.deepEqual(
    Buffer.from(await (await fetch(pad + "inbox/" + id, { headers: { cookie } })).arrayBuffer()),
    bytes
  );
  assert.equal((await post(pad + "inbox/received", { id }, { cookie })).status, 200);
  assert.equal((await post(host + "inbox", { items: [{ png }, { png: "invalid" }] })).status, 400);
  const accepted = await (await fetch(host + "inbox")).json();
  assert.equal(accepted.items.length, 2);
  assert.deepEqual(
    accepted.items.map((item) => item.received),
    [true, false]
  );
  assert.equal((await post(host + "inbox", { items: Array(9).fill({ png }) })).status, 400);
  assert.equal((await post(host + "inbox", { items: Array(8).fill({ png }) })).status, 200);
  assert.equal((await fetch(pad + "inbox/" + id, { headers: { cookie } })).status, 404);
  assert.equal((await post(host + "preview")).status, 403);
  assert.equal((await publish(bytes, "../path")).status, 400);
  assert.equal((await publish(bytes)).status, 200);
  const initial = await read();
  assert.equal(initial.status, "draft");
  assert.equal(initial.images[0].scope, "unbound");
  assert.deepEqual(await readFile(initial.images[0].path), bytes);
  assert.equal((await fetch(pad + "preview", { headers: { cookie } })).ok, false);
  assert.equal((await fetch(host + "preview")).status, 200);
  assert.equal((await publish(bytes, "first")).status, 200);
  await assert.rejects(readFile(initial.images[0].path), { code: "ENOENT" });
  assert.equal((await read()).images[0].scope, "thread");
  assert.deepEqual(await read("second"), { status: "other-thread", images: [] });
  assert.equal((await publish(bytes, "~new")).status, 200);
  assert.equal((await read()).status, "new-thread");
  assert.equal((await publish(Buffer.alloc(0))).status, 200);
  assert.deepEqual(await read(), { status: "empty", images: [] });
  assert.equal((await fetch(host + "preview")).status, 404);
  assert.deepEqual(await (await fetch(host + "history")).json(), []);
  await assert.rejects(readFile(join(root, "latest.png")), { code: "ENOENT" });
  const saved = await (await post(pad + "save", { png, scene, target: { id: "x" } }, { cookie })).json();
  assert.equal(saved.state, "unconfirmed");
  assert.equal((await post(pad + "open-folder", { id: saved.id }, { cookie })).status, 403);
  assert.equal((await post(host + "open-folder", { path: "any" })).status, 400);
  assert.equal((await post(host + "open-folder", { id: "../device.key" })).status, 400);
  assert.equal((await post(host + "open-folder", { id: "1000000000000-00000000" })).status, 404);
  assert.equal((await fetch(host + "open-folder")).status, 404);
  assert.deepEqual(opened, []);
  assert.equal((await post(host + "open-folder")).status, 200);
  assert.equal((await post(host + "open-folder", { id: saved.id })).status, 200);
  assert.deepEqual(opened, [
    [root, false],
    [join(root, "history", saved.id + ".png"), true],
  ]);
  assert.equal((await readFile(join(root, "latest.png"))).toString("base64"), png);
  assert.equal((await publish(bytes)).status, 200);
  const live = await read();
  await post(host + "revoke");
  await stream.body.cancel();
  assert.deepEqual((await (await fetch(host + "inbox")).json()).items, []);
  await assert.rejects(readFile(live.images[0].path), { code: "ENOENT" });
  assert.equal((await fetch(host + "preview")).status, 404);
  assert.deepEqual(await read(), { status: "offline", images: [] });
  assert.equal((await publish(bytes)).status, 401);
  assert.equal((await fetch(pad + "history", { headers: { cookie } })).status, 401);
});
