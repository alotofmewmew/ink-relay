import type { Editor } from "./board";

// Excalidraw counts contacts before it checks penMode. A resting hand can
// turn every stroke into a two-pointer gesture. Keep its normal touch gestures
// until the pen takes over, then ignore those contacts through their release.
export function prioritizePen(
  stage: HTMLElement,
  editor: () => Editor | null,
  stroke: (active: boolean) => void
) {
  const touches = new Map<number, HTMLCanvasElement>();
  const palms = new Set<number>();
  let pen: PointerEvent | undefined;

  function cancelTouches() {
    for (const [pointerId, canvas] of touches) {
      // Remove only the touch pointers the editor has already seen.
      canvas.dispatchEvent(
        new PointerEvent("pointercancel", { bubbles: true, pointerType: "touch", pointerId })
      );
      palms.add(pointerId);
    }
    touches.clear();
  }

  function finishPen() {
    if (!pen) return;
    const { pointerId, clientX, clientY } = pen;
    pen = undefined;
    stroke(false);
    // The editor listens for pointerup on window. If capture was interrupted,
    // finish at the last pen sample, never at the start of the next stroke.
    window.dispatchEvent(
      new PointerEvent("pointerup", { pointerId, pointerType: "pen", clientX, clientY })
    );
  }

  function pointer(event: PointerEvent) {
    const { pointerId: id, pointerType, target, type } = event;
    if (pointerType === "touch") {
      if (type === "pointerdown") {
        palms.delete(id);
        if (!(target instanceof HTMLCanvasElement && stage.contains(target))) return;
        if (pen) palms.add(id);
        else touches.set(id, target);
      }
      const ignored = palms.has(id);
      if (type === "pointerup" || type === "pointercancel") {
        touches.delete(id);
        palms.delete(id);
      }
      if (ignored) {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (pointerType !== "pen") return;
    if (type === "pointerdown") {
      finishPen();
      if (!(target instanceof HTMLCanvasElement && stage.contains(target))) return;
      const state = editor()?.getAppState();
      if (!state?.penMode || !["freedraw", "eraser"].includes(state.activeTool.type)) return;
      cancelTouches();
      pen = event;
      stroke(true);
    } else if (id === pen?.pointerId) {
      if (type === "pointermove") pen = event;
      else if (type === "pointerup") {
        pen = undefined;
        stroke(false);
      } else finishPen();
    }
  }

  function gesture(event: Event) {
    // Safari can emit native pinch events for a pen and palm as well.
    if ((pen || palms.size) && event.target instanceof Node && stage.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function reset() {
    finishPen();
    cancelTouches();
    palms.clear();
  }
  const events = [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const;
  const gestures = ["gesturestart", "gesturechange", "gestureend"];
  for (const name of events) window.addEventListener(name, pointer, true);
  for (const name of gestures) stage.addEventListener(name, gesture, true);
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", reset);
  return () => {
    for (const name of events) window.removeEventListener(name, pointer, true);
    for (const name of gestures) stage.removeEventListener(name, gesture, true);
    window.removeEventListener("blur", reset);
    document.removeEventListener("visibilitychange", reset);
  };
}
