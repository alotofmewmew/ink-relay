import { spawn } from "node:child_process";
import { join } from "node:path";

// The server decides the full path. Never accept an executable, command line,
// or destination path from the browser.
export async function showInExplorer(path, selectFile = false) {
  if (process.platform !== "win32" || !process.env.SystemRoot) throw Error("需要 Windows 资源管理器");
  await new Promise((resolve, reject) => {
    const explorer = spawn(
      join(process.env.SystemRoot, "explorer.exe"),
      selectFile ? ["/select,", path] : [path],
      {
        shell: false,
        stdio: "ignore",
        windowsHide: false,
      }
    );
    explorer.once("error", reject);
    explorer.once("spawn", () => {
      explorer.unref();
      resolve();
    });
  });
}
