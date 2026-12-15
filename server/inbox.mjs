import { checkImage, newId } from "./store.mjs";

// Paired iPad only. A reload replays the list, never an instruction to open an image.
export function createInbox() {
  let frames = [];
  const list = () => frames.map(({ bytes, ...meta }) => meta);
  function push(items) {
    if (!Array.isArray(items) || !items.length || items.length > 8)
      throw Error("每批可发送 1 到 8 张 PNG");
    const incoming = items.map((item, index) => {
      if (typeof item?.png !== "string") throw Error("缺少图片");
      const bytes = checkImage(Buffer.from(item.png, "base64"));
      const name =
        String(item.name || "")
          .split(/[\\/]/)
          .pop()
          .replace(/[\u0000-\u001f]/g, "")
          .trim()
          .slice(0, 64) || "图片 " + (index + 1);
      return {
        id: newId(),
        name,
        width: bytes.readUInt32BE(16),
        height: bytes.readUInt32BE(20),
        received: false,
        bytes,
      };
    });
    let total = incoming.reduce((sum, f) => sum + f.bytes.length, 0);
    if (total > 32 * 1024 * 1024) throw Error("每批图片合计不能超过 32 MiB");
    const next = [...incoming];
    for (const frame of frames) {
      total += frame.bytes.length;
      if (next.length === 8 || total > 48 * 1024 * 1024) break;
      next.push(frame);
    }
    frames = next;
    return list().slice(0, incoming.length);
  }
  return {
    list,
    push,
    find: (id) => frames.find((f) => f.id === id),
    clear: () => {
      frames = [];
    },
  };
}
