import { convertToExcalidrawElements, exportToBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI as Editor,
  ExcalidrawInitialDataState as Scene,
  BinaryFileData,
} from "@excalidraw/excalidraw/types";

export type { Editor, Scene };
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join(
    ""
  );
export const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
export function snapshot(api: Editor) {
  const doc = JSON.parse(
    serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), "local")
  );
  doc.source = "Ink Relay";
  return doc;
}
export async function render(api: Editor, preview = false) {
  const elements = api.getSceneElements();
  if (!elements.length) throw Error("画布还是空的");
  const blob = await exportToBlob({
    elements,
    files: api.getFiles(),
    appState: {
      ...api.getAppState(),
      exportBackground: true,
      exportWithDarkMode: false,
      exportEmbedScene: false,
    },
    exportPadding: 20,
    mimeType: "image/png",
    getDimensions: (width: number, height: number) => {
      const scale = Math.min(preview ? 1 : 2, (preview ? 1200 : 3584) / Math.max(width, height));
      return { width: Math.ceil(width * scale), height: Math.ceil(height * scale), scale };
    },
  });
  if (!blob?.size) throw Error("导出失败，请缩小图片后重试");
  return blob;
}
export async function background(blob: Blob): Promise<Scene> {
  const url = await dataUrl(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return imageScene({ url, width: img.naturalWidth, height: img.naturalHeight });
}

export type BoardImage = { url: string; width: number; height: number; name?: string };
export function imageScene(image: BoardImage, placement?: { x: number; y: number; scale: number }) {
  const dataURL = image.url as BinaryFileData["dataURL"];
  const id = uid() as BinaryFileData["id"];
  const file: BinaryFileData = { id, created: Date.now(), mimeType: "image/png", dataURL };
  const elements = convertToExcalidrawElements([
    {
      type: "image",
      fileId: id,
      x: placement?.x ?? 0,
      y: placement?.y ?? 0,
      width: image.width * (placement?.scale ?? 1),
      height: image.height * (placement?.scale ?? 1),
      locked: !placement,
      customData: image.name
        ? { inkName: image.name, inkWidth: image.width, inkHeight: image.height }
        : undefined,
      status: "saved",
      scale: [1, 1],
    },
  ]);
  return { elements, files: { [id]: file }, appState: { currentItemStrokeColor: "#e03131" } };
}
export function draft(doc?: Scene | null): Promise<Scene | null> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("ink-relay", 1);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => req.result.createObjectStore("canvas");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("canvas", doc === undefined ? "readonly" : "readwrite");
      const table = tx.objectStore("canvas");
      const q =
        doc === undefined ? table.get("last") : doc ? table.put(doc, "last") : table.delete("last");
      tx.oncomplete = () => {
        db.close();
        resolve(doc === undefined ? q.result : doc);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
