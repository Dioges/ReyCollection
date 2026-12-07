import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Servidor estático para desenvolvimento local. A pesquisa IGDB usa a Edge Function
// do Supabase (supabase/functions/igdb), então nenhuma credencial é necessária aqui.
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
// Mesmos cabeçalhos de segurança do Vercel (CSP etc.), para o ambiente local se comportar como o publicado.
const vercelConfig = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8'));
const securityHeaders = vercelConfig.routes.find((route) => route.src === '/(.*)')?.headers || {};
const mimeTypes = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.png':'image/png', '.webmanifest':'application/manifest+json' };
const publicFiles = {
  '/index.html':path.join(ROOT, 'index.html'),
  '/styles.css':path.join(ROOT, 'styles.css'),
  '/favicon.svg':path.join(ROOT, 'favicon.svg'),
  '/supabase-config.js':path.join(ROOT, 'supabase-config.js'),
  '/sw.js':path.join(ROOT, 'sw.js'),
  '/manifest.webmanifest':path.join(ROOT, 'manifest.webmanifest')
};
// Módulos do app (js/<nome>.js), fontes (fonts/<nome>.woff2) e ícones (icons/<nome>.png): letras minúsculas e hífen, sem subpastas nem "..".
const resolveFile = (pathname) => publicFiles[pathname] || (/^\/(js\/[a-z-]+\.js|fonts\/[a-z-]+\.woff2|icons\/[a-z0-9-]+\.png)$/.test(pathname) ? path.join(ROOT, pathname) : undefined);

createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, { 'Allow':'GET, HEAD' }).end(); return; }
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname); }
  catch { response.writeHead(400, { 'Content-Type':'text/plain; charset=utf-8' }).end('Caminho inválido.'); return; }
  const filePath = resolveFile(pathname === '/' ? '/index.html' : pathname);
  if (!filePath) { response.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8' }).end('Arquivo não encontrado.'); return; }
  try {
    const content = await readFile(filePath);
    response.writeHead(200, { ...securityHeaders, 'Content-Type':mimeTypes[path.extname(filePath)] || 'application/octet-stream', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-cache' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8' }).end('Arquivo não encontrado.');
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Rey Collection disponível em http://127.0.0.1:${PORT}`);
});
