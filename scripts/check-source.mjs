// Review the exact Git index, including on Windows before the first commit.
// A guard against common mistakes, not a replacement for reviewing the diff.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
const paths = new Map();
// Only these reviewed illustrations may be binary. A screenshot renamed
// to match a documentation asset must still fail the source check.
const illustrations = new Map([
  ["docs/images/01-pairing.png", "26d450378127bfb3f042b2ed19631821070558fbb28dfbc59355c548b1b6db4d"],
  ["docs/images/02-live-sketch.png", "c442e4fe6edf0564a7470d1b6c184da830bad24d9d4c4924d70263ebff7870cf"],
  ["docs/images/03-annotate.png", "080e0b1c3e95ceb299e584a7b3342b27dcb9e718bcf2eb3258169805025b4465"],
  ["docs/images/04-iterate.png", "ecd258f75b651908bc527442481c5b2f129cdc008e69b1b585223a92ce839368"],
]);
const allowed = [
  /^(?:\.gitattributes|\.gitignore|\.prettierrc\.json|LICENSE|(?:README(?:\.zh-CN)?|THIRD_PARTY_NOTICES|SECURITY|CONTRIBUTING|CHANGELOG)\.md|Start Ink Relay\.cmd|index\.html|package(?:-lock)?\.json|tsconfig\.json|vite\.config\.mjs)$/,
  /^\.github\/(?:workflows\/[\w-]+\.ya?ml|ISSUE_TEMPLATE\/[\w-]+\.(?:md|ya?ml))$/,
  /^(?:src|scripts|server|test)\/(?:[\w-]+\/)*[\w.-]+\.(?:mjs|ts|tsx|cs|cmd|css)$/,
  /^docs\/[\w.-]+\.md$/,
  /^licenses\/[\w.-]+\.txt$/,
  /^public\/ink\.svg$/,
  /^integrations\/codex\/ink-relay\/(?:SKILL\.md|agents\/openai\.yaml|scripts\/read\.mjs)$/,
];
const sensitive = [
  /[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+/i,
  /(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_-]{24,}/,
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  /[#?&]pair=[a-zA-Z0-9_-]{20,}/,
  /(?:^|[\s"'])ink=[a-zA-Z0-9_-]{40,}/,
];
for (const entry of git("ls-files", "--stage", "-z").split("\0").filter(Boolean)) {
  const meta = entry.slice(0, entry.indexOf("\t"));
  const path = entry.slice(meta.length + 1);
  const [mode, id, stage] = meta.split(" ");
  assert.ok(
    /^100(644|755)$/.test(mode) &&
      stage === "0" &&
      (illustrations.has(path) || allowed.some((rule) => rule.test(path))),
    "Review file type or path before sharing: " + path
  );
  paths.set(path, id);
}
// Read the staged blobs together. Git reports byte lengths, not character counts.
const batch = execFileSync("git", ["cat-file", "--batch"], {
  input: [...paths.values()].join("\n") + "\n",
  maxBuffer: 8 * 1024 * 1024,
});
let cursor = 0;
for (const [path, id] of paths) {
  const next = batch.indexOf(10, cursor);
  const [hash, kind, size] = batch.toString("ascii", cursor, next).split(" ");
  assert.ok(hash === id && kind === "blob" && /^\d+$/.test(size), "Invalid staged object");
  cursor = next + 1;
  const bytes = batch.subarray(cursor, cursor + Number(size));
  cursor += Number(size) + 1;
  if (illustrations.has(path)) {
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      illustrations.get(path),
      "Review changed illustration before sharing: " + path
    );
    continue;
  }
  const text = bytes.toString("utf8");
  if (text.includes("\0") || text.includes("\uFFFD") || sensitive.some((rule) => rule.test(text))) {
    throw Error("Review possible binary or private data in " + path);
  }
  paths.set(path, text);
}
for (const file of [
  ...illustrations.keys(),
  "docs/illustrations.md",
  "LICENSE",
  "README.md",
  "README.zh-CN.md",
  "SECURITY.md",
  "THIRD_PARTY_NOTICES.md",
  "Start Ink Relay.cmd",
  "server/index.mjs",
  "src/App.tsx",
  "package.json",
  "package-lock.json",
]) {
  assert.ok(paths.has(file), "Missing source file: " + file);
}
const pkg = JSON.parse(paths.get("package.json"));
const lock = JSON.parse(paths.get("package-lock.json"));
assert.equal(pkg.version, lock.version);
assert.equal(pkg.version, lock.packages[""].version);
assert.equal(pkg.license, "MIT");
assert.equal(pkg.private, true);
for (const [name, p] of Object.entries(lock.packages)) {
  if (name)
    assert.ok(
      p.resolved?.startsWith("https://registry.npmjs.org/") && p.integrity,
      "Unverified dependency source: " + name
    );
}
console.log("Checked " + paths.size + " tracked files for Ink Relay " + pkg.version);
