// Builds a signed offline bundle from archives that match tools/deps.lock.json. Created by AarushLohit.
// usage: node tools/make-offline-bundle.mjs <dir-with-archives> <out-dir> [--keygen]   (private key: $LES_SIGNING_KEY or ~/.local/share/les-dev/signing/bundle.key.pem)
// The key is a DEVELOPMENT key kept outside the repository; a release identity is an owner decision.
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { createHash, generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const keyPath = process.env.LES_SIGNING_KEY ?? join(homedir(), '.local/share/les-dev/signing/bundle.key.pem');
const pubPath = join(ROOT, 'packaging/offline-bundle.pub');
const rawPub = (k) => Buffer.from(createPublicKey(k).export({ format: 'jwk' }).x, 'base64url').toString('hex');
if (process.argv.includes('--keygen')) {
  if (existsSync(keyPath)) { console.error('key exists; refusing to overwrite', keyPath); process.exit(1); }
  const { privateKey } = generateKeyPairSync('ed25519'); mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 }); writeFileSync(pubPath, rawPub(privateKey) + '\n'); console.log('wrote', pubPath); process.exit(0);
}
const [src, out] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!src || !out) { console.error('usage: make-offline-bundle.mjs <archives> <out>'); process.exit(2); }
const lock = JSON.parse(readFileSync(join(ROOT, 'tools/deps.lock.json'), 'utf8'));
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
mkdirSync(out, { recursive: true }); const files = [];
for (const c of lock.components) for (const a of Object.values(c.artifacts ?? {})) {
  const p = join(src, a.file); if (!existsSync(p)) { console.warn('not in source, left out:', a.file); continue; }
  if (sha(p) !== a.sha256) { console.error('hash mismatch, refusing:', a.file); process.exit(1); }
  copyFileSync(p, join(out, a.file)); files.push({ file: a.file, sha256: a.sha256 });
}
const priv = createPrivateKey(readFileSync(keyPath)); if (rawPub(priv) !== readFileSync(pubPath, 'utf8').trim()) { console.error('private key does not match packaging/offline-bundle.pub'); process.exit(1); }
const manifest = Buffer.from(JSON.stringify({ schema: 1, lockSha256: sha(join(ROOT, 'tools/deps.lock.json')), files }, null, 1));
writeFileSync(join(out, 'bundle.json'), manifest); writeFileSync(join(out, 'bundle.json.sig'), sign(null, manifest, priv));
console.log(`bundle: ${files.length} file(s) signed`);
