import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

const contentTypes = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
  ".mjs":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".json":"application/json", ".wasm":"application/wasm", ".xml":"application/xml",
  ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".txt":"text/plain",
  ".woff2":"font/woff2", ".webmanifest":"application/manifest+json", ".dat":"application/octet-stream"
};

export async function servePreview(root, basePath, port = 0) {
  root = resolve(root);
  const server = createServer(async (req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (!path.startsWith(basePath)) { res.writeHead(404).end(); return; }
    const relative = path.slice(basePath.length);
    let file = resolve(root, relative || 'index.html');
    if (!file.startsWith(root + sep)) { res.writeHead(404).end(); return; }
    let status = 200;
    try {
      const info = await stat(file);
      if (info.isDirectory()) {
        if (!path.endsWith('/')) {
          const query = new URL(req.url, 'http://localhost').search;
          res.writeHead(308, { Location: path + '/' + query }).end(); return;
        }
        file = resolve(file, 'index.html');
        await stat(file);
      }
    } catch {
      if (extname(file) && extname(file) !== '.html') { res.writeHead(404).end(); return; }
      file = resolve(root, '404.html');
      status = 404;
      try { await stat(file); } catch { res.writeHead(404).end(); return; }
    }
    res.writeHead(status, {
      'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store'
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(done => { server.close(done); server.closeAllConnections(); })
  };
}
