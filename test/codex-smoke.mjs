// No real user state, API keys or upstream model. Only a loopback test double.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { codexAdapter } from "../server/codex.mjs";
import { connect } from "../server/rpc.mjs";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const home = await mkdtemp(join(tmpdir(), "ink-relay-"));
const env = {
  ...process.env,
  CODEX_HOME: home,
  NO_PROXY: "127.0.0.1,localhost",
  no_proxy: "127.0.0.1,localhost",
};
for (const key of Object.keys(env)) if (/^(OPENAI_|CODEX_(?!HOME)|CHATGPT_)/.test(key)) delete env[key];
const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
let received = [],
  turns = 0;
const mock = createServer(async (req, res) => {
  const buffers = [];
  for await (const b of req) buffers.push(b);
  if (req.url.endsWith("/responses")) {
    received.push(Buffer.concat(buffers).toString());
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const type of ["response.created", "response.completed"])
      res.write(
        "data: " +
          JSON.stringify({ type, response: { id: "test", status: "completed", output: [] } }) +
          "\n\n"
      );
  }
  res.end();
});
mock.listen(0, "127.0.0.1");
await once(mock, "listening");
const args = [
  "-c",
  'model_provider="relaytest"',
  "-c",
  'model="gpt-5.4"',
  "-c",
  'model_providers.relaytest={name="Stub",base_url="http://127.0.0.1:' +
    mock.address().port +
    '/v1",wire_api="responses",supports_websockets=false,requires_openai_auth=false}',
];
let completed = 0;
const open = () =>
  connect({
    env,
    args,
    onEvent: (e) => {
      if (e.method === "turn/started") turns++;
      if (e.method === "turn/completed") completed++;
    },
  });
let rpc;
try {
  rpc = await open();
  const { thread } = await rpc.call("thread/start", {
    cwd: home,
    ephemeral: false,
    approvalPolicy: "never",
    sandbox: "read-only",
  });
  const threadId = thread.id;
  console.log("isolated thread", thread.status, thread.source);
  await rpc.call("thread/inject_items", {
    threadId,
    items: [
      {
        type: "message",
        role: "user",
        content: [
          { type: "input_text", text: "[Ink Relay] Sketch #1" },
          { type: "input_image", image_url: image },
        ],
      },
    ],
  });
  await rpc.call("thread/name/set", { threadId, name: "Sketch" });
  await delay(500);
  rpc.close();
  await delay(700);
  rpc = await open();
  await rpc.call("thread/resume", { threadId, excludeTurns: true });
  assert.equal(turns, 0);
  assert.equal(received.length, 0);
  await rpc.call("turn/start", { threadId, input: [{ type: "text", text: "test-follow-up" }] });
  for (let i = 0; i < 80 && !received.length; i++) await delay(100);
  assert.ok(received.some((x) => x.includes(image) && x.includes("test-follow-up")));
  console.log("PASS: silent until next explicit input; image present in next request");
  async function finished(n) {
    for (let i = 0; i < 60 && completed < n; i++) await delay(100);
    assert.equal(completed, n);
  }
  await finished(1);
  const bridge = codexAdapter({ open, root: home });
  const list = await bridge.list();
  assert.ok(list.recent.some((t) => t.id === threadId));
  const bytes = Buffer.from(image.split(",")[1], "base64");
  const linked = await bridge.deliver({ id: threadId }, bytes, "linked-file");
  assert.equal(linked.state, "linked");
  const links = await rpc.call("thread/attachment/list", { threadId });
  assert.ok(JSON.stringify(links).includes("linked-file.png"));
  assert.equal(received.length, 1);
  console.log("PASS: occupied thread got only a file association, no new turn");
  rpc.close();
  await delay(1000);
  const placed = await bridge.deliver({ id: threadId }, bytes, "existing-2");
  assert.equal(placed.state, "placed");
  assert.equal(received.length, 1);
  await delay(1000);
  rpc = await open();
  await rpc.call("thread/resume", { threadId, excludeTurns: true });
  await rpc.call("turn/start", { threadId, input: [{ type: "text", text: "reload-client" }] });
  await finished(2);
  assert.ok(received.at(-1).includes("existing-2"));
  console.log("PASS: existing session after reload");
  const added = await bridge.deliver({ project: list.projects[0].id }, bytes, "new-1");
  assert.ok(added.created && added.thread.id !== threadId);
  await delay(900);
  const again = await bridge.deliver({ id: added.thread.id }, bytes, "new-2");
  assert.equal(again.state, "placed");
  assert.equal(received.length, 2);
  await delay(900);
  await rpc.call("thread/resume", { threadId: added.thread.id, excludeTurns: true });
  await rpc.call("turn/start", {
    threadId: added.thread.id,
    input: [{ type: "text", text: "new-client" }],
  });
  await finished(3);
  assert.ok(received.at(-1).includes("new-1") && received.at(-1).includes("new-2"));
  console.log("PASS: new thread with multiple images");
} finally {
  rpc?.close();
  mock.close();
  mock.closeAllConnections();
  await delay(1100);
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
}
