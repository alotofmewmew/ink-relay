import assert from "node:assert/strict";

// Read actual persisted lines. Counting pointer events alone passed even when
// the editor interpreted every pen stroke as part of a two-finger gesture.
function readLines() {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open("ink-relay", 1);
    db.onerror = reject;
    db.onsuccess = () => {
      const query = db.result.transaction("canvas").objectStore("canvas").get("last");
      query.onerror = reject;
      query.onsuccess = () => {
        db.result.close();
        resolve(
          query.result?.elements
            .filter((item) => !item.isDeleted && item.type === "freedraw")
            .map(({ width, height }) => [Math.round(width), Math.round(height)]) ?? []
        );
      };
    };
  });
}

export async function continuousWriting(pad, client) {
  const initial = await pad.evaluate(readLines);
  const palm = { x: 720, y: 480, radiusX: 24, radiusY: 13, id: 5 };
  const touch = (type, ...touchPoints) => client.send("Input.dispatchTouchEvent", { type, touchPoints });
  let written = 0;
  async function line(during) {
    const y = 208 + written++ * 23;
    const send = (type, x, dy, buttons) =>
      client.send("Input.dispatchMouseEvent", {
        type,
        x,
        y: y + dy,
        buttons,
        button: "left",
        pointerType: "pen",
        clickCount: 1,
        force: buttons ? 0.6 : 0,
      });
    await send("mousePressed", 340, 0, 1);
    for (let i = 1; i <= 8; i++) {
      if (i === 4 && during) await during();
      await send("mouseMoved", 340 + 18 * i, i, 1);
    }
    await send("mouseReleased", 485, 8, 0);
  }
  async function verify() {
    let lines;
    for (let i = 0; i < 40; i++) {
      lines = await pad.evaluate(readLines);
      if (lines.length >= initial.length + written) break;
      await pad.waitForTimeout(100);
    }
    assert.deepEqual(
      lines,
      [...initial, ...Array(written).fill([145, 8])],
      "missing or broken pen stroke"
    );
  }
  for (let i = 0; i < 3; i++) await line();
  await touch("touchStart", palm);
  for (let i = 0; i < 5; i++) await line();
  await verify();
  await line(async () => {
    await touch("touchMove", { ...palm, x: 745 });
    await touch("touchEnd");
  });
  await line(() => touch("touchStart", palm));
  await line();
  await touch("touchCancel");
  await line();
  await verify();
  console.log("PASS: 12 continuous pen strokes, palm before/during a line, palm move, lift and cancel");
}
