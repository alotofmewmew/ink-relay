import { useEffect, useState } from "react";
import { Check, Expand, FilePlus2, History, LayoutGrid, Pencil, ScanLine, Touchpad } from "lucide-react";

// The layout follows the window. The input preference belongs to the device,
// so rotating a phone or using an iPad in split view never changes how it draws.
const compact = "(max-width: 650px), (max-height: 500px) and (max-width: 999px)";
const modeKey = "ink-relay.input";
const toolsKey = "ink-relay.tools";

export function useMobile(host: boolean) {
  const [small, setSmall] = useState(() => matchMedia(compact).matches);
  const [full, setFull] = useState(() => localStorage.getItem(toolsKey) === "full");
  const [penOnly, setPenOnly] = useState(() => {
    if (host) return false;
    const mode = localStorage.getItem(modeKey);
    return mode ? mode === "pen" : Math.min(screen.width, screen.height) > 600;
  });
  useEffect(() => {
    const query = matchMedia(compact);
    const update = () => setSmall(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return {
    phone: !host && small,
    full,
    penOnly,
    rememberMode(pen: boolean) {
      if (host || pen === penOnly) return;
      setPenOnly(pen);
      localStorage.setItem(modeKey, pen ? "pen" : "touch");
    },
    toggleTools() {
      setFull(!full);
      localStorage.setItem(toolsKey, full ? "simple" : "full");
    },
  };
}

export function MobileMenu({
  penOnly,
  full,
  empty,
  saving,
  shot,
  onMode,
  onTools,
  onNew,
  onHistory,
  onShot,
  onFit,
}: {
  penOnly: boolean;
  full: boolean;
  empty: boolean;
  saving: boolean;
  shot: boolean;
  onMode: (pen: boolean) => void;
  onTools: () => void;
  onNew: () => void;
  onHistory: () => void;
  onShot: () => void;
  onFit: () => void;
}) {
  return (
    <div className="phone-menu">
      <div className="phone-quick">
        <button onClick={onNew} disabled={saving}>
          <FilePlus2 />
          新画布
        </button>
        <button onClick={onShot} className={shot ? "dot" : ""}>
          <ScanLine />
          电脑截图
        </button>
        <button onClick={onHistory}>
          <History />
          历史草图
        </button>
        <button onClick={onFit} disabled={empty}>
          <Expand />
          适应画布
        </button>
      </div>
      <h3>输入方式</h3>
      <div className="phone-modes" role="group" aria-label="输入方式">
        <button aria-pressed={!penOnly} onClick={() => onMode(false)}>
          <Touchpad />
          <span>
            手指与电容笔<small>单指绘画，双指移动或缩放</small>
          </span>
          {!penOnly && <Check />}
        </button>
        <button aria-pressed={penOnly} onClick={() => onMode(true)}>
          <Pencil />
          <span>
            手写笔防误触<small>仅用设备可识别的手写笔画线</small>
          </span>
          {penOnly && <Check />}
        </button>
      </div>
      <button className="line phone-switch" onClick={onTools}>
        <LayoutGrid />
        {full ? "切换到精简工具栏" : "显示完整工具栏"}
      </button>
    </div>
  );
}
