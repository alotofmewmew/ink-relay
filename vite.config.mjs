import { defineConfig } from "vite";
export default defineConfig({
  build: { reportCompressedSize: false, target: ["safari16", "chrome110"] },
  plugins: [
    {
      name: "offline-excalidraw-fonts",
      transform(code, id) {
        if (!id.includes("@excalidraw/excalidraw/dist/") || !code.includes("ASSETS_FALLBACK_URL"))
          return;
        // Even listing an external font as a fallback can trigger requests in Safari.
        return code.replace(
          /"ASSETS_FALLBACK_URL",`https:\/\/esm\.sh\/.*?\/dist\/prod\/`/g,
          '"ASSETS_FALLBACK_URL",location.origin+"/"'
        );
      },
    },
  ],
});
