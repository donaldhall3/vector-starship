// Build standalone Windows x64 Electron desktop application
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';
import './make-icon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

const appPaths = await packager({
  dir: rootDir,
  out: path.join(rootDir, 'release'),
  name: 'Vector Starship',
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  asar: true,
  icon: path.join(rootDir, 'assets', 'icon.ico'),
  ignore: [
    /^\/release($|\/)/,
    /^\/scripts($|\/)/,
    /^\/server\.mjs$/,
    /^\/Play Vector Starship\.bat$/,
    /^\/README\.md$/,
  ],
});

console.log('Standalone Windows app built at:', appPaths[0]);
