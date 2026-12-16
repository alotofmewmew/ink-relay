import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { desktopImages } from "./desktop.mjs";
import { desktopPalette, expectPaint } from "./palette.mjs";
import { continuousWriting } from "./pen.mjs";
import { phoneBoard } from "./mobile.mjs";
import { chromium } from "playwright-core";
import { mkdtemp, mkdir, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { createRelay } from "../server/app.mjs";
import QRCode from "qrcode";
import { readBoard } from "../integrations/codex/ink-relay/scripts/read.mjs";
async function waitBoard(status, id = thread.id) {
  let result;
  for (let i = 0; i < 60; i++) {
    result = await readBoard({ root, thread: id });
    if (result.status === status) return result.images[0];
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail("Expected " + status + ", saw " + result.status);
}

// A new preview replaces the previous file. Recheck thread scope on each
// attempt instead of holding a path across asynchronous history operations.
async function draftBytes(previous) {
  for (let i = 0; i < 60; i++) {
    const frame = await waitBoard("draft");
    try {
      const bytes = await readFile(frame.path);
      if (!previous || !bytes.equals(previous)) return bytes;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail("No readable updated draft");
}

const root = await mkdtemp(join(tmpdir(), "ink-web-"));
await mkdir("test-results", { recursive: true });
const remote = "127.0.0.2";
const thread = { id: "test-id", name: "导航栏调整", project: "示例项目", updated: 1720000000 };
const calls = [];
const opened = [];
const adapter = {
  list: async () => ({ recent: [thread], created: [], projects: [{ id: "p", name: "示例项目" }] }),
  deliver: async (target) => {
    calls.push(target);
    return { state: target.id ? "linked" : "placed", thread };
  },
};
const relay = await createRelay({
  root,
  dist: resolve(process.env.INK_RELAY_TEST_DIST || "dist"),
  addresses: [remote],
  openFolder: async (...args) => {
    opened.push(args);
  },
  adapter,
});
const original = QRCode.toDataURL;
let pairingURL;
QRCode.toDataURL = (url, ...opts) => {
  pairingURL = url;
  return original(url, ...opts);
};
const port = await relay.listen("127.0.0.1", 0);
await relay.listen(remote, port);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
let host, pad;
const errors = [];
const btn = (p, name) => p.getByRole("button", { name, exact: true });
async function shot(page, name) {
  await page.screenshot({ path: "test-results/" + name + ".png" });
}
async function prepare(touch, mobile = false) {
  const page = await browser.newPage({
    hasTouch: touch,
    isMobile: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 850 },
  });
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("error", e.message.slice(0, 180));
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("esm.sh")) console.log(m.text().slice(0, 160));
  });
  page.on("requestfailed", (r) => {
    if (!r.url().startsWith("data:") && !r.url().endsWith("/api/events"))
      console.log("Failed", r.url().slice(0, 100));
  });
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith("http://127.0.0.")) errors.push(r.url());
  });
  return page;
}
async function widths(page, role) {
  const sizes =
    role === "host" ? [320, 350, 371, 390, 768, 1280, 1920, 2560] : [390, 768, 1280, 1920, 2560];
  for (const w of sizes) {
    await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
    await page.waitForTimeout(650);
    const dims = await page.evaluate(() => {
      const m = document.querySelector("main").getBoundingClientRect();
      const c = document.querySelector(".excalidraw canvas").getBoundingClientRect();
      const out = [
        ...document.querySelectorAll(
          ".app>header button, .app>footer button,.excalidraw button,.excalidraw label"
        ),
      ]
        .filter((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
        })
        .map((x) => x.title || x.className);
      return [
        document.documentElement.scrollWidth,
        Math.round(m.width),
        Math.round(c.width),
        out.length,
      ];
    });
    console.log(role, w, dims);
    await shot(page, role + w);
    if (dims[3]) errors.push("Outside " + role + w);
    assert.deepEqual(dims.slice(0, 3), [w, w, w]);
  }
}
try {
  host = await prepare(false);
  await host.goto("http://127.0.0.1:" + port);
  await host.waitForSelector(".excalidraw canvas");
  await widths(host, "host");
  await btn(host, "配对设备").click();
  await host.waitForSelector(".qr");
  await host.getByText(/ink\.svg/).waitFor();
  const phone = await prepare(true, true);
  await phone.goto(pairingURL);
  try {
    await phoneBoard({ phone, btn, shot, waitBoard });
  } catch (e) {
    await shot(phone, "phone-error");
    throw e;
  } finally {
    await phone.close();
  }
  await host.getByText(/扫码将替换原设备/).waitFor();
  const refreshed = host.waitForResponse((res) => res.url().endsWith("/api/qr") && res.ok());
  await btn(host, "刷新二维码").click();
  await refreshed;
  await host.waitForSelector(".qr");
  pad = await prepare(true);
  // Pairing must finish even when the much larger whiteboard bundle cannot load.
  const failEditor = /\/assets\/[\w-]+\.css$/;
  await pad.route(failEditor, (route) => route.abort());
  await pad.goto(pairingURL);
  await pad.getByText(/画板资源载入失败/).waitFor();
  assert.equal(new URL(pad.url()).hash, "");
  await host.getByText(/已配对一台设备/).waitFor();
  await pad.unroute(failEditor);
  await pad.getByText("重新载入", { exact: true }).click();
  await pad.waitForSelector(".excalidraw canvas");
  console.log("PASS: paired before editor loaded, retried without reusing the code");
  await btn(host, "关闭").click();
  await widths(pad, "pad");
  await pad.setViewportSize({ width: 1024, height: 768 });
  await pad.waitForTimeout(350);
  const client = await pad.context().newCDPSession(pad);
  async function draw() {
    const event = (type, x, y, buttons) =>
      client.send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        pointerType: "pen",
        buttons,
        button: "left",
        clickCount: 1,
        force: buttons ? 0.45 : 0,
      });
    await event("mousePressed", 390, 350, 1);
    for (let i = 1; i <= 20; i++)
      await event("mouseMoved", 390 + 10 * i, 350 + Math.round(52 * Math.sin(i / 3)), 1);
    await event("mouseReleased", 590, 370, 0);
  }
  await waitBoard("empty");
  await btn(pad, "选色板").tap();
  await btn(pad.getByRole("group", { name: "预设颜色" }), "#9254ff").tap();
  await draw();
  await expectPaint(pad, "freedraw", "#9254ff");
  const unbound = await waitBoard("draft");
  assert.equal(unbound.scope, "unbound");
  const beforeWriting = await draftBytes();
  await continuousWriting(pad, client);
  assert.notDeepEqual(await draftBytes(beforeWriting), beforeWriting);
  assert.deepEqual(await readdir(join(root, "history")), []);
  assert.equal(calls.length, 0);
  await btn(pad, "选择会话").click();
  await pad.locator(".line").filter({ hasText: "导航栏调整" }).click();
  await waitBoard("other-thread", "other");
  assert.equal((await waitBoard("draft")).scope, "thread");
  await btn(pad, "选择会话").click();
  await btn(pad, "取消指定会话").click();
  assert.equal((await waitBoard("draft", "other")).scope, "unbound");
  console.log("PASS: unsaved drawing, target-only change, unbinding, no save or delivery");
  await shot(pad, "drawing");
  await btn(pad, "仅保存").click();
  await pad.getByText("已保存到电脑", { exact: true }).first().waitFor({ state: "attached" });
  await btn(host, "实时预览").click();
  await host.waitForSelector(".wide img");
  await btn(host, "关闭").click();
  assert.equal(calls.length, 0);
  await btn(pad, "新画布").click();
  await waitBoard("empty");
  await btn(host, "截图").click();
  await host.locator('dialog input[type="file"]').setInputFiles("test-results/host1280.png");
  await pad.locator("footer .outlined:enabled").waitFor();
  await pad.waitForTimeout(800);
  await draw();
  await shot(pad, "annotated");
  await btn(pad, "选择会话").click();
  await pad.locator(".line").filter({ hasText: "导航栏调整" }).click();
  await btn(pad, "放入会话").click();
  await host.locator("footer .launch").waitFor({ state: "attached" });
  await pad.getByRole("status").filter({ hasText: "已关联，回到会话说「看手绘板」" }).waitFor();
  assert.equal(calls[0].id, thread.id);
  await waitBoard("other-thread", "other");
  const stored = await readBoard({ root, thread: thread.id, history: true });
  assert.equal(stored.images[0].state, "linked");
  const before = await draftBytes();
  await pad.mouse.click(750, 500);
  assert.notDeepEqual(await draftBytes(before), before);
  assert.equal(
    (await readBoard({ root, thread: thread.id, history: true })).images[0].path,
    stored.images[0].path
  );
  assert.equal(calls.length, 1);
  console.log("PASS: new unsaved ink supersedes linked history without updating it");
  const scene = JSON.parse(await readFile(join(root, "latest.excalidraw")));
  assert.ok(scene.elements.some((e) => e.type === "image" && e.locked && scene.files[e.fileId]));
  assert.ok(scene.elements.some((e) => e.type === "freedraw"));
  await btn(pad, "新画布").click();
  await btn(pad, "放弃更改").click();
  await waitBoard("empty");
  await btn(pad, "历史草图").click();
  await pad.locator("dialog .record button").first().click();
  await pad.locator("footer .outlined:enabled").waitFor();
  await pad.waitForTimeout(900);
  await pad.reload();
  await pad.locator("footer .outlined:enabled").waitFor();
  await waitBoard("other-thread", "other");
  assert.equal((await waitBoard("draft")).scope, "thread");
  await pad.context().setOffline(true);
  await pad.reload().catch(() => {});
  await pad.context().setOffline(false);
  await pad.goto("http://" + remote + ":" + port + "/");
  await pad.locator("footer .outlined:enabled").waitFor();
  await btn(pad, "选择会话").click();
  await btn(pad, "新建会话").click();
  await pad.locator("dialog .line").first().click();
  await waitBoard("new-thread");
  await btn(pad, "放入会话").click();
  await pad.waitForFunction(() =>
    document.querySelector("footer .target").textContent.includes("导航栏调整")
  );
  assert.equal(calls[1].project, "p");
  await waitBoard("other-thread", "other");
  await pad.getByRole("status").filter({ hasText: "已放入会话，回到电脑继续" }).waitFor();
  await draw();
  await pad.waitForTimeout(1300);
  const draftBefore = await draftBytes();
  const historyBefore = await readdir(join(root, "history"));
  const samples = process.env.INK_RELAY_TEST_IMAGES
    ? JSON.parse(process.env.INK_RELAY_TEST_IMAGES)
    : ["test-results/host1280.png", "test-results/drawing.png"];
  const runPush = async (...args) =>
    JSON.parse(
      (
        await promisify(execFile)(process.execPath, ["scripts/push.mjs", ...args], {
          env: { ...process.env, INK_RELAY_PORT: String(port) },
          windowsHide: true,
        })
      ).stdout
    );
  const pushed = await runPush(...samples);
  assert.equal(pushed.items.length, 2);
  assert.ok(pushed.connected);
  await pad.locator("nav .inbox-button b").waitFor();
  await btn(pad, "收图").click();
  await pad.locator(".gallery-thumbs img").nth(1).waitFor();
  assert.ok((await runPush("--status")).items.every((i) => i.received));
  await btn(pad, "下一张").click();
  assert.equal(await pad.locator(".gallery-view img").getAttribute("alt"), pushed.items[1].name);
  await btn(pad, "上一张").click();
  await pad.locator(".gallery-thumbs button").nth(1).click();
  for (const w of [390, 768, 1280, 1920, 2560]) {
    await pad.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
    await pad.waitForTimeout(220);
    const fit = await pad
      .locator("dialog")
      .evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth + 1 &&
          [...d.querySelectorAll("button,img")].every(
            (e) =>
              e.getBoundingClientRect().right <= innerWidth + 1 && e.getBoundingClientRect().left >= -1
          )
      );
    assert.ok(fit, "inbox overflow " + w);
    await shot(pad, "inbox" + w);
  }
  await pad.setViewportSize({ width: 1024, height: 768 });
  await btn(pad, "替换当前草稿").click();
  await btn(pad, "返回").click();
  await btn(pad, "关闭").click();
  assert.deepEqual(await draftBytes(), draftBefore);
  assert.deepEqual(await readdir(join(root, "history")), historyBefore);
  await btn(pad, "收图").click();
  await btn(pad, "下一张").click();
  await btn(pad, "替换当前草稿").click();
  await shot(pad, "inbox-confirm");
  await btn(pad, "保存并替换").click();
  await pad.locator("dialog").waitFor({ state: "hidden" });
  await pad.waitForTimeout(1400);
  const archived = JSON.parse(await readFile(join(root, "latest.excalidraw")));
  assert.ok(archived.elements.some((e) => e.type === "freedraw"));
  const historyAfter = await readdir(join(root, "history"));
  assert.equal(historyAfter.length, historyBefore.length + 3);
  async function assertImage(n) {
    const doc = await pad.evaluate(
      async () =>
        new Promise((done, reject) => {
          const req = indexedDB.open("ink-relay", 1);
          req.onsuccess = () => {
            const db = req.result;
            const r = db.transaction("canvas").objectStore("canvas").get("last");
            r.onsuccess = () => {
              db.close();
              done(r.result);
            };
            r.onerror = reject;
          };
        })
    );
    const pic = doc.elements[0];
    assert.equal(doc.elements.length, 1);
    assert.equal(pic.type, "image");
    assert.ok(pic.locked);
    const bytes = await readFile(samples[n]);
    assert.equal(doc.files[pic.fileId].dataURL.split(",")[1] === bytes.toString("base64"), true);
  }
  await assertImage(1);
  await shot(pad, "inbox-chosen");
  await pad.reload();
  await pad.locator("footer .outlined:enabled").waitFor();
  await btn(pad, "收图").click();
  await pad.locator(".gallery-thumbs img").nth(1).waitFor();
  await btn(pad, "替换当前草稿").click();
  await btn(pad, "直接替换").click();
  await pad.locator("dialog").waitFor({ state: "hidden" });
  await pad.waitForTimeout(1400);
  await assertImage(0);
  assert.deepEqual(await readdir(join(root, "history")), historyAfter);
  assert.equal(calls.length, 2);
  console.log(
    "PASS: CLI push, two decoded receipts, browsing, cancel, save then replace, reload, direct replace, exact PNGs"
  );
  await desktopImages({ host, pad, port, shot, btn });
  const openFrom = async (button) => {
    const ok = host.waitForResponse((r) => r.url().endsWith("/api/open-folder") && r.status() === 200);
    await button.click();
    await ok;
  };
  assert.equal(await btn(pad, "打开保存文件夹").count(), 0);
  await openFrom(btn(host, "打开保存文件夹"));
  await btn(host, "历史草图").click();
  const dialog = host.locator("dialog");
  await dialog.locator(".record").first().waitFor();
  assert.equal(await dialog.locator(".path").textContent(), root);
  await openFrom(btn(dialog, "打开保存文件夹"));
  const history = await (await fetch("http://127.0.0.1:" + port + "/api/history")).json();
  await openFrom(btn(dialog, "定位图片").first());
  assert.deepEqual(opened, [
    [root, false],
    [root, false],
    [join(root, "history", history[0].id + ".png"), true],
  ]);
  for (const width of [320, 390, 768, 1280, 1920, 2560]) {
    await host.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await host.waitForTimeout(175);
    assert.ok(
      await dialog.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth + 1 &&
          [...d.querySelectorAll("button,img,.launch")].every(
            (e) =>
              e.getBoundingClientRect().right <= innerWidth + 1 && e.getBoundingClientRect().left >= -1
          )
      ),
      "history overflow " + width
    );
    if (width === 390 || width === 1280) await shot(host, "folder-" + width);
  }
  await host.evaluate(() => {
    navigator.clipboard.writeText = async (value) => {
      window.testCopied = value;
    };
  });
  await btn(dialog, "复制路径").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await host.evaluate(() => window.testCopied), root);
  console.log("PASS: PC folder button, history folder, exact version, copied path, hidden from pad");
  await assertImage(0);
  assert.deepEqual(await readdir(join(root, "history")), historyAfter);
  assert.equal(calls.length, 2);
  const colors = await prepare(false);
  await colors.goto("http://127.0.0.1:" + port);
  await desktopPalette({ host: colors, btn, shot });
  await colors.close();
  assert.deepEqual(errors.slice(0, 6), []);
  console.log("PASS: pairing, preview, pen, shot, target, new thread, history and refresh");
} catch (e) {
  if (pad) await shot(pad, "pad-error");
  if (host) await shot(host, "host-error");
  throw e;
} finally {
  await browser.close();
  await relay.close();
  await rm(root, { recursive: true, force: true });
}
