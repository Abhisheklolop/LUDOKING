import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const distAppHtml = path.join(distDir, 'app.html');
const distIndexHtml = path.join(distDir, 'index.html');
const rootIndexHtml = path.join(root, 'index.html');
const distAssets = path.join(distDir, 'assets');
const rootAssets = path.join(root, 'assets');

if (fs.existsSync(distAppHtml)) {
  fs.copyFileSync(distAppHtml, distIndexHtml);
  fs.copyFileSync(distAppHtml, rootIndexHtml);
  fs.rmSync(distAppHtml, { force: true });
}

if (fs.existsSync(rootAssets)) {
  fs.rmSync(rootAssets, { recursive: true, force: true });
}
if (fs.existsSync(distAssets)) {
  fs.cpSync(distAssets, rootAssets, { recursive: true });
}

console.log('Synced static GitHub Pages bundle to root index.html and assets/');
