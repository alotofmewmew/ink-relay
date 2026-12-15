import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export async function desktopImages({ host, pad, port, shot, btn }) {
  const base = "http://127.0.0.1:" + port + "/api/";
  const list = async () => (await (await fetch(base + "inbox")).json()).items;
  const bytes = async (row) => Buffer.from(await (await fetch(base + "inbox/" + row.id)).arrayBuffer());
  const before = await list();
  const laptop = await host.context().newCDPSession(host);
  async function choose(files) {
    const picker = host.waitForEvent("filechooser");
    await btn(host, "置入图片").click();
    await (await picker).setFiles(files);
  }
  async function drop(file, preview = false) {
    const drag = (type) =>
      laptop.send("Input.dispatchDragEvent", {
        type,
        x: 690,
        y: 360,
        data: { items: [], files: [resolve(file)], dragOperationsMask: 1 },
      });
    await drag("dragEnter");
    await drag("dragOver");
    await host.locator(".drop-cover").waitFor();
    if (preview) await shot(host, "pc-drop");
    await drag("drop");
    await host.locator(".drop-cover").waitFor({ state: "hidden" });
  }
  async function elements() {
    return host.evaluate(
      () =>
        new Promise((done, reject) => {
          const db = indexedDB.open("ink-relay", 1);
          db.onsuccess = () => {
            const req = db.result.transaction("canvas").objectStore("canvas").get("last");
            req.onsuccess = () => {
              db.result.close();
              done(
                req.result?.elements
                  ?.filter((e) => !e.isDeleted)
                  .map((e) => ({
                    type: e.type,
                    locked: e.locked,
                    width: e.width,
                    name: e.customData?.inkName,
                  })) ?? []
              );
            };
            req.onerror = reject;
          };
        })
    );
  }
  async function expectElements(types) {
    let actual;
    for (let i = 0; i < 45; i++) {
      actual = await elements();
      if (actual.map((x) => x.type).join(",") === types.join(",")) return actual;
      await host.waitForTimeout(100);
    }
    assert.deepEqual(
      actual.map((x) => x.type),
      types
    );
  }
  const ack = (n) =>
    host
      .getByRole("status")
      .filter({ hasText: "iPad 已收到 " + n + " 张图片" })
      .waitFor();
  const first = "test-results/host1280.png";
  const second = "test-results/drawing.png";
  await host.setViewportSize({ width: 1280, height: 860 });
  await host.waitForTimeout(400);
  assert.equal(await btn(pad, "置入图片").count(), 0);
  assert.ok(await btn(host, "发到 iPad").isDisabled());
  await drop(first, true);
  const opened = await expectElements(["image"]);
  assert.equal(opened[0].locked, false);
  assert.equal(opened[0].width, 1280);
  assert.equal((await list()).length, before.length);
  await host.waitForTimeout(600);
  await shot(host, "pc-opened");
  await btn(host, "发到 iPad").click();
  await ack(1);
  const original = (await list())[0];
  assert.equal(original.name, "host1280");
  assert.ok((await bytes(original)).equals(await readFile(first)), "unaltered PNG changed");
  await host.mouse.move(525, 350);
  await host.mouse.down();
  await host.mouse.move(705, 475, { steps: 18 });
  await host.mouse.up();
  await expectElements(["image", "freedraw"]);
  await btn(host, "发到 iPad").click();
  await host.getByRole("status").filter({ hasText: "已发送" }).waitFor();
  await ack(1);
  const annotated = (await list())[0];
  assert.equal(annotated.name, "电脑画布");
  assert.notEqual(annotated.id, original.id);
  assert.ok(!(await bytes(annotated)).equals(await readFile(first)));
  const jpeg = {
    name: "海边测试.jpg",
    mimeType: "image/jpeg",
    buffer: await host.screenshot({ type: "jpeg", quality: 80 }),
  };
  const invalid = { name: "坏图.png", mimeType: "image/png", buffer: Buffer.from("invalid") };
  await choose([invalid]);
  await host.getByRole("status").filter({ hasText: "无法打开" }).waitFor();
  assert.equal((await list())[0].id, annotated.id);
  await drop(second);
  await btn(host, "新画布打开").click();
  await btn(host, "保存并切换").waitFor();
  await btn(host, "关闭").click();
  await expectElements(["image", "freedraw"]);
  await choose([jpeg]);
  await btn(host, "插入当前画布").click();
  const added = await expectElements(["image", "freedraw", "image"]);
  assert.equal(added[2].locked, false);
  await shot(host, "pc-inserted");
  await host.keyboard.press("Control+z");
  await expectElements(["image", "freedraw"]);
  await choose([jpeg, { name: "second.png", mimeType: "image/png", buffer: await readFile(second) }]);
  await host.locator(".file-choices .gallery-thumbs button").nth(1).click();
  for (const width of [390, 768, 1280, 1920, 2560]) {
    await host.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await host.waitForTimeout(280);
    assert.ok(
      await host
        .locator("dialog")
        .evaluate(
          (d) =>
            d.scrollWidth <= d.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth &&
            [...d.querySelectorAll("button,img")].every(
              (e) =>
                e.getBoundingClientRect().right <= innerWidth + 1 && e.getBoundingClientRect().left >= -1
            )
        )
    );
    if (width === 390 || width === 1280) await shot(host, "pc-import" + width);
  }
  await btn(host, "发送全部 2 张到 iPad").click();
  await ack(2);
  const batch = await list();
  assert.deepEqual(
    batch.slice(0, 2).map((i) => i.name),
    ["海边测试", "second"]
  );
  assert.equal((await bytes(batch[0])).toString("ascii", 1, 4), "PNG");
  assert.ok((await bytes(batch[1])).equals(await readFile(second)));
  await expectElements(["image", "freedraw"]);
  await btn(pad, "收图").click();
  await pad.locator(".gallery-view img").waitFor();
  assert.equal(await pad.locator(".gallery-view img").getAttribute("alt"), "海边测试");
  await btn(pad, "关闭").click();
  await choose([jpeg]);
  await btn(host, "新画布打开").click();
  await btn(host, "放弃更改").click();
  const replaced = await expectElements(["image"]);
  assert.equal(replaced[0].name, "海边测试");
  console.log(
    "PASS: PC drag/drop, picker, invalid files, original PNG, annotated canvas, insert/undo, replace/cancel, JPEG batch and iPad receipts"
  );
}
