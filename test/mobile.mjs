import assert from "node:assert/strict";

// Check the drawing in scene coordinates. A two-finger gesture should move or
// magnify the next line without adding a mark of its own.
export async function phoneBoard({ phone, btn, shot, waitBoard }) {
  const client = await phone.context().newCDPSession(phone);
  const touch = (type, ...touchPoints) => client.send("Input.dispatchTouchEvent", { type, touchPoints });
  const point = (x, y, id = 1) => ({ x, y, id, radiusX: 5, radiusY: 5, force: 0.5 });
  async function line(y) {
    await touch("touchStart", point(58, y));
    for (let i = 1; i <= 10; i++) await touch("touchMove", point(58 + 14 * i, y + 2 * i));
    await touch("touchEnd");
  }
  async function gesture(pinch) {
    const a = (i) => point(125 + i * (pinch ? -6 : 5), 454);
    const b = (i) => point(245 + i * (pinch ? 6 : 5), 454, 2);
    await touch("touchStart", a(0));
    await touch("touchStart", a(0), b(0));
    for (let i = 1; i <= 7; i++) await touch("touchMove", a(i), b(i));
    await touch("touchEnd");
  }
  async function tap(button) {
    await button.waitFor();
    const r = await button.boundingBox();
    await touch("touchStart", point(r.x + r.width / 2, r.y + r.height / 2));
    await phone.waitForTimeout(65);
    await touch("touchEnd");
  }
  async function draft(count) {
    let lines;
    for (let i = 0; i < 50; i++) {
      lines = await phone.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const db = indexedDB.open("ink-relay", 1);
            db.onerror = reject;
            db.onsuccess = () => {
              const request = db.result.transaction("canvas").objectStore("canvas").get("last");
              request.onerror = reject;
              request.onsuccess = () => {
                db.result.close();
                const lines = request.result?.elements?.filter((e) => !e.isDeleted) || [];
                resolve(lines.map(({ type, width, x }) => ({ type, width, x })));
              };
            };
          })
      );
      if (lines.length >= count) break;
      await phone.waitForTimeout(100);
    }
    assert.equal(lines.length, count);
    assert.ok(lines.every((item) => item.type === "freedraw"));
    return lines;
  }
  const menu = async () => {
    await tap(btn(phone, "更多"));
    await phone.locator(".phone-menu").waitFor();
  };
  await phone.getByText("用手指或电容笔开始画").waitFor();
  for (const [width, height] of [
    [320, 568],
    [360, 740],
    [430, 932],
    [844, 390],
    [390, 844],
  ]) {
    await phone.setViewportSize({ width, height });
    await phone.waitForTimeout(380);
    const dims = await phone.evaluate(() => {
      const rect = (el) => el.getBoundingClientRect();
      const canvas = rect(document.querySelector("canvas.interactive"));
      const controls = [...document.querySelectorAll("button, .excalidraw label")]
        .map(rect)
        .filter((r) => r.width);
      const tools = [...document.querySelectorAll(".App-toolbar--mobile label")]
        .map(rect)
        .filter((r) => r.width);
      return [
        document.documentElement.scrollWidth,
        Math.round(canvas.width),
        Math.round(canvas.height) === document.querySelector("main").clientHeight,
        controls.every((r) => r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1),
        tools.length,
        tools.every((r) => r.width >= 39 && r.height >= 38),
      ];
    });
    assert.deepEqual(dims, [width, width, true, true, 7, true], "phone layout " + width);
    if (width === 390 || width === 844) await shot(phone, "phone-" + width);
  }
  await menu();
  await shot(phone, "phone-menu");
  await tap(phone.locator(".phone-modes button").filter({ hasText: "手写笔防误触" }));
  await phone.getByText("用手写笔开始画").waitFor();
  await line(240);
  assert.ok(await btn(phone, "仅保存").isDisabled());
  await phone.reload();
  await phone.getByText("用手写笔开始画").waitFor();
  await menu();
  await tap(phone.locator(".phone-modes button").filter({ hasText: "手指与电容笔" }));
  await phone.getByText("用手指或电容笔开始画").waitFor();
  await line(280);
  await draft(1);
  await waitBoard("draft");
  await gesture(false);
  await line(320);
  await gesture(true);
  await line(375);
  const [before, moved, zoomed] = await draft(3);
  assert.ok(Math.abs(before.x - moved.x) > 10);
  assert.ok(Math.abs(before.width - moved.width) < 2);
  assert.ok(zoomed.width < before.width * 0.8);
  await tap(btn(phone, "撤销"));
  await phone.locator('[data-testid="button-redo"]:enabled').waitFor();
  await tap(btn(phone, "重做"));
  await menu();
  await tap(btn(phone, "显示完整工具栏"));
  await phone.locator(".mobile-misc-tools-container").waitFor();
  await menu();
  await tap(btn(phone, "切换到精简工具栏"));
  await phone.locator(".phone.simple").waitFor();
  await menu();
  await tap(btn(phone, "新画布"));
  await phone.getByText("切换画布前保存？").waitFor();
  await tap(btn(phone, "关闭"));
  await draft(3);
  console.log(
    "PASS: phone layouts, input preference, one-finger drawing, two-finger pan and zoom, undo, redo, toolbar and draft protection"
  );
}
