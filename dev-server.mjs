#!/usr/bin/env node
// Runs the game on your own computer, with no Netlify account needed:
//
//     node dev-server.mjs          then open http://localhost:8797
//     node dev-server.mjs 9000     to use another port
//
// It serves the game's pages (index.html, css/, js/, media/) and hands everything under /api/ to the very
// same server that runs on Netlify (netlify/server/index.mjs). The school's records are kept in
// .data/records.json here, instead of Netlify Blobs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

process.env.EMBERWYCK_STORE = process.env.EMBERWYCK_STORE || 'file';
const { default: api } = await import('./netlify/server/index.mjs');

const ROOT = import.meta.dirname;
const PORT = Number(process.argv[2]) || 8797;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webp': 'image/webp', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg' };
const isApi = url => url === '/api' || url.startsWith('/api/');

async function page(req, res) {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { path = null; }
  if (path === '/') path = '/index.html';
  // only the game's own pages: nothing else in this folder is served
  const file = path && normalize(join(ROOT, path));
  const open = file && (file === join(ROOT, 'index.html') || file.startsWith(join(ROOT, 'css') + sep) || file.startsWith(join(ROOT, 'js') + sep) || file.startsWith(join(ROOT, 'media') + sep));
  if (!open || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  try {
    const body = await readFile(file);
    const type = TYPES[extname(file)] || 'application/octet-stream';
    // films are asked for in pieces (Safari will not play a video from a server that cannot do this)
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      const size = body.length;
      let a = range[1] ? Number(range[1]) : size - Number(range[2]), b = range[1] && range[2] ? Number(range[2]) : size - 1;
      b = Math.min(b, size - 1);
      if (a > b || a >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body.subarray(a, b + 1));
      return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); }
}

const server = createServer((req, res) => (isApi(req.url) ? api.emit('request', req, res) : page(req, res)));
server.on('upgrade', (req, socket, head) => (isApi(req.url) ? api.emit('upgrade', req, socket, head) : socket.destroy()));
server.listen(PORT, '127.0.0.1', () => console.log(`Emberwyck Academy is at http://localhost:${PORT}`));
