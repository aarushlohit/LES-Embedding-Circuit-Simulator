// License inventory + CycloneDX 1.5 SBOM for the SHIPPED desktop artifact (T11). Created by AarushLohit.
// Rust: `cargo metadata` resolve graph from lohit-studio, NORMAL dependency edges only (build/dev deps do not ship), skipping
//       edges whose cfg target is Windows/macOS/iOS/Android/wasm only (Linux artifact). npm: runtime `dependencies` of
//       apps/desktop, transitively (devDependencies are build tools and are not in the bundle).
// usage: node tools/license-inventory.mjs [--out docs/legal/generated] [--check]
//   --check exits 1 when a shipped component's license is not covered by tools/license-policy.json (no silent assumptions).
// This tool reports declared metadata. Declared metadata can be wrong; it is not a legal opinion (see docs/legal/).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const OUT = resolve(ROOT, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'docs/legal/generated');
const policy = JSON.parse(readFileSync(join(ROOT, 'tools/license-policy.json'), 'utf8'));

// ---- Rust ----
// The list covers one platform: on Windows (or with --windows) cargo itself resolves the exact Windows dependency set; otherwise the Linux set.
const WIN = process.platform === 'win32' || args.includes('--windows');
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--offline', ...(WIN ? ['--filter-platform', 'x86_64-pc-windows-msvc'] : []), '--manifest-path', join(ROOT, 'apps/desktop/src-tauri/Cargo.toml')], { encoding: 'utf8', maxBuffer: 1 << 28 }));
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n])); const pkgs = new Map(meta.packages.map((p) => [p.id, p]));
const NOT_LINUX = /windows|macos|target_os = "ios"|android|wasm|apple|redox|wasi|solaris|haiku|fuchsia|hermit|vxworks|openbsd|freebsd|netbsd|dragonfly|illumos/;
const skipTarget = (t) => !WIN && NOT_LINUX.test(t) && !/linux|unix/.test(t);
const shippedRust = new Set(); const stack = [meta.resolve.root];
while (stack.length) {
  const id = stack.pop(); if (shippedRust.has(id)) continue; shippedRust.add(id);
  for (const d of nodes.get(id).deps) {
    const normal = d.dep_kinds.filter((k) => k.kind === null);
    if (!normal.length || normal.every((k) => k.target && skipTarget(k.target))) continue;
    stack.push(d.pkg);
  }
}
const rust = [...shippedRust].map((id) => pkgs.get(id)).filter((p) => p.source) // path packages are LES's own code
  .map((p) => ({ ecosystem: 'cargo', dir: dirname(p.manifest_path), name: p.name, version: p.version, license: p.license ?? (p.license_file ? `SEE ${p.license_file}` : null), repository: p.repository ?? null,
    purl: `pkg:cargo/${p.name}@${p.version}` }));

// ---- npm ----
const resolvePkg = (name, from) => { for (let d = from; ; d = dirname(d)) { const p = join(d, 'node_modules', name, 'package.json'); if (existsSync(p)) return p; if (d === dirname(d)) return null; } };
const npm = []; const seenNpm = new Set();
const walk = (name, from) => {
  const pj = resolvePkg(name, from); if (!pj) { npm.push({ ecosystem: 'npm', name, version: null, license: null, error: 'not installed' }); return; }
  const j = JSON.parse(readFileSync(pj, 'utf8')); const key = `${j.name}@${j.version}`; if (seenNpm.has(key)) return; seenNpm.add(key);
  const lic = typeof j.license === 'string' ? j.license : j.license?.type ?? (Array.isArray(j.licenses) ? j.licenses.map((l) => l.type).join(' OR ') : null);
  npm.push({ ecosystem: 'npm', dir: dirname(pj), name: j.name, version: j.version, license: lic, repository: typeof j.repository === 'string' ? j.repository : j.repository?.url ?? null, purl: `pkg:npm/${j.name.replace('@', '%40')}@${j.version}` });
  for (const dep of Object.keys(j.dependencies ?? {})) walk(dep, dirname(pj));
};
const app = JSON.parse(readFileSync(join(ROOT, 'apps/desktop/package.json'), 'utf8'));
for (const dep of Object.keys(app.dependencies ?? {})) walk(dep, join(ROOT, 'apps/desktop'));

// ---- non-package components compiled into the artifact ----
// The bundled reference firmware (firmware/reference/avr-blink/build/blink.hex, imported by the UI) contains avr-libc startup
// code (crt) and libgcc routines linked by avr-gcc. Their texts are not in this repo: notice text must be supplied manually.
const extra = policy.extraComponents ?? [];

// ---- policy evaluation ----
const all = [...rust, ...npm, ...extra].sort((a, b) => a.ecosystem.localeCompare(b.ecosystem) || a.name.localeCompare(b.name));
for (const c of all) {
  const ex = policy.reviewed[`${c.ecosystem}:${c.name}`];
  if (ex) { c.policy = `reviewed: ${ex.decision}`; continue; }
  if (!c.license) { c.policy = 'UNRESOLVED: no declared license'; continue; }
  // An expression is acceptable if EVERY conjunct has at least one permissive alternative.
  const conj = c.license.replace(/[()]/g, '').split(/\s+AND\s+/i);
  const ok = conj.every((part) => part.split(/\s+OR\s+|\//i).map((s) => s.trim()).some((id) => policy.permissive.includes(id)));
  c.policy = ok ? 'permissive (notice required)' : `UNRESOLVED: ${c.license} needs review`;
}
const unresolved = all.filter((c) => c.policy.startsWith('UNRESOLVED'));

// ---- notices: the component's own license files, verbatim ----
// When the package ships no license file, fall back to docs/legal/license-texts/<ecosystem>__<name>.txt: verbatim upstream
// text retrieved by hand, with a header line naming its source URL, commit/tag and retrieval date. <name> is the component
// name up to its first space (firmware components carry a description in parentheses), restricted to [A-Za-z0-9._-].
const TEXTS = join(ROOT, 'docs/legal/license-texts');
const textFile = (c) => join(TEXTS, `${c.ecosystem}__${c.name.split(' ')[0].replace(/[^A-Za-z0-9._-]/g, '_')}.txt`);
const notices = []; const noText = [];
for (const c of all) {
  const files = c.dir && existsSync(c.dir) ? readdirSync(c.dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).sort() : [];
  const head = `${'='.repeat(78)}\n${c.name} ${c.version} (${c.ecosystem}) — ${c.license ?? 'no declared license'}\n${'='.repeat(78)}\n`;
  if (files.length) {
    notices.push(head + files.map((f) => `--- ${f} ---\n${readFileSync(join(c.dir, f), 'utf8').trim()}\n`).join('\n'));
  } else if (existsSync(textFile(c))) {
    c.licenseTextSource = `license text source: ${relative(ROOT, textFile(c))}`;
    notices.push(head + `--- ${relative(ROOT, textFile(c))} (package contains no license file) ---\n${readFileSync(textFile(c), 'utf8').trim()}\n`);
  } else noText.push(c);
}
mkdirSync(OUT, { recursive: true });
const sbom = { bomFormat: 'CycloneDX', specVersion: '1.5', serialNumber: `urn:uuid:${randomUUID()}`, version: 1,
  metadata: { timestamp: new Date().toISOString(), tools: { components: [{ type: 'application', name: 'les license-inventory', version: '1' }] },
    component: { type: 'application', name: 'Lohit Embedded Studio (desktop, Linux)', version: app.version ?? '0.1.0-alpha', author: 'AarushLohit',
      licenses: [{ license: { id: 'MIT' } }] } },
  components: all.map((c) => ({ type: 'library', name: c.name, version: c.version ?? 'unknown', purl: c.purl, ...(c.license ? { licenses: [{ expression: c.license }] } : {}),
    properties: [{ name: 'les:policy', value: c.policy }, ...(c.licenseTextSource ? [{ name: 'les:licenseTextSource', value: c.licenseTextSource }] : [])] })) };
writeFileSync(join(OUT, 'desktop-linux.cdx.json'), JSON.stringify(sbom, null, 2) + '\n');
writeFileSync(join(OUT, 'inventory.json'), JSON.stringify({ note: 'Generated by tools/license-inventory.mjs. Declared metadata only; not a legal opinion.', counts: { cargo: rust.length, npm: npm.length, unresolved: unresolved.length }, components: all.map(({ dir, ...c }) => c) }, null, 2) + '\n');
writeFileSync(join(OUT, 'THIRD_PARTY_NOTICES.txt'), `Lohit Embedded Studio — third-party notices (generated by tools/license-inventory.mjs)\nCreated by AarushLohit. LES itself is under the MIT License; the components below are under their own licenses.\n\n` +
  notices.join('\n') + `\n${'='.repeat(78)}\nComponents whose license text was NOT found in their package (must be supplied before release):\n` + noText.map((c) => `- ${c.ecosystem}:${c.name}@${c.version} (${c.license ?? 'none'})`).join('\n') + '\n');
for (const c of all) delete c.dir;
const byLicense = {}; for (const c of all) (byLicense[c.license ?? 'NONE'] ??= []).push(`${c.name} ${c.version}`);
console.log(`shipped components: ${rust.length} cargo + ${npm.length} npm + ${extra.length} other; unresolved: ${unresolved.length}; license text missing: ${noText.length}`);
for (const c of noText) console.log(`NO LICENSE TEXT ${c.ecosystem}:${c.name}@${c.version}`);
for (const [l, xs] of Object.entries(byLicense).sort((a, b) => b[1].length - a[1].length)) console.log(`${String(xs.length).padStart(4)}  ${l}`);
for (const u of unresolved) console.log(`UNRESOLVED ${u.ecosystem}:${u.name}@${u.version} — ${u.policy}`);
if (args.includes('--check') && (unresolved.length || noText.some((c) => !policy.reviewed[`${c.ecosystem}:${c.name}`]?.noticeText))) process.exitCode = 1;
