import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export const newId = () => Date.now() + "-" + randomUUID().slice(0, 8);
export const validId = (id) => /^\d{13}-[a-f0-9]{8}$/.test(id);
export function checkImage(bytes) {
  if (
    bytes.length > 16 * 1024 * 1024 ||
    bytes.length < 45 ||
    bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an ||
    bytes.toString("ascii", 12, 16) !== "IHDR" ||
    bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 20000000 ||
    bytes.toString("ascii", bytes.length - 8, bytes.length - 4) !== "IEND"
  )
    throw Error("无效 PNG 或图片过大");
  return bytes;
}
export async function atomic(path, data) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, data, { mode: 0o600 });
    // Windows can briefly hold the destination open while the skill reads it.
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temp, path);
        return;
      } catch (e) {
        if (
          process.platform !== "win32" ||
          attempt >= 4 ||
          !["EPERM", "EBUSY", "EACCES"].includes(e.code)
        )
          throw e;
        await delay(15 * 2 ** attempt);
      }
    }
  } catch (e) {
    await unlink(temp).catch(() => {});
    throw e;
  }
}
export async function storage(root) {
  const archive = join(root, "history");
  await mkdir(archive, { recursive: true, mode: 0o700 });
  const path = (id, ext) => {
    if (!validId(id)) throw Error("无效记录");
    return join(archive, id + "." + ext);
  };
  const metadata = async (id) => JSON.parse(await readFile(path(id, "json"), "utf8"));
  const update = async (row) => atomic(path(row.id, "json"), JSON.stringify(row));
  async function history() {
    const ids = (await readdir(archive))
      .filter((x) => x.endsWith(".json") && validId(x.slice(0, -5)))
      .sort()
      .reverse()
      .slice(0, 100);
    return Promise.all(ids.map((file) => metadata(file.slice(0, -5))));
  }
  async function save(bytes, scene) {
    checkImage(bytes);
    if (
      scene?.type !== "excalidraw" ||
      !Array.isArray(scene.elements) ||
      !scene.elements.length ||
      !scene.files ||
      Object.values(scene.files).some((f) => !/^data:image\/(png|jpeg|webp|gif);base64,/.test(f.dataURL))
    )
      throw Error("无效画布");
    const id = newId(),
      doc = JSON.stringify(scene);
    await atomic(path(id, "png"), bytes);
    await atomic(path(id, "excalidraw"), doc);
    await atomic(join(root, "latest.excalidraw"), doc);
    await atomic(join(root, "latest.png"), bytes);
    const row = { id, time: Date.now(), state: "saved" };
    await update(row);
    return row;
  }
  return { save, update, history, metadata, read: (id, ext) => readFile(path(id, ext)) };
}
