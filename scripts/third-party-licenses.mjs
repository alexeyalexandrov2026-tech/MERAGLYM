// Collect the license texts of every npm package that ships inside the
// desktop app's server bundle (.next/standalone/node_modules) into one file,
// so the installer carries the notices those licenses require.
//
//   node scripts/third-party-licenses.mjs [bundleDir] [outFile]
//
// Defaults: .next/standalone and build/THIRD_PARTY_LICENSES.txt. Electron's
// own Chromium notices ship separately (LICENSES.chromium.html).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// fileURLToPath, not URL.pathname: on Windows the latter is "/D:/..." and
// path.resolve turns it into "D:\D:\...".
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundle = path.resolve(root, process.argv[2] ?? ".next/standalone");
const out = path.resolve(root, process.argv[3] ?? "build/THIRD_PARTY_LICENSES.txt");
const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt|markdown))?$/i;

/** Every package directory under a node_modules folder, scoped ones included. */
function packageDirs(nodeModules) {
  if (!existsSync(nodeModules)) return [];
  const dirs = [];
  for (const entry of readdirSync(nodeModules, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const full = path.join(nodeModules, entry.name);
    if (entry.name.startsWith("@")) {
      for (const sub of readdirSync(full, { withFileTypes: true })) {
        if (sub.isDirectory()) dirs.push(path.join(full, sub.name));
      }
    } else {
      dirs.push(full);
    }
  }
  return dirs;
}

function licenseTexts(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort()
    .map((f) => readFileSync(path.join(dir, f), "utf8").trim());
}

function sameVersion(dir, version) {
  try {
    return JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")).version === version;
  } catch {
    return false;
  }
}

const seen = new Map();
const queue = [path.join(bundle, "node_modules")];
while (queue.length) {
  for (const dir of packageDirs(queue.shift())) {
    const pkgFile = path.join(dir, "package.json");
    if (!existsSync(pkgFile)) continue;
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
    } catch {
      continue;
    }
    if (!pkg.name) continue;
    const key = `${pkg.name}@${pkg.version ?? "?"}`;
    queue.push(path.join(dir, "node_modules"));
    if (seen.has(key)) continue;
    // Next's standalone tracer copies only the files the server loads, which
    // leaves out license files. Read them from the same package in the
    // project's node_modules when the version matches.
    let texts = licenseTexts(dir);
    if (!texts.length) {
      const source = path.join(root, path.relative(bundle, dir));
      if (sameVersion(source, pkg.version)) texts = licenseTexts(source);
    }
    const declared = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "UNKNOWN";
    seen.set(key, { declared, texts });
  }
}

const sections = [...seen.keys()].sort().map((key) => {
  const { declared, texts } = seen.get(key);
  const body = texts.length ? texts.join("\n\n") : `(No license file in the package; declared license: ${declared})`;
  return `${"=".repeat(72)}\n${key} — ${declared}\n${"=".repeat(72)}\n\n${body}\n`;
});

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(
  out,
  `Third-party software shipped with the MERAGLYM desktop application\n` +
    `${seen.size} npm packages. The catalogue's own notice is in NOTICE.\n\n` +
    sections.join("\n"),
);
console.log(`Wrote ${path.relative(root, out)} (${seen.size} packages)`);
