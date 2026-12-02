import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, '_site');

const appPassword = (process.env.APP_PASSWORD || '').replace(/[\r\n]+$/g, '');
const ghToken = (process.env.NOVELA_GH_TOKEN || '').trim();

if (!appPassword) {
  console.error('Missing required environment variable: APP_PASSWORD');
  process.exit(1);
}
if (!ghToken) {
  console.error('Missing required environment variable: NOVELA_GH_TOKEN');
  process.exit(1);
}

// Clean & prepare _site directory
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const copyTargets = ['index.html', 'src', 'data'];
for (const entry of copyTargets) {
  const srcPath = path.join(rootDir, entry);
  const dstPath = path.join(outDir, entry);
  if (fs.existsSync(srcPath)) {
    fs.cpSync(srcPath, dstPath, { recursive: true });
  }
}

// Encrypt token with APP_PASSWORD using PBKDF2-SHA256 + AES-256-GCM
const iterations = 310000;
const salt = crypto.randomBytes(16);
const iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(Buffer.from(appPassword, 'utf8'), salt, iterations, 32, 'sha256');

const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const plaintext = Buffer.from(JSON.stringify({ v: 1, token: ghToken }), 'utf8');
const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
const authTag = cipher.getAuthTag();
// Concatenate ciphertext + authTag to match WebCrypto AES-GCM layout
const combined = Buffer.concat([encrypted, authTag]);

const vaultPayload = {
  v: 1,
  kdf: 'PBKDF2-SHA256',
  iterations,
  salt: salt.toString('base64'),
  iv: iv.toString('base64'),
  ciphertext: combined.toString('base64')
};

const outDataDir = path.join(outDir, 'data');
fs.mkdirSync(outDataDir, { recursive: true });
fs.writeFileSync(path.join(outDataDir, 'vault.json'), JSON.stringify(vaultPayload, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

console.log('Vault built successfully at _site/data/vault.json');
