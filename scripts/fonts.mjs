import { cp } from "node:fs/promises";
await cp("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "dist/fonts", { recursive: true });
