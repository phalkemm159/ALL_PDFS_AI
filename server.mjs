// Minimal same-origin static server. It exists primarily to serve the QPDF worker and WASM asset.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const port = Number(process.env.PORT || 4173);
const root = resolve(process.cwd());
// Explicit content types are necessary for browser module imports and WebAssembly.
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};
/**
 * Resolves a requested path only when it stays inside the project root. Requests
 * to Git metadata are denied even though the static server runs at the repo root.
 */
function safeFilePath(pathname) {
  const decoded = decodeURIComponent(pathname);
  const requested = decoded === '/' ? 'index.html' : decoded.replace(/^[/\\]+/, '');
  const filePath = resolve(root, normalize(requested));
  if (!filePath.startsWith(`${root}${sep}`) && filePath !== root) return null;
  if (filePath.includes(`${sep}.git${sep}`) || filePath.endsWith(`${sep}.git`)) return null;
  return filePath;
}

createServer((request, response) => {
  const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  const filePath = safeFilePath(requestUrl.pathname);
  if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  response.writeHead(200, {
    'Content-Type': mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  createReadStream(filePath).pipe(response);
}).listen(port, () => {
  console.log(`ALL PDFs AI is ready at http://localhost:${port}`);
});
