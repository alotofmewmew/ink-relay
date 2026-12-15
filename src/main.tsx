import type { Info } from "./App";

Object.assign(window, { EXCALIDRAW_ASSET_PATH: location.origin + "/" });
const message = document.getElementById("startup")!;
const retry = document.getElementById("retry") as HTMLAnchorElement;
retry.onclick = (event) => {
  event.preventDefault();
  location.reload();
};

async function connect(path: string, code?: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch("/api/" + path, {
      signal: controller.signal,
      ...(code
        ? { method: "POST", headers: { "X-Ink-Relay": "1" }, body: JSON.stringify({ code }) }
        : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "请在电脑上刷新配对码，再扫码。");
    return data;
  } finally {
    clearTimeout(timer);
  }
}
async function start() {
  const code = new URLSearchParams(location.hash.slice(1)).get("pair");
  if (code) {
    message.textContent = "已连接到电脑，正在配对…";
    await connect("pair", code);
    history.replaceState(null, "", location.pathname);
  }
  const info: Info = await connect("info");
  message.textContent = info.host ? "正在打开手绘板…" : "配对成功，正在打开手绘板…";
  const slow = setTimeout(() => {
    message.textContent = "画板载入较慢。请检查 Wi-Fi 连接，或重新载入。";
  }, 12000);
  try {
    const [{ createRoot }, { App }] = await Promise.all([import("react-dom/client"), import("./App")]);
    createRoot(document.getElementById("root")!).render(<App info={info} />);
  } catch {
    message.textContent = "已连接到电脑，但画板资源载入失败。请重新载入，仍失败请检查 Safari 版本。";
  } finally {
    clearTimeout(slow);
  }
}
start().catch((e) => {
  message.textContent =
    e instanceof TypeError || e?.name === "AbortError"
      ? "连接电脑超时。请检查 Wi-Fi 和代理设置，再重新载入。"
      : e.message;
});
