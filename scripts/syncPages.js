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

for (const publicFile of ['logo.jpg', 'icon-192.png', 'icon-512.png', 'sw.js', 'manifest.webmanifest', '404.html']) {
  const src = path.join(distDir, publicFile);
  const dest = path.join(root, publicFile);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  }
}

const distAdminDir = path.join(distDir, 'admin');
const rootAdminDir = path.join(root, 'admin');
if (fs.existsSync(distAdminDir)) {
  if (fs.existsSync(rootAdminDir)) {
    fs.rmSync(rootAdminDir, { recursive: true, force: true });
  }
  fs.cpSync(distAdminDir, rootAdminDir, { recursive: true });
}

console.log('Synced static GitHub Pages bundle, icons, sw.js, manifest, 404.html, and admin/ redirect to root!');
