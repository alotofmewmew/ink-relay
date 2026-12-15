import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("local trial starts without Codex, skips pairing and saves a sketch", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ink-local-"));
  const child = spawn(process.execPath, ["server/index.mjs", "--local"], {
    windowsHide: true,
    env: {
      ...process.env,
      INK_RELAY_HOME: root,
      INK_RELAY_PORT: "0",
      INK_RELAY_IP: "",
      INK_RELAY_CODEX: join(root, "unavailable.exe"),
    },
  });
  const ended = once(child, "exit");
  t.after(async () => {
    child.kill();
    await ended;
    await rm(root, { recursive: true, force: true });
  });
  const [log] = await once(child.stdout, "data", { signal: AbortSignal.timeout(10000) });
  const base = log.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  assert.ok(base);
  const request = (path, body) =>
    fetch(
      base + "api/" + path,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "X-Ink-Relay": "1" },
            body: JSON.stringify(body),
          }
    );
  const info = await (await request("info")).json();
  assert.ok(info.host && !info.paired && !info.hotkey);
  assert.equal((await request("qr", {})).status, 400);
  assert.equal((await request("targets")).status, 503);
  const saved = await request("save", {
    png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    scene: { type: "excalidraw", elements: [{ type: "rectangle" }], files: {} },
  });
  assert.equal((await saved.json()).state, "saved");
  assert.equal((await (await request("history")).json()).length, 1);
});
