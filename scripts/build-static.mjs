/**
 * Builds a static, backend-free copy of the site into dist/ for GitHub Pages (or any static host).
 * - copies public/ and shared/, plus only the three.js files the app uses
 * - rewrites root-absolute URLs to relative ones so it works under /<repo>/
 * - flags the page as static so the client calls Open-Meteo directly
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const three = path.join(root, 'node_modules/three');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'public'), out, { recursive: true });
await cp(path.join(root, 'shared'), path.join(out, 'shared'), { recursive: true });
await cp(path.join(three, 'build/three.module.js'), path.join(out, 'vendor/three/build/three.module.js'));
await cp(path.join(three, 'examples/jsm/controls/OrbitControls.js'), path.join(out, 'vendor/three/examples/jsm/controls/OrbitControls.js'));
await cp(path.join(three, 'LICENSE'), path.join(out, 'vendor/three/LICENSE'));

let html = await readFile(path.join(out, 'index.html'), 'utf8');
html = html
  .replace(/(href|src)="\/(?!\/)/g, '$1="./')
  .replace(/":"\/vendor\//g, '":"./vendor/')
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="skycast-mode" content="static">');
await writeFile(path.join(out, 'index.html'), html);
await writeFile(path.join(out, '404.html'), html);
await writeFile(path.join(out, '.nojekyll'), '');

console.log(`Static site built in ${path.relative(root, out)}/`);
