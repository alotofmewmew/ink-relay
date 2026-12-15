# Trying changes · 参与开发

This is a spare-time project. Small fixes, reports with a minimal example and notes about testing on different devices are welcome. The interface is in Chinese. Issues in Chinese or English are fine.

Use a separate checkout, Node.js 24 and a test data directory outside the checkout. Stop other copies of Ink Relay before using the same port. For the automated checks below, the test services select temporary directories and loopback ports.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run format:check
npm.cmd test
npm.cmd run build
.\scripts\build-tray.cmd
npm.cmd run test:ui
```

The browser tests need Chrome. Set `CHROME_PATH` if it is installed elsewhere. The tests use generated samples and include a deliberate resource load failure to verify reconnection. `npm.cmd run test:codex` is optional. It needs a local Codex CLI and uses a temporary profile with a loopback model stub.

When changing dependencies, inspect `npm.cmd audit` and the lockfile diff. Keep the Nano ID, Lodash ES and KaTeX overrides under review when updating Excalidraw. Test drawing and image exchange after a change. The [security notes](SECURITY.md) explain the limits of these checks.

## Before sharing

1. Review the staged diff. Use synthetic sketches and remove personal details. Never include a pairing URL, real screenshots, the data directory, generated bundles or a local Codex profile.
2. In a Git checkout, run `npm.cmd run check:source` after staging. This checks the files in the Git index, including paths, common credential patterns and the npm registry. It does not check previous commits or replace manual review.
3. The four [illustrations](docs/illustrations.md) are checked by path and SHA-256. Review any replacement for private content before updating its digest in [the source check](scripts/check-source.mjs). Keep the general image exclusion in place.
4. Keep binary releases separate until the [third-party review](THIRD_PARTY_NOTICES.md) is complete.

For an overview of the code, see [the code map](docs/architecture.md). Please keep drawing and local saving usable without Codex.
