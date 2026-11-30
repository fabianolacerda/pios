/* Service worker do Pios: guarda o app e todos os sons no aparelho para funcionar sem internet. */
const VERSAO = 'pios-v3';

importScripts('aves.js');

const ARQUIVOS = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'aves.js',
  'pios.js',
  'manifest.webmanifest',
  'icones/icone.svg',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/apple-touch-icon.png',
  'icones/favicon-64.png',
  ...(self.AVES || []).flatMap((a) => a.sons.map((s) => s.src)),
  ...(self.AVES || []).filter((a) => a.foto).map((a) => a.foto.src),
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSAO)
      .then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith('pios-') && n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// O Safari pede áudio em pedaços (Range); a resposta do cache precisa vir como 206.
async function parcial(req, resp) {
  const range = req.headers.get('range');
  const m = /bytes=(\d*)-(\d*)/.exec(range || '');
  if (!m) return resp;
  const buf = await resp.arrayBuffer();
  const total = buf.byteLength;
  let ini = m[1] === '' ? NaN : Number(m[1]);
  let fim = m[2] === '' ? NaN : Number(m[2]);
  if (isNaN(ini)) { ini = Math.max(0, total - (isNaN(fim) ? total : fim)); fim = total - 1; }
  if (isNaN(fim) || fim >= total) fim = total - 1;
  if (ini >= total || ini > fim) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  }
  return new Response(buf.slice(ini, fim + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      // O Pages manda "audio/mp3" (fora do padrão); o Safari prefere "audio/mpeg".
      'Content-Type': /\.mp3$/i.test(new URL(req.url).pathname) ? 'audio/mpeg' : (resp.headers.get('Content-Type') || 'application/octet-stream'),
      'Content-Range': `bytes ${ini}-${fim}/${total}`,
      'Content-Length': String(fim - ini + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(VERSAO);
    // ignoreVary: o GitHub Pages responde com "Vary: Accept-Encoding", e o pedido de áudio
    // do navegador usa outro Accept-Encoding que o da pré-carga; sem isso o áudio não sai do cache.
    const opcoes = { ignoreSearch: true, ignoreVary: true };
    let resp = await cache.match(req, opcoes);
    if (!resp && req.mode === 'navigate') resp = await cache.match('index.html', opcoes);
    if (resp) return req.headers.has('range') ? parcial(req, resp) : resp;
    try {
      return await fetch(req);
    } catch {
      return new Response('Sem internet e este arquivo não está salvo no aparelho.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
