import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import { Check } from "lucide-react";
import type { Editor } from "./board";

export type Paint = "strokeColor" | "backgroundColor";
const labels = { strokeColor: "描边", backgroundColor: "背景" };
const shades = [
  "ffffff f1f3f5 cdd4dd 9aa5b4 677487 414d61 202736 000000",
  "ffe3e3 ffebd5 fff6bd dcfce7 ccfbf1 dbeafe ede9fe fce7f3",
  "ffa8a8 ffd0a0 ffeb80 a7f3ac 85e7db a5d8ff d0bfff fcc2d7",
  "ff7878 ffa94d ffdf36 69db7c 38d9c0 74c0fc b197fc f783ac",
  "ff3434 ff851b ffcc00 22c55e 00bfa5 339af0 9254ff f53893",
  "e03131 f76707 f5a000 2f9e44 0c9b90 1971c2 7048e8 c2255c",
  "b91c1c c2410c b87900 15803d 087f77 1d4ed8 5b21b6 9d174d",
  "7f1d1d 853814 755011 14532d 134e4a 1e3a8a 3b1679 701a48",
].flatMap((row) => row.split(" ").map((hex) => "#" + hex));
const storageKey = "ink-relay.recent-colors";
function recentColors(): string[] {
  try {
    const items = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return items.filter((s: unknown) => typeof s === "string" && /^#[0-9a-f]{6}$/.test(s)).slice(0, 8);
  } catch {
    return [];
  }
}
function hexColor(text: string) {
  const value = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[a-f0-9]{3}$/.test(value)) return "#" + [...value].map((c) => c + c).join("");
  return /^[a-f0-9]{6}$/.test(value) ? "#" + value : "";
}

function paintSelection(editor: Editor, paint: Paint) {
  const { selectedElementIds } = editor.getAppState();
  const types = ["rectangle", "diamond", "ellipse", "line", "freedraw"];
  if (paint === "strokeColor") types.push("arrow", "text");
  return editor
    .getSceneElements()
    .filter((el) => selectedElementIds[el.id] && !el.locked && types.includes(el.type));
}

function setPaint(editor: Editor, paint: Paint, value: string) {
  const selected = new Set(paintSelection(editor, paint).filter((el) => el[paint] !== value));
  const { currentItemStrokeColor, currentItemBackgroundColor } = editor.getAppState();
  const appState = {
    currentItemStrokeColor: paint === "strokeColor" ? value : currentItemStrokeColor,
    currentItemBackgroundColor: paint === "backgroundColor" ? value : currentItemBackgroundColor,
  };
  if (!selected.size) {
    editor.updateScene({ appState, captureUpdate: CaptureUpdateAction.NEVER });
    return;
  }
  // A single Excalidraw history entry, including for multi-select. Keep tombstones for undo.
  const elements = editor
    .getSceneElementsIncludingDeleted()
    .map((el) => (!el.isDeleted && selected.has(el) ? newElementWith(el, { [paint]: value }) : el));
  editor.updateScene({ elements, appState, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

// Excalidraw 0.18 remounts its properties panel when switching tools or layouts.
// These optional shortcuts leave the original swatches and popovers intact.
export function PaletteLinks({
  stage,
  open,
}: {
  stage: RefObject<HTMLElement>;
  open: (paint: Paint) => void;
}) {
  const [links, setLinks] = useState<{ paint: Paint; node: HTMLElement }[]>([]);
  useEffect(() => {
    const root = stage.current!;
    const sync = () => {
      const next = (Object.keys(labels) as Paint[]).flatMap((paint) => {
        const trigger = root.querySelector(
          `.color-picker-container .properties-trigger[aria-label="${labels[paint]}"]`
        );
        const node = trigger?.closest(".color-picker-container")?.parentElement;
        return node ? [{ paint, node }] : [];
      });
      setLinks((prev) =>
        prev.length === next.length &&
        prev.every((l, i) => l.node === next[i].node && l.paint === next[i].paint)
          ? prev
          : next
      );
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [stage]);
  return links.map(({ node, paint }) =>
    createPortal(
      <button
        type="button"
        className="more-colors"
        aria-label={labels[paint] + "更多颜色"}
        onClick={() => open(paint)}
      >
        更多颜色
      </button>,
      node,
      paint
    )
  );
}

export function Palette({
  editor,
  initial,
  done,
}: {
  editor: Editor;
  initial: Paint;
  done: () => void;
}) {
  const [paint, choosePaint] = useState(initial);
  const [recent] = useState(recentColors);
  const [colors] = useState(() => ({
    strokeColor:
      paintSelection(editor, "strokeColor")[0]?.strokeColor ??
      editor.getAppState().currentItemStrokeColor,
    backgroundColor:
      paintSelection(editor, "backgroundColor")[0]?.backgroundColor ??
      editor.getAppState().currentItemBackgroundColor,
  }));
  const [text, setText] = useState(() => hexColor(colors[initial]).slice(1));
  const custom = hexColor(text);
  const active = colors[paint];
  function apply(color: string) {
    if (!color) return;
    setPaint(editor, paint, color);
    if (color !== "transparent") {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify([color, ...recent.filter((c) => c !== color)].slice(0, 8))
        );
      } catch {
        // Color changes still work when browser storage is unavailable.
      }
    }
    done();
  }
  const swatches = (list: string[]) =>
    list.map((color) => (
      <button
        key={color}
        type="button"
        title={color}
        aria-label={color}
        aria-pressed={active === color}
        onClick={() => apply(color)}
      >
        <i style={{ backgroundColor: color }} />
        {active === color && <Check />}
      </button>
    ));
  return (
    <div className="palette">
      <div className="paint-target">
        {(Object.keys(labels) as Paint[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === paint}
            onClick={() => {
              choosePaint(key);
              setText(hexColor(colors[key]).slice(1));
            }}
          >
            <i className="color-sample" style={{ backgroundColor: colors[key] }} />
            {labels[key]}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={active === "transparent"}
          onClick={() => apply("transparent")}
        >
          <i className="color-sample" />
          透明
        </button>
      </div>
      <div className="color-grid" role="group" aria-label="预设颜色">
        {swatches(shades)}
      </div>
      {recent.length > 0 && (
        <>
          <h3>最近使用</h3>
          <div className="color-grid" role="group" aria-label="最近使用">
            {swatches(recent)}
          </div>
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply(custom);
        }}
      >
        <label className="pick-custom">
          <i className="color-ring" />
          调色
          <input
            type="color"
            aria-label="系统选色器"
            value={custom || "#000000"}
            onChange={(e) => setText(e.target.value.slice(1))}
          />
        </label>
        <label className="hex-field">
          <i className="color-sample" style={{ backgroundColor: custom || "transparent" }} />#
          <input
            type="text"
            spellCheck={false}
            autoComplete="off"
            aria-label="十六进制颜色"
            placeholder="RRGGBB"
            value={text}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setText(e.target.value.trim().replace(/^#/, ""))}
          />
        </label>
        <button className="solid" disabled={!custom} type="submit">
          应用
        </button>
      </form>
      {text && !custom && <small role="alert">请输入 3 位或 6 位十六进制色值</small>}
    </div>
  );
}
