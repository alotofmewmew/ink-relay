import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, LoaderCircle } from "lucide-react";
import { background, type Scene } from "./board";

export type Delivery = {
  id: string;
  name: string;
  width: number;
  height: number;
  received: boolean;
};
type Media = { blob: Blob; url: string };
type Frame = Delivery & { media?: Media | null };

// Download once per list update. Thumbnails, viewer and canvas share the same bytes.
// Only acknowledge after the tablet browser successfully decoded the supplied PNG.
export function useInbox(items: Delivery[]) {
  const [loaded, setLoaded] = useState<Record<string, Media | null>>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!items.length) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const urls: string[] = [];
    setLoaded({});
    async function load(item: Delivery) {
      try {
        const response = await fetch("/api/inbox/" + item.id, { signal });
        if (!response.ok) throw Error();
        const blob = await response.blob();
        if (signal.aborted) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        const img = new Image();
        img.src = url;
        await img.decode();
        if (signal.aborted) return;
        setLoaded((old) => ({ ...old, [item.id]: { blob, url } }));
        if (!item.received)
          void fetch("/api/inbox/received", {
            method: "POST",
            headers: { "X-Ink-Relay": "1" },
            body: JSON.stringify({ id: item.id }),
            signal,
          })
            .then((response) => response.json())
            .catch(() => {});
      } catch {
        if (!signal.aborted) setLoaded((old) => ({ ...old, [item.id]: null }));
      }
    }
    async function worker(queue: Delivery[]) {
      while (queue.length && !signal.aborted) await load(queue.shift()!);
    }
    const queue = items.slice();
    void worker(queue);
    void worker(queue);
    return () => {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [items, retry]);
  return {
    frames: items.map((item) => ({ ...item, media: loaded[item.id] })),
    retry: () => setRetry((v) => v + 1),
  };
}

export function InboxGallery({
  frames,
  retry,
  empty,
  saveDraft,
  apply,
}: {
  frames: Frame[];
  retry: () => void;
  empty: boolean;
  saveDraft: () => Promise<boolean | undefined>;
  apply: (doc: Scene) => void;
}) {
  const [active, setActive] = useState(frames[0]?.id);
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const startX = useRef<number>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const index = Math.max(
    0,
    frames.findIndex((f) => f.id === active)
  );
  const item = frames[index];
  const confirming = !!item && confirm === item.id && !empty;
  function choose(i: number) {
    if (!frames[i] || loading) return;
    setActive(frames[i].id);
    setConfirm("");
    setProblem("");
  }
  async function accept(archive: boolean) {
    if (!item.media || loading) return;
    if (!empty && !confirming) {
      setConfirm(item.id);
      return;
    }
    setProblem("");
    setLoading(true);
    try {
      const scene = await background(item.media.blob);
      if (!mounted.current) return;
      if (archive && !(await saveDraft())) throw Error("保存失败，已保留当前草稿");
      if (mounted.current) apply(scene);
    } catch (e) {
      if (mounted.current) setProblem(e instanceof Error ? e.message : "无法打开图片，已保留当前草稿");
    } finally {
      if (mounted.current) setLoading(false);
    }
  }
  if (!item) return <p>还没有收到图片。Codex 推送的图片会显示在这里。</p>;
  return (
    <div className="gallery">
      <div
        className="gallery-view"
        onTouchStart={(e) => {
          startX.current = e.touches.length === 1 ? e.touches[0].clientX : undefined;
        }}
        onTouchEnd={(e) => {
          if (startX.current === undefined) return;
          const dx = e.changedTouches[0].clientX - startX.current;
          if (Math.abs(dx) > 55) choose(index + (dx < 0 ? 1 : -1));
          startX.current = undefined;
        }}
      >
        <button aria-label="上一张" disabled={loading || !index} onClick={() => choose(index - 1)}>
          <ChevronLeft />
        </button>
        {item.media ? (
          <img draggable={false} src={item.media.url} alt={item.name} />
        ) : item.media === null ? (
          <button onClick={retry}>加载失败，重新接收</button>
        ) : (
          <LoaderCircle aria-label="正在接收" className="spin" />
        )}
        <button
          aria-label="下一张"
          disabled={loading || index === frames.length - 1}
          onClick={() => choose(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="gallery-meta">
        <strong>{item.name}</strong>
        <small>
          {item.width} × {item.height}
        </small>
        <small>
          {index + 1} / {frames.length}
        </small>
      </div>
      <div className="gallery-thumbs">
        {frames.map((f, i) => (
          <button
            key={f.id}
            aria-label={"预览" + f.name}
            aria-pressed={f.id === item.id}
            disabled={loading}
            onClick={() => choose(i)}
          >
            {f.media ? <img alt="" src={f.media.url} /> : i + 1}
          </button>
        ))}
      </div>
      {problem && (
        <p role="alert" className="warn">
          {problem}
        </p>
      )}
      <div className="gallery-actions">
        {confirming ? (
          <>
            <p>替换后将清除当前笔迹。需要保留原稿可先保存。</p>
            <button key="cancel" disabled={loading} onClick={() => setConfirm("")}>
              返回
            </button>
            <button
              disabled={loading || !item.media}
              className="outlined"
              onClick={() => void accept(false)}
            >
              直接替换
            </button>
            <button
              disabled={loading || !item.media}
              className="solid"
              onClick={() => void accept(true)}
            >
              保存并替换
            </button>
          </>
        ) : (
          <>
            <p>选中的图片会锁定为底图，方便用笔批注。</p>
            <button
              disabled={loading || !item.media}
              className="solid"
              onClick={() => void accept(false)}
            >
              {loading ? <LoaderCircle className="spin" /> : <ImagePlus />}
              {empty ? "用作底图" : "替换当前草稿"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
