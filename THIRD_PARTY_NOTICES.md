# Third-party notices

The [MIT license](LICENSE) in this repository covers Ink Relay's original work. Each dependency retains its own copyright and license. This source distribution includes no installed npm packages, compiled app, font binaries, Codex executable or user artwork.

## Direct runtime dependencies

| Component | Version in the lockfile | License text |
| --- | --- | --- |
| [Excalidraw](https://github.com/excalidraw/excalidraw/blob/v0.18.1/LICENSE) | 0.18.1 | [MIT, Copyright 2020 Excalidraw](licenses/Excalidraw.txt) |
| [React and React DOM](https://github.com/facebook/react/blob/v18.3.1/LICENSE) | 18.3.1 | [MIT, Facebook and its affiliates](licenses/React.txt) |
| [Lucide React](https://lucide.dev/license) | 0.550.0 | [ISC and MIT for portions derived from Feather](licenses/Lucide.txt) |
| [node-qrcode](https://github.com/soldair/node-qrcode/blob/v1.5.4/license) | 1.5.4 | [MIT, Ryan Day](licenses/QRCode.txt) |

The [lockfile](package-lock.json) identifies indirect and development dependencies. Run `npm.cmd ls --all` after installation to inspect the resolved tree. A list of direct dependencies alone does not cover the obligations for a compiled distribution.

## Fonts in local builds

The [font copy step](scripts/fonts.mjs) copies the [font assets supplied with Excalidraw 0.18.1](https://github.com/excalidraw/excalidraw/tree/v0.18.1/packages/excalidraw/fonts) from the locally installed npm package to `dist/fonts`. The board serves them from Windows to browsers, including the paired iPad. The Vite configuration points the font fallback at the local server.

| Installed font folders | Notes for anyone repackaging the build |
| --- | --- |
| Assistant, Cascadia, Excalifont, Lilita, Nunito, Virgil, Xiaolai | Review the [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/), the copyright notices and reserved names for each exact font. See the [Excalifont metadata](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/fonts/Excalifont/index.ts). |
| ComicShanns | The installed version 1.3.0 embeds its MIT notice and contributor credits in the font metadata. |
| Liberation | The installed Liberation Sans reports version 1.05. Review the [original GPL and font exception](https://www.redhat.com/en/blog/liberation-fonts) and the corresponding source obligations for that version. Newer OFL releases have different terms. |

Before sharing a built folder or an installer, verify the exact bundled files, retain applicable license and attribution texts, and meet any source distribution requirements. That review is still pending for binaries. Keep this beta source-only.

Codex is an optional, separately installed program. Ink Relay is an independent project and has no affiliation with OpenAI or Excalidraw.
