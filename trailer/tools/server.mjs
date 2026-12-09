// Local server for the trailer renderers (127.0.0.1 only).
// Serves the project folder (never dotfiles such as .env.local, never tools/),
// accepts raw frames on POST /frame (handed to onFrame) and build files on
// POST /save/<path> (written under trailer/build/).
import http from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const TRAILER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(TRAILER, '..');
export const BUILD = path.join(TRAILER, 'build');

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

async function body(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { chunks.push(c); n += c.length; }
  return Buffer.concat(chunks, n);
}

export function startServer({ port = 8124, onFrame = null } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (req.method === 'POST' && url.pathname === '/frame') {
        const buf = await body(req);
        if (onFrame) await onFrame(buf, +url.searchParams.get('f'));
        res.writeHead(200).end('ok'); return;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/save/')) {
        const rel = decodeURIComponent(url.pathname.slice(6));
        const file = path.join(BUILD, rel);
        if (path.relative(BUILD, file).startsWith('..')) { res.writeHead(403).end(); return; }
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, await body(req));
        res.writeHead(200).end('saved'); return;
      }
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.join(ROOT, rel);
      const parts = path.relative(ROOT, file).split(path.sep);
      if (parts[0] === '..' || parts.some((p) => p.startsWith('.')) || parts[0] === 'tools' || parts.includes('node_modules')) { res.writeHead(404).end(); return; }
      if (!(await stat(file)).isFile()) throw 0;
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(await readFile(file));
    } catch (e) { if (!res.headersSent) res.writeHead(404).end('not found'); }
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = +process.argv[2] || 8124;
  await startServer({ port });
  console.log(`trailer server: http://localhost:${port}/trailer/render.html?t=20`);
}
