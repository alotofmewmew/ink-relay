import { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import { FileImage, ImagePlus, LoaderCircle, Send } from "lucide-react";
import { dataUrl, imageScene, render, type BoardImage, type Editor } from "./board";

const MiB = 1024 * 1024;
const limit = 16 * MiB;
const maxSide = 3584;
export type Point = { clientX: number; clientY: number };
export type Selection = { items: BoardImage[]; at?: Point };

export async function preparePng(blob: Blob, name: string) {
  if (!blob.size) throw Error("文件为空，请选择图片");
  const img = new Image();
  const source = URL.createObjectURL(blob);
  try {
    img.src = source;
    try {
      await img.decode();
    } catch {
      throw Error("无法打开「" + name + "」，请换用浏览器支持的图片格式");
    }
    const w = img.naturalWidth,
      h = img.naturalHeight;
    if (!w || !h) throw Error("无法读取图片尺寸");
    // Preserve ordinary, correctly identified PNGs. Other formats, including
    // animated images, are flattened locally before the file reaches the relay.
    const sig = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    const png =
      blob.type === "image/png" &&
      sig.join(",") === "137,80,78,71,13,10,26,10" &&
      (await blob.slice(-8, -4).text()) === "IEND" &&
      !(await blob.slice(8, 512).text()).includes("acTL");
    if (png && blob.size <= limit && Math.max(w, h) <= maxSide)
      return { blob, name, width: w, height: h };
    const canvas = document.createElement("canvas");
    let ratio = Math.min(1, maxSide / Math.max(w, h));
    for (let i = 0; i < 6; i++) {
      const width = (canvas.width = Math.max(1, Math.round(w * ratio)));
      const height = (canvas.height = Math.max(1, Math.round(h * ratio)));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("无法转换图片");
      ctx.drawImage(img, 0, 0, width, height);
      const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
      if (out && out.size <= limit) return { blob: out, name, width, height };
      ratio *= 0.8;
    }
    throw Error("图片太大，请先缩小再试");
  } finally {
    URL.revokeObjectURL(source);
  }
}

async function pngForBoard(source: Blob, label: string): Promise<BoardImage> {
  const { blob, name, width, height } = await preparePng(source, label);
  return { url: await dataUrl(blob), name, width, height };
}

export async function prepareImages(files: File[]) {
  if (!files.length || files.length > 8) throw Error("一次可选择 1 到 8 张图片");
  const items: BoardImage[] = [];
  let size = 0;
  for (const file of files) {
    const { blob, name, width, height } = await preparePng(
      file,
      file.name.replace(/\.[^.]+$/, "") || "电脑图片"
    );
    size += blob.size;
    if (size > 32 * MiB) throw Error("图片合计超过 32 MiB，请分批打开");
    items.push({ url: await dataUrl(blob), name, width, height });
  }
  return items;
}

// A single unaltered photo can be forwarded without margins or resampling.
// Otherwise render the entire live scene, including unsaved ink and transforms.
export async function boardPicture(editor: Editor): Promise<BoardImage> {
  const elements = editor.getSceneElements();
  const single = elements[0];
  if (
    elements.length === 1 &&
    single.type === "image" &&
    single.fileId &&
    !single.crop &&
    single.angle === 0 &&
    single.opacity === 100 &&
    single.scale[0] === 1 &&
    single.scale[1] === 1 &&
    single.width === single.customData?.inkWidth &&
    single.height === single.customData.inkHeight
  ) {
    const url = editor.getFiles()[single.fileId]?.dataURL;
    if (url?.startsWith("data:image/png;base64,") && url.length < (limit * 4) / 3 + 30)
      return { url, name: single.customData.inkName, width: single.width, height: single.height };
  }
  return pngForBoard(await render(editor), "电脑画布");
}

export function insertImage(editor: Editor, image: BoardImage, at?: Point) {
  const state = editor.getAppState();
  const { width, height, offsetLeft, offsetTop, zoom } = state;
  const scale = Math.min(
    1,
    (width * 0.62) / (image.width * zoom.value),
    (height * 0.64) / (image.height * zoom.value)
  );
  const dx = (image.width * scale * zoom.value) / 2,
    dy = (image.height * scale * zoom.value) / 2;
  const point = viewportCoordsToSceneCoords(
    {
      clientX: offsetLeft + Math.min(width - dx, Math.max(dx, at ? at.clientX - offsetLeft : width / 2)),
      clientY: offsetTop + Math.min(height - dy, Math.max(dy, at ? at.clientY - offsetTop : height / 2)),
    },
    state
  );
  const doc = imageScene(image, {
    x: point.x - (image.width * scale) / 2,
    y: point.y - (image.height * scale) / 2,
    scale,
  });
  editor.addFiles(Object.values(doc.files));
  editor.setActiveTool({ type: "selection" });
  editor.updateScene({
    elements: [...editor.getSceneElementsIncludingDeleted(), ...doc.elements],
    appState: { selectedElementIds: { [doc.elements[0].id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

// Handle file drops before Excalidraw's native file loader. Text, internal
// object drags, and Excalidraw documents still go to the editor.
export function useFileDrop(
  host: boolean,
  blocked: boolean,
  receive: (files: File[], at: Point) => void
) {
  const [over, setOver] = useState(false);
  const onDrop = useRef(receive);
  onDrop.current = receive;
  useEffect(() => {
    if (!host) return;
    let depth = 0;
    const reset = () => {
      depth = 0;
      setOver(false);
    };
    function handle(event: DragEvent) {
      const dt = event.dataTransfer;
      if (!dt?.types.includes("Files")) return;
      if (event.type === "drop") {
        reset();
        const files = Array.from(dt.files);
        if (!blocked && files.length === 1 && /\.(excalidraw|excalidrawlib)$/i.test(files[0].name))
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!blocked) onDrop.current(files, { clientX: event.clientX, clientY: event.clientY });
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "dragleave") {
        if (--depth <= 0 || !event.relatedTarget) reset();
        return;
      }
      if (event.type === "dragenter") depth++;
      dt.dropEffect = blocked ? "none" : "copy";
      setOver(!blocked);
    }
    const events = ["dragenter", "dragover", "dragleave", "drop"] as const;
    for (const name of events) window.addEventListener(name, handle, true);
    window.addEventListener("dragend", reset, true);
    window.addEventListener("blur", reset);
    return () => {
      for (const name of events) window.removeEventListener(name, handle, true);
      window.removeEventListener("dragend", reset, true);
      window.removeEventListener("blur", reset);
    };
  }, [host, blocked]);
  return over && !blocked;
}

export function FileChoices({
  items,
  empty,
  busy,
  paired,
  open,
  insert,
  send,
}: {
  items: BoardImage[];
  empty: boolean;
  busy: boolean;
  paired: boolean;
  open: (item: BoardImage) => void;
  insert: (item: BoardImage) => void;
  send: () => void;
}) {
  const [index, setIndex] = useState(0);
  const item = items[index];
  return (
    <div className="file-choices">
      <img src={item.url} className="picked-image" alt={item.name} />
      <div className="gallery-meta">
        <strong>{item.name}</strong>
        <small>
          {item.width} × {item.height}
        </small>
      </div>
      {items.length > 1 && (
        <div className="gallery-thumbs">
          {items.map((file, i) => (
            <button
              key={i}
              aria-label={"预览" + file.name}
              aria-pressed={i === index}
              disabled={busy}
              onClick={() => setIndex(i)}
            >
              <img alt="" src={file.url} />
            </button>
          ))}
        </div>
      )}
      <div className="file-actions">
        {!empty && (
          <button disabled={busy} className="solid" onClick={() => insert(item)}>
            <ImagePlus />
            插入当前画布
          </button>
        )}
        <button disabled={busy} className={empty ? "solid" : "outlined"} onClick={() => open(item)}>
          <FileImage />
          新画布打开
        </button>
      </div>
      {paired ? (
        <button className="send-files accent" disabled={busy} onClick={send}>
          {busy ? <LoaderCircle className="spin" /> : <Send />}
          {items.length === 1 ? "仅发送图片到 iPad" : "发送全部 " + items.length + " 张到 iPad"}
        </button>
      ) : (
        <small>配对 iPad 后可直接发送图片。</small>
      )}
    </div>
  );
}
