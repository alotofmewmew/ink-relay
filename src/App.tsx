import { useState, useEffect, useRef, type ReactNode } from "react";
import { CaptureUpdateAction, Excalidraw, getSceneVersion, MainMenu } from "@excalidraw/excalidraw";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  FolderSearch,
  FilePlus2,
  FolderOpen,
  History,
  ImagePlus,
  Inbox,
  Layers,
  LoaderCircle,
  MessagesSquare,
  Monitor,
  PenLine,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  ScanLine,
  Send,
  Unplug,
  X,
} from "lucide-react";
import {
  background,
  dataUrl,
  draft,
  imageScene,
  render,
  snapshot,
  uid,
  type Editor,
  type Scene,
  type BoardImage,
} from "./board";
import {
  boardPicture,
  FileChoices,
  insertImage,
  preparePng,
  prepareImages,
  useFileDrop,
  type Point,
  type Selection,
} from "./DesktopImages";
import { InboxGallery, useInbox, type Delivery } from "./Inbox";
import { Palette, PaletteLinks, type Paint } from "./Palette";
import { prioritizePen } from "./pen";
import { MobileMenu, useMobile } from "./Mobile";
import "@excalidraw/excalidraw/index.css";
import "./style.css";
import "./palette.css";
import "./mobile.css";

export type Info = { host: boolean; paired: boolean; shot?: string; root?: string; hotkey: boolean };
type Thread = { id: string; name: string; project: string; updated: number };
type Project = { id: string; name: string };
type Target =
  | { id: string; name: string; project?: never }
  | { project: string; name: string; id?: never };
type LocalScene = Scene & { inkTarget?: Target };
type Targets = { recent: Thread[]; created: Thread[]; projects: Project[] };
type Row = {
  id: string;
  state: "saved" | "placed" | "linked" | "busy" | "unconfirmed";
  time: number;
  thread?: Thread;
};
type Panel =
  | "mobile"
  | "palette"
  | "files"
  | "inbox"
  | "pair"
  | "history"
  | "targets"
  | "projects"
  | "shot"
  | "preview"
  | "replace"
  | null;
type Pair = { ip: string; addresses: string[]; qr: string; url: string };
const messages = {
  saved: "已保存到电脑",
  placed: "已放入会话，回到电脑继续",
  linked: "已关联，回到会话说「看手绘板」",
  busy: "已保存，会话空闲后再放入",
  unconfirmed: "已保存，请核对会话",
};
const format = (stamp: number) =>
  new Date(stamp).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const toTarget = (t: Thread): Target => ({ id: t.id, name: t.project + " / " + t.name });
const penSettleMs = 220;
const err = (e: unknown) => (e instanceof Error ? e.message : "连接失败");
async function api<T = unknown>(
  path: string,
  payload?: unknown,
  headers?: Record<string, string>
): Promise<T> {
  const res = await fetch(
    "/api/" + path,
    payload === undefined
      ? {}
      : {
          method: "POST",
          headers: { "X-Ink-Relay": "1", ...headers },
          body: payload instanceof Blob ? payload : JSON.stringify(payload),
        }
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "连接失败");
  return data;
}
function Dialog({
  title,
  close,
  children,
  wide,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialogBody">
        <div className="section">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Brand() {
  return (
    <div className="brand">
      <img src="/ink.svg" alt="" />
      Ink Relay
    </div>
  );
}
export function App({ info }: { info: Info }) {
  const [initial, setInitial] = useState<Scene>();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 4500);
    draft()
      .then((doc) => setInitial(doc || {}))
      .catch(() => setInitial({}))
      .finally(() => clearTimeout(timer));
    return () => clearTimeout(timer);
  }, []);
  if (!initial)
    return (
      <div className="splash">
        <Brand />
        <p>{slow ? "无法及时读取本机草稿，请重新载入。" : "正在读取本机草稿…"}</p>
        {slow && (
          <button className="solid" onClick={() => location.reload()}>
            重新载入
          </button>
        )}
      </div>
    );
  return <Board info={info} initial={initial} />;
}
function Board({ info, initial }: { info: Info; initial: LocalScene }) {
  const mobile = useMobile(info.host);
  const { inkTarget, ...initialScene } = initial;
  const [scene, setScene] = useState<Scene>(initialScene),
    [version, setVersion] = useState(0),
    [empty, setEmpty] = useState(!initial.elements?.length);
  const editor = useRef<Editor | null>(null),
    lastVersion = useRef(-1),
    dirty = useRef(!!initial.elements?.length);
  const [online, setOnline] = useState(false),
    [paired, setPaired] = useState(info.paired);
  const [panel, setPanel] = useState<Panel>(null),
    [problem, setProblem] = useState(""),
    [toast, setToast] = useState("");
  const [qr, setQR] = useState<Pair>(),
    [shot, setShot] = useState(info.shot),
    [preview, setPreview] = useState("");
  const [targets, setTargets] = useState<Targets>(),
    [target, setTarget] = useState<Target | undefined>(info.host ? undefined : inkTarget),
    [previewFailed, setPreviewFailed] = useState(false),
    [rows, setRows] = useState<Row[]>([]);
  const [last, setLast] = useState<Row>(),
    [saving, setSaving] = useState(false);
  const draftTimer = useRef<number>(),
    toastTimer = useRef<number>();
  const pending = useRef<LocalScene>({}),
    selected = useRef(target),
    previewBusy = useRef(false),
    previewChanged = useRef(false);
  const [incoming, setIncoming] = useState<Delivery[]>([]);
  const [seen, setSeen] = useState(() => localStorage.getItem("lastInbox"));
  const { frames, retry } = useInbox(incoming);
  const latest = incoming[0]?.id;
  const unread = latest && latest !== seen;
  useEffect(() => {
    if (panel === "inbox" && latest && unread) {
      setSeen(latest);
      localStorage.setItem("lastInbox", latest);
    }
  }, [panel, latest, unread]);
  const stage = useRef<HTMLElement>(null);
  const previewAfter = useRef(0);
  useEffect(() => {
    if (info.host) return;
    previewAfter.current = 0;
    return prioritizePen(
      stage.current!,
      () => editor.current,
      (active) => {
        // Avoid starting an expensive PNG export in the middle of handwriting.
        previewAfter.current = active ? Infinity : performance.now() + penSettleMs;
      }
    );
  }, [info.host, version]);
  const picker = useRef<HTMLInputElement>(null);
  const [paint, setPaint] = useState<Paint>("strokeColor");
  const ink = useRef<HTMLElement>(null);
  function openColors(key: Paint) {
    if (!editor.current) return;
    setPaint(key);
    setPanel("palette");
  }
  const [files, setFiles] = useState<Selection>();
  const [processing, setProcessing] = useState(false);
  const [sending, setSending] = useState(false);
  const fileBusy = processing || saving || sending;
  const dragging = useFileDrop(info.host, !!panel || fileBusy, openFiles);
  const receipt = useRef<AbortController>();
  useEffect(() => () => receipt.current?.abort(), []);
  useEffect(() => {
    // Refresh the toolbar after the editor has measured its new container.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    });
    observer.observe(stage.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  const close = () => {
    pending.current = {};
    setFiles(undefined);
    setPanel(null);
    setProblem("");
  };
  const notify = (s: string) => {
    receipt.current?.abort();
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 4600);
  };
  function chooseTarget(next?: Target) {
    selected.current = next;
    setTarget(next);
    const ed = editor.current;
    if (!info.host && ed?.getSceneElements().length) {
      void draft({ ...snapshot(ed), inkTarget: next }).catch(() =>
        notify("本地草稿无法写入，请手动保存")
      );
    }
  }
  function change({ inkTarget, ...doc }: LocalScene) {
    clearTimeout(draftTimer.current);
    editor.current = null;
    if (!info.host && inkTarget) chooseTarget(inkTarget);
    lastVersion.current = -1;
    dirty.current = false;
    setScene(doc);
    setEmpty(!doc.elements?.length);
    setVersion((x) => x + 1);
    const local: LocalScene = { ...doc, inkTarget: info.host ? undefined : selected.current };
    void draft(doc.elements?.length ? local : null).catch(() => notify("本地草稿无法写入，请手动保存"));
    close();
  }
  function replace(doc: LocalScene) {
    if (dirty.current && editor.current?.getSceneElements().length) {
      pending.current = doc;
      setPanel("replace");
    } else change(doc);
  }
  const loadHistory = () =>
    api<Row[]>("history")
      .then(setRows)
      .catch((e) => setProblem(err(e)));
  function openHistory() {
    setPanel("history");
    void loadHistory();
  }
  const receive = async (id: string) => {
    const res = await fetch("/api/shot/" + id);
    if (!res.ok) throw Error("截图已更新，请再试一次");
    const doc = await background(await res.blob());
    replace(doc);
    localStorage.setItem("lastShot", id);
    setShot("");
  };
  useEffect(() => {
    const stream = new EventSource("/api/events");
    stream.onopen = () => setOnline(true);
    stream.onerror = () => {
      setOnline(false);
      void fetch("/api/info")
        .then((r) => {
          if (r.status === 401) location.reload();
        })
        .catch(() => {});
    };
    stream.onmessage = (e) => {
      const data = JSON.parse(e.data);
      if (data.paired != null) setPaired(data.paired);
      if (data.saved) {
        setLast(data.saved);
        setRows((rows) => [data.saved, ...rows.filter((r) => r.id !== data.saved.id)].slice(0, 100));
        if (info.host && data.saved.state === "linked") notify(messages.linked);
      }
      if (typeof data.preview === "string") setPreview(data.preview);
      if (!info.host && Array.isArray(data.inbox)) {
        setIncoming(data.inbox);
        if (data.inbox.length && data.inbox[0].id !== localStorage.getItem("lastInbox")) {
          notify("收到新图片，点「收图」浏览");
        }
      }
      if (data.shot) {
        if (data.shot === localStorage.getItem("lastShot")) {
          setShot("");
          return;
        }
        setShot(data.shot);
        if (!info.host && !editor.current?.getSceneElements().length)
          receive(data.shot).catch((e) => notify(err(e)));
        else if (!info.host) notify("收到电脑截图，可在「电脑截图」中打开");
      }
    };
    return () => stream.close();
  }, []);
  async function pumpPreview() {
    const ed = editor.current;
    if (
      info.host ||
      previewBusy.current ||
      !previewChanged.current ||
      performance.now() < previewAfter.current ||
      !ed ||
      ed.getAppState().isLoading ||
      document.hidden
    )
      return;
    const to = selected.current;
    previewChanged.current = false;
    previewBusy.current = true;
    try {
      const png = ed.getSceneElements().length ? await render(ed, true) : new Blob();
      if (ed !== editor.current || to !== selected.current) {
        previewChanged.current = true;
        return;
      }
      const scope = to?.id ?? (to?.project ? "~new" : "");
      await api("preview", png, scope ? { "X-Ink-Target": scope } : undefined);
      setPreviewFailed(false);
    } catch {
      previewChanged.current = true;
      setPreviewFailed(true);
    } finally {
      previewBusy.current = false;
    }
  }
  useEffect(() => {
    if (!online || info.host) return;
    const refresh = () => {
      previewChanged.current = true;
      void pumpPreview();
    };
    refresh();
    const timer = window.setInterval(pumpPreview, 850);
    let settle = 0;
    const afterStroke = () => {
      clearTimeout(settle);
      settle = window.setTimeout(pumpPreview, penSettleMs + 10);
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pointerup", afterStroke);
    return () => {
      clearInterval(timer);
      clearTimeout(settle);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pointerup", afterStroke);
    };
  }, [online, target, version]);
  function changed() {
    const ed = editor.current;
    if (!ed) return;
    const state = ed.getAppState();
    if (!state.isLoading && state.penDetected) mobile.rememberMode(state.penMode);
    const stroke = state.currentItemStrokeColor;
    if (ink.current && ink.current.dataset.ink !== stroke) {
      ink.current.dataset.ink = stroke;
      ink.current.style.setProperty("--ink", stroke);
    }
    const elements = ed.getSceneElements();
    const v = getSceneVersion(elements);
    if (lastVersion.current === v) return;
    if (lastVersion.current >= 0) dirty.current = true;
    lastVersion.current = v;
    setEmpty(!elements.length);
    previewChanged.current = true;
    clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      void draft(
        elements.length ? { ...snapshot(ed), inkTarget: info.host ? undefined : selected.current } : null
      ).catch(() => notify("草稿缓存已满，请手动保存"));
    }, 550);
  }
  function init(ed: Editor) {
    editor.current = ed;
    requestAnimationFrame(() => {
      if (ed !== editor.current) return;
      // Excalidraw resets penDetected when restoring a finger-enabled scene.
      // Keep our input choice even if a stylus reports itself as a real pen.
      if (!info.host && !ed.getAppState().penDetected) {
        ed.updateScene({ appState: { penDetected: true }, captureUpdate: CaptureUpdateAction.NEVER });
      }
      ed.setActiveTool({ type: "freedraw" });
      if (scene.elements?.length)
        ed.scrollToContent(undefined, { fitToContent: true, viewportZoomFactor: 0.83 });
    });
  }
  async function save(place: boolean) {
    if (!editor.current || saving) return;
    if (place && !target) {
      openTargets();
      return;
    }
    setSaving(true);
    const ed = editor.current,
      v = lastVersion.current;
    try {
      const doc = snapshot(ed),
        png = (await dataUrl(await render(ed))).split(",")[1];
      const row = await api<Row>("save", { scene: doc, png, target: place ? target : undefined });
      if (v === lastVersion.current && ed === editor.current) dirty.current = false;
      setLast(row);
      if (row.thread) chooseTarget(toTarget(row.thread));
      notify(messages[row.state]);
      return true;
    } catch (e) {
      notify(err(e));
      return false;
    } finally {
      setSaving(false);
    }
  }
  function openTargets() {
    setPanel("targets");
    setProblem("");
    setTargets(undefined);
    api<Targets>("targets")
      .then(setTargets)
      .catch((e) => setProblem(err(e)));
  }
  function pair(address?: string) {
    setPanel("pair");
    setQR(undefined);
    setProblem("");
    api<Pair>("qr", { address })
      .then(setQR)
      .catch((e) => setProblem(err(e)));
  }
  function openPicture(image: BoardImage) {
    setFiles(undefined);
    replace(imageScene(image, { x: 0, y: 0, scale: 1 }));
  }
  async function openFiles(list: File[], at?: Point) {
    if (!info.host || fileBusy || panel) return;
    setProcessing(true);
    setProblem("");
    try {
      const items = await prepareImages(list);
      if (items.length === 1 && editor.current && !editor.current.getSceneElements().length)
        openPicture(items[0]);
      else {
        setFiles({ items, at });
        setPanel("files");
      }
    } catch (e) {
      notify(err(e));
    } finally {
      setProcessing(false);
    }
  }
  function insertPicture(image: BoardImage) {
    if (!editor.current) return;
    insertImage(editor.current, image, files?.at);
    returnToBoard();
  }
  function returnToBoard() {
    close();
    // Once the modal is gone, return native undo/delete shortcuts to the editor.
    requestAnimationFrame(() =>
      stage.current?.querySelector<HTMLElement>(".excalidraw")?.focus({ preventScroll: true })
    );
  }
  async function checkReceipt(items: Delivery[]) {
    const controller = new AbortController();
    receipt.current = controller;
    const { signal } = controller;
    for (let i = 0; i < 6; i++) {
      await new Promise((done) => window.setTimeout(done, 850));
      if (signal.aborted) return;
      try {
        const status = await fetch("/api/inbox", { signal });
        if (!status.ok) return;
        const data: { items: Delivery[] } = await status.json();
        if (
          !signal.aborted &&
          items.every((row) => data.items.some((f) => f.id === row.id && f.received))
        ) {
          notify("设备已收到 " + items.length + " 张图片");
          return;
        }
      } catch {
        return;
      }
    }
  }
  async function pushToPad(images?: BoardImage[]) {
    const ed = editor.current;
    if (!info.host || fileBusy || !ed) return;
    if (!paired) {
      pair();
      return;
    }
    setSending(true);
    setProblem("");
    try {
      const list = images ?? [await boardPicture(ed)];
      const { connected, items } = await api<{ connected: boolean; items: Delivery[] }>("inbox", {
        items: list.map((f) => ({ name: f.name, png: f.url.split(",")[1] })),
      });
      if (images) close();
      notify(connected ? "已发送，等待设备接收" : "已排队，设备重连后可在「收图」查看");
      if (connected) void checkReceipt(items);
    } catch (e) {
      if (images) setProblem(err(e));
      else notify(err(e));
    } finally {
      setSending(false);
    }
  }
  async function send(blob: Blob) {
    try {
      const image = await preparePng(blob, "截图");
      await api("shot", image.blob);
      close();
      notify("已发送，手机或平板可接收截图");
    } catch (e) {
      setProblem(err(e));
    }
  }
  useEffect(() => {
    if (panel !== "shot" || !info.host) return;
    function paste(e: ClipboardEvent) {
      const file = e.clipboardData?.files[0];
      if (file) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void send(file);
      }
    }
    window.addEventListener("paste", paste, true);
    return () => window.removeEventListener("paste", paste, true);
  }, [panel]);
  async function openFolder(row?: Row) {
    if (!info.host) return;
    setProblem("");
    try {
      await api("open-folder", row ? { id: row.id } : {});
    } catch (e) {
      if (panel === "history") setProblem(err(e));
      else notify(err(e));
    }
  }
  async function copyFolder() {
    if (!info.host || !info.root) return;
    try {
      await navigator.clipboard.writeText(info.root);
      close();
      notify("已复制保存路径");
    } catch {
      setProblem("无法写入剪贴板，请手动复制下方路径");
    }
  }
  const launchLink = (row: Row) =>
    info.host &&
    row.thread && (
      <a className="launch" href={"codex://threads/" + row.thread.id}>
        打开会话 <ArrowUpRight />
      </a>
    );
  async function copyImage(row: Row) {
    try {
      const blob = fetch("/api/history/" + row.id + ".png").then((r) => r.blob());
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      close();
      notify("已复制图片，可在目标会话按 Ctrl + V");
    } catch {
      setProblem("请允许浏览器将图片写入剪贴板");
    }
  }
  const host = info.host;
  return (
    <div className={mobile.phone ? "app phone" + (mobile.full ? "" : " simple") : "app"}>
      <header>
        <Brand />
        <span className={"status " + (online && !previewFailed ? "ok" : "")}>
          <i />
          {!online ? "重连中" : previewFailed ? "预览重试中" : "已连接"}
        </span>
        <nav>
          <button
            type="button"
            className="open-palette"
            aria-label="选色板"
            title="选色板"
            onClick={() => openColors("strokeColor")}
          >
            <i ref={ink} className="color-ring" />
            <span>选色板</span>
          </button>
          {!mobile.phone && (
            <button title="新画布" aria-label="新画布" disabled={saving} onClick={() => replace({})}>
              <FilePlus2 />
              <span>新画布</span>
            </button>
          )}
          {host && (
            <>
              <input
                hidden
                type="file"
                ref={picker}
                aria-label="选择本地图片"
                accept="image/*,.avif,.jfif,.webp,.bmp,.ico,.svg"
                multiple
                onChange={(e) => {
                  const list = Array.from(e.currentTarget.files || []);
                  e.currentTarget.value = "";
                  if (list.length) void openFiles(list);
                }}
              />
              <button
                className="import-button"
                title="置入图片，也可直接拖到画布"
                aria-label="置入图片"
                disabled={fileBusy}
                onClick={() => picker.current?.click()}
              >
                {processing ? <LoaderCircle className="spin" /> : <ImagePlus />}
                <span>置入图片</span>
              </button>
            </>
          )}
          {!host && (
            <button
              title="收图"
              aria-label="收图"
              className={"inbox-button" + (unread ? " accent" : "")}
              onClick={() => setPanel("inbox")}
            >
              <Inbox />
              <span>收图</span>
              {unread && <b>{incoming.length}</b>}
            </button>
          )}
          {mobile.phone ? (
            <button
              className={shot ? "dot" : ""}
              aria-label="更多"
              title="更多"
              onClick={() => setPanel("mobile")}
            >
              <Ellipsis />
            </button>
          ) : (
            <>
              <button
                title={host ? "发送截图" : "电脑截图"}
                aria-label="截图"
                className={shot && !host ? "dot" : ""}
                onClick={() => setPanel("shot")}
              >
                <ScanLine />
                <span>{host ? "发截图" : "截图"}</span>
              </button>
              <button title="历史草图" aria-label="历史草图" onClick={openHistory}>
                <History />
                <span>历史</span>
              </button>
            </>
          )}
          {host && (
            <>
              <button
                aria-label="实时预览"
                title="实时预览"
                className={preview ? "dot" : ""}
                onClick={() => setPanel("preview")}
              >
                <Monitor />
                <span>预览</span>
              </button>
              <button
                title="配对手机或平板"
                aria-label="配对设备"
                className={paired ? "" : "accent"}
                onClick={() => pair()}
              >
                <QrCode />
                <span>{paired ? "已配对" : "配对设备"}</span>
              </button>
              <button
                className="solid send-pad"
                aria-label="发到设备"
                title={
                  empty
                    ? "打开图片或画草图后可发送"
                    : paired
                      ? "发送当前画布到手机或平板"
                      : "请先配对设备"
                }
                disabled={empty || fileBusy || !online}
                onClick={() => void pushToPad()}
              >
                {sending ? <LoaderCircle className="spin" /> : <Send />}
                <span>发到设备</span>
              </button>
            </>
          )}
        </nav>
      </header>
      <main ref={stage}>
        <Excalidraw
          key={version}
          excalidrawAPI={init}
          langCode="zh-CN"
          theme="light"
          onChange={changed}
          generateIdForFile={uid}
          initialData={{
            ...scene,
            scrollToContent: true,
            appState: {
              currentItemStrokeColor: "#202736",
              currentItemRoughness: 0,
              ...scene.appState,
              penMode: mobile.penOnly,
              penDetected: !host,
            },
          }}
          validateEmbeddable={false}
          aiEnabled={false}
          onLinkOpen={(_, e) => e.preventDefault()}
          UIOptions={{ canvasActions: { toggleTheme: false } }}
        >
          <MainMenu>
            <MainMenu.DefaultItems.LoadScene />
            <MainMenu.DefaultItems.SaveToActiveFile />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
          </MainMenu>
        </Excalidraw>
        <PaletteLinks stage={stage} open={openColors} />
        {dragging && (
          <div className="drop-cover">
            <ImagePlus />
            <strong>松开以置入图片</strong>
            <span>最多 8 张，可在电脑编辑或发送到设备</span>
          </div>
        )}
        {empty && !dragging && (
          <div className="hint">
            <PenLine />
            <strong>
              {host ? "在这里画草图" : mobile.penOnly ? "用手写笔开始画" : "用手指或电容笔开始画"}
            </strong>
            <span>
              {host ? (
                <>
                  拖动图片到这里，或
                  <button
                    className="pick-link"
                    disabled={fileBusy}
                    onClick={() => picker.current?.click()}
                  >
                    选择图片
                  </button>
                </>
              ) : mobile.phone && !mobile.penOnly ? (
                "双指移动和缩放画布"
              ) : (
                "画完在电脑说「看手绘板」，无需保存"
              )}
            </span>
          </div>
        )}
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </main>
      <footer>
        <button className="target" onClick={openTargets} aria-label="选择会话">
          <MessagesSquare />
          <span>{target?.name || (mobile.phone ? "选会话" : "选择 Codex 会话")}</span>
          <ChevronDown />
        </button>
        <div className="feedback">
          {last ? (
            <>
              {messages[last.state]}
              {launchLink(last)}
            </>
          ) : (
            <>
              <Layers /> {host ? "放入后等你发指令" : "说「看手绘板」即可取草稿"}
            </>
          )}
        </div>
        <div className="actions">
          {host && (
            <button
              className="open-location"
              title="打开保存文件夹"
              aria-label="打开保存文件夹"
              onClick={() => void openFolder()}
            >
              <FolderOpen />
              保存目录
            </button>
          )}
          <button className="outlined" disabled={saving || empty || !online} onClick={() => save(false)}>
            <Save />
            仅保存
          </button>
          <button className="solid" disabled={saving || empty || !online} onClick={() => save(true)}>
            {saving ? <LoaderCircle className="spin" /> : <Plus />}放入会话
          </button>
        </div>
      </footer>
      {panel && (
        <Dialog
          title={
            {
              mobile: "更多",
              palette: "选色板",
              files: "置入图片",
              inbox: "收图",
              pair: "配对手机或平板",
              history: "历史草图",
              targets: "选择 Codex 会话",
              projects: "新建会话",
              shot: host ? "发送截图到设备" : "电脑截图",
              preview: "设备实时预览",
              replace: "切换画布前保存？",
            }[panel]
          }
          close={panel === "files" && sending ? () => {} : close}
          wide={panel === "preview" || (panel === "inbox" && !!incoming.length)}
        >
          {problem && <p className="warn">{problem}</p>}
          {panel === "mobile" && (
            <MobileMenu
              penOnly={mobile.penOnly}
              full={mobile.full}
              empty={empty}
              saving={saving}
              shot={!!shot}
              onMode={(penMode) => {
                editor.current?.updateScene({
                  appState: { penMode, penDetected: true },
                  captureUpdate: CaptureUpdateAction.NEVER,
                });
                mobile.rememberMode(penMode);
                returnToBoard();
              }}
              onTools={() => {
                if (mobile.full) editor.current?.setActiveTool({ type: "freedraw" });
                mobile.toggleTools();
                returnToBoard();
              }}
              onNew={() => replace({})}
              onHistory={openHistory}
              onShot={() => setPanel("shot")}
              onFit={() => {
                editor.current?.scrollToContent(undefined, {
                  fitToContent: true,
                  viewportZoomFactor: 0.8,
                });
                returnToBoard();
              }}
            />
          )}
          {panel === "palette" && editor.current && (
            <Palette editor={editor.current} initial={paint} done={returnToBoard} />
          )}
          {panel === "files" && files && (
            <FileChoices
              items={files.items}
              empty={empty}
              busy={fileBusy}
              paired={paired}
              open={openPicture}
              insert={insertPicture}
              send={() => void pushToPad(files.items)}
            />
          )}
          {panel === "inbox" && (
            <InboxGallery
              frames={frames}
              retry={retry}
              empty={empty}
              saveDraft={() => save(false)}
              apply={(doc) => {
                change(doc);
                notify("已替换为所选底图，可直接批注");
              }}
            />
          )}
          {panel === "pair" && (
            <>
              <p>
                用同一可信局域网内的手机或平板扫码。建议用 Safari 或 Chrome 打开，二维码 3 分钟内有效。
              </p>
              {paired && (
                <p className="warn">已配对一台设备。扫码将替换原设备，请先保存原设备上的重要草稿。</p>
              )}
              {qr && (
                <>
                  <img alt="一次性配对码" className="qr" src={qr.qr} />
                  <div className="center">{qr.url}</div>
                  {!paired && (
                    <p>
                      扫码超时？请连接电脑所在路由器的主 Wi-Fi。常见的 /24 家庭网络中，设备地址应为{" "}
                      <b>{qr.ip.split(".").slice(0, 3).join(".")}.x</b>。在 浏览器打开{" "}
                      <b>{qr.url}ink.svg</b> 应能看到蓝色图标。
                    </p>
                  )}
                  {qr.addresses.length > 1 && (
                    <select value={qr.ip} onChange={(e) => pair(e.target.value)}>
                      {qr.addresses.map((ip) => (
                        <option key={ip}>{ip}</option>
                      ))}
                    </select>
                  )}
                </>
              )}
              {!paired && <p>等待配对</p>}
              <div className="section">
                <button className="accent" onClick={() => pair(qr?.ip)}>
                  <RefreshCw />
                  刷新二维码
                </button>
                {paired && (
                  <button
                    onClick={() =>
                      api("revoke", {})
                        .then(close)
                        .catch((e) => setProblem(err(e)))
                    }
                  >
                    <Unplug />
                    解除配对
                  </button>
                )}
              </div>
            </>
          )}
          {panel === "targets" && (
            <>
              <button
                className="line new"
                onClick={() => setPanel("projects")}
                disabled={!targets?.projects.length}
              >
                <Plus />
                新建会话
                <ChevronRight />
              </button>
              <h3>最近活跃</h3>
              {!targets && !problem && <p>读取本机 Codex…</p>}
              {targets && !targets.recent.length && <p>请先在电脑打开项目并发起一次对话。</p>}
              {targets &&
                [...targets.recent, ...targets.created].map((t, i) => (
                  <div key={t.id}>
                    {i === targets.recent.length && <h3>从画板新建</h3>}
                    <button
                      className="line"
                      onClick={() => {
                        chooseTarget(toTarget(t));
                        close();
                      }}
                    >
                      <MessagesSquare />
                      <span>
                        {t.name}
                        <small>
                          {t.project} · {format(t.updated * 1000)} · {t.id.slice(-6)}
                        </small>
                      </span>
                      {target?.id === t.id && <Check />}
                    </button>
                  </div>
                ))}
              {!host && target && (
                <button
                  className="line"
                  onClick={() => {
                    chooseTarget();
                    close();
                  }}
                >
                  <X /> 取消指定会话
                </button>
              )}
              <p>
                {host
                  ? "选择后点「放入会话」。只追加图片，等下一条指令再响应。"
                  : target?.project
                    ? "点「放入会话」创建会话后，才能在新会话看草稿。"
                    : target
                      ? "只有选中的会话能看当前草稿。"
                      : "未指定时，可在任一本机会话说「看手绘板」。选定后仅该会话能看草稿。"}
              </p>
            </>
          )}
          {panel === "projects" && (
            <>
              <p>从最近使用的项目中选择。放入首张图时才会创建会话。</p>
              {targets?.projects.map((t) => (
                <button
                  key={t.id}
                  className="line"
                  onClick={() => {
                    chooseTarget({ project: t.id, name: t.name + " / 新会话" });
                    close();
                  }}
                >
                  <FolderOpen />
                  {t.name}
                  <small>{t.id.slice(-5)}</small>
                </button>
              ))}
            </>
          )}
          {panel === "history" && (
            <>
              {host && info.root && (
                <div className="saved-folder">
                  <div className="folder-actions">
                    <button className="accent" onClick={() => void openFolder()}>
                      <FolderOpen />
                      打开保存文件夹
                    </button>
                    <button onClick={copyFolder}>
                      <Copy />
                      复制路径
                    </button>
                  </div>
                  <p className="path" dir="ltr">
                    {info.root}
                  </p>
                  <small>最新图片为 latest.png，各次保存的版本在 history 文件夹。</small>
                </div>
              )}
              {!rows.length && <p>保存的草图会显示在这里。</p>}
              {rows.map((r) => (
                <div className="record" key={r.id}>
                  <button
                    className="line"
                    onClick={() =>
                      api<Scene>("history/" + r.id + ".excalidraw")
                        .then((doc) =>
                          replace({ ...doc, inkTarget: r.thread ? toTarget(r.thread) : undefined })
                        )
                        .catch((e) => setProblem(err(e)))
                    }
                  >
                    <img loading="lazy" src={"/api/history/" + r.id + ".png"} alt="恢复草图" />
                    <span>
                      {format(r.time)}
                      <small>{r.thread?.name}</small>
                      <small>{messages[r.state]}</small>
                    </span>
                  </button>
                  {host && (
                    <div className="controls">
                      <button className="launch" onClick={() => void openFolder(r)}>
                        <FolderSearch />
                        定位图片
                      </button>
                      <button className="launch" onClick={() => copyImage(r)}>
                        复制图片
                      </button>
                      {launchLink(r)}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
          {panel === "shot" && (
            <>
              {host && (
                <>
                  <p>
                    用 Win + Shift + S 截图，然后在这里按 Ctrl + V。
                    {info.hotkey ? "也可直接按 Ctrl + Alt + I 推送剪贴板图片。" : ""}
                  </p>
                  <label className="upload">
                    <ImagePlus />
                    从电脑选择图片
                    <input
                      hidden
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void send(file);
                      }}
                    />
                  </label>
                </>
              )}
              {shot ? (
                <>
                  <img className="image" src={"/api/shot/" + shot} alt="最近的截图" />
                  <button
                    className="solid"
                    onClick={() => receive(shot).catch((e) => setProblem(err(e)))}
                  >
                    作为锁定底图打开
                  </button>
                </>
              ) : (
                !host && <p>等待电脑发送截图。空白画布会自动接收。</p>
              )}
            </>
          )}
          {panel === "preview" &&
            (preview ? (
              <img className="image" alt="设备画面" src={"/api/preview?v=" + preview} />
            ) : (
              <p>等待手机或平板落笔。这里只显示画布内容。</p>
            ))}
          {panel === "replace" && (
            <>
              <p>当前画布有未保存的内容。</p>
              <div className="section">
                <button onClick={() => change(pending.current)}>放弃更改</button>
                <button
                  disabled={saving}
                  className="solid"
                  onClick={async () => {
                    if (await save(false)) change(pending.current);
                  }}
                >
                  保存并切换
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
