// Serves the game's own files. No framework needed for a handful of static files.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

/** mounts: [[urlPrefix, directory], ...], first match wins. */
export function staticFiles(mounts) {
  return async (req, res) => {
    const deny = (code, text) => res.writeHead(code, { 'Content-Type': 'text/plain' }).end(text);
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405, 'Method not allowed');
    let url;
    try {
      url = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      return deny(400, 'Bad request');
    }
    if (url === '/') url = '/index.html';
    const [prefix, root] = mounts.find(([p]) => url.startsWith(p));
    const file = path.join(root, url.slice(prefix.length));
    if (!file.startsWith(root + path.sep) || url.includes('\0')) return deny(403, 'Forbidden');
    try {
      const info = await stat(file);
      if (!info.isFile()) return deny(404, 'Not found');
      const tag = `"${info.size}-${Math.floor(info.mtimeMs)}"`;
      const headers = { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', ETag: tag, 'Cache-Control': 'no-cache' };
      if (req.headers['if-none-match'] === tag) return res.writeHead(304, headers).end();
      res.writeHead(200, { ...headers, 'Content-Length': info.size });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
      deny(404, 'Not found');
    }
  };
}
