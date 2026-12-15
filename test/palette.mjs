import assert from "node:assert/strict";

export async function expectPaint(page, type, strokeColor, backgroundColor) {
  for (let i = 0; i < 55; i++) {
    const matches = await page.evaluate(
      (expected) =>
        new Promise((done, reject) => {
          const db = indexedDB.open("ink-relay", 1);
          db.onerror = reject;
          db.onsuccess = () => {
            const query = db.result.transaction("canvas").objectStore("canvas").get("last");
            query.onsuccess = () => {
              db.result.close();
              const item = query.result?.elements?.find(
                (el) => !el.isDeleted && el.type === expected.type
              );
              done(
                item?.strokeColor === expected.strokeColor &&
                  (!expected.backgroundColor || item.backgroundColor === expected.backgroundColor)
              );
            };
            query.onerror = reject;
          };
        }),
      { type, strokeColor, backgroundColor }
    );
    if (matches) return;
    await page.waitForTimeout(100);
  }
  assert.fail(`Missing ${type} in draft with stroke ${strokeColor} and background ${backgroundColor}`);
}

export async function desktopPalette({ host, btn, shot }) {
  const dialog = host.locator("dialog");
  const preset = dialog.getByRole("group", { name: "预设颜色" });
  const hex = dialog.getByLabel("十六进制颜色");
  await host.setViewportSize({ width: 1280, height: 850 });
  await btn(host, "描边更多颜色").click();
  assert.equal(await preset.locator("button").count(), 64);
  await btn(preset, "#00bfa5").click();
  await btn(host, "背景更多颜色").click();
  assert.equal(await btn(dialog, "背景").getAttribute("aria-pressed"), "true");
  await btn(preset, "#ffeb80").click();
  await host.keyboard.press("r");
  await host.mouse.move(525, 230);
  await host.mouse.down();
  await host.mouse.move(895, 460, { steps: 12 });
  await host.mouse.up();
  await expectPaint(host, "rectangle", "#00bfa5", "#ffeb80");
  await btn(host, "选色板").click();
  await hex.fill("xyz");
  assert.ok(await btn(dialog, "应用").isDisabled());
  await hex.fill("#F0b");
  await btn(dialog, "应用").click();
  await expectPaint(host, "rectangle", "#ff00bb", "#ffeb80");
  await host.keyboard.press("Control+z");
  await expectPaint(host, "rectangle", "#00bfa5", "#ffeb80");
  await btn(host, "选色板").click();
  await btn(dialog, "背景").click();
  await btn(dialog, "透明").click();
  await expectPaint(host, "rectangle", "#00bfa5", "transparent");
  await btn(host, "选色板").click();
  await dialog.getByLabel("系统选色器").fill("#436acf");
  assert.equal(await hex.inputValue(), "436acf");
  await btn(dialog, "应用").click();
  await expectPaint(host, "rectangle", "#436acf", "transparent");
  await host.reload();
  await host.locator("footer .outlined:enabled").waitFor();
  await btn(host, "选色板").click();
  const recent = dialog.getByRole("group", { name: "最近使用" });
  assert.equal(await recent.locator("button").first().getAttribute("aria-label"), "#436acf");
  for (const width of [320, 390, 768, 1280, 1920, 2560]) {
    await host.setViewportSize({ width, height: width === 320 ? 568 : width === 390 ? 844 : 900 });
    await host.waitForTimeout(180);
    assert.ok(
      await dialog.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth + 1 &&
          d.scrollHeight <= d.clientHeight + 1 &&
          [...d.querySelectorAll("button,input")].every((e) => {
            const r = e.getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
          })
      ),
      "palette overflow " + width
    );
    if ([320, 390, 1280].includes(width)) await shot(host, "palette-" + width);
  }
  await btn(recent, "#ff00bb").click();
  await host.locator(".open-palette [data-ink='#ff00bb']").waitFor();
  await host.locator(".color-picker-container .properties-trigger").first().click();
  await host.locator(".color-picker-content .color-picker-input").waitFor();
  await host.keyboard.press("Escape");
  console.log(
    "PASS: palette, stroke and fill, HEX, undo, transparency, color input, recent colors and original picker"
  );
}
