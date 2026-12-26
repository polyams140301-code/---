const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

const root = __dirname;
const host = process.env.PREVIEW_HOST || '127.0.0.1';
const port = Number(process.env.PREVIEW_PORT || 8898);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2]) || size === 0) return null;

  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

async function serve(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  let file;
  let stats;
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) throw new Error('Outside preview directory');
    stats = await fs.promises.stat(file);
    if (!stats.isFile()) throw new Error('Not a file');
  } catch {
    response.writeHead(404).end();
    return;
  }

  const headers = {
    'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
    'Content-Length': stats.size
  };
  let statusCode = 200;
  let options;

  if (request.headers.range) {
    options = parseRange(request.headers.range, stats.size);
    if (!options) {
      response.writeHead(416, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes */${stats.size}` }).end();
      return;
    }
    statusCode = 206;
    headers['Content-Range'] = `bytes ${options.start}-${options.end}/${stats.size}`;
    headers['Content-Length'] = options.end - options.start + 1;
  }

  response.writeHead(statusCode, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  const stream = fs.createReadStream(file, options);
  stream.on('error', () => response.destroy());
  response.on('close', () => stream.destroy());
  stream.pipe(response);
}

http.createServer(serve).listen(port, host, () => {
  console.log(`Birthday preview: http://${host}:${port}/`);
});
