'use strict';

/* ---------- utilidades ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const el = (tag, attrs = {}, ...filhos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null) n.append(f);
  return n;
};
const svgPlay = () => {
  const s = document.createElement('span');
  s.innerHTML = '<svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>' +
                '<svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
  return [...s.childNodes];
};
const semAcento = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const mmss = (seg) => {
  if (!isFinite(seg) || seg < 0) seg = 0;
  const m = Math.floor(seg / 60), s = Math.floor(seg % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

const prefs = {
  get(k, padrao) {
    try { const v = localStorage.getItem('pios.' + k); return v === null ? padrao : JSON.parse(v); }
    catch { return padrao; }
  },
  set(k, v) { try { localStorage.setItem('pios.' + k, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
};

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visivel');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('visivel'), ms);
}

/* ---------- IndexedDB: pios e aves do usuário ---------- */
const DB = {
  abrir() {
    if (this._p) return this._p;
    this._p = new Promise((ok, erro) => {
      if (!('indexedDB' in window)) return erro(new Error('sem IndexedDB'));
      const r = indexedDB.open('pios', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('audios')) db.createObjectStore('audios', { keyPath: 'id', autoIncrement: true });
        if (!db.objectStoreNames.contains('aves')) db.createObjectStore('aves', { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(r.error);
    });
    return this._p;
  },
  async tx(store, modo, fn) {
    const db = await this.abrir();
    return new Promise((ok, erro) => {
      const t = db.transaction(store, modo);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => ok(req && req.result);
      t.onerror = () => erro(t.error);
      t.onabort = () => erro(t.error || new Error('transação abortada'));
    });
  },
  todos(store) { return this.tx(store, 'readonly', (s) => s.getAll()); },
  por(store, obj) { return this.tx(store, 'readwrite', (s) => s.put(obj)); },
  apagar(store, id) { return this.tx(store, 'readwrite', (s) => s.delete(id)); },
};

/* ---------- estado ---------- */
const AVES_BASE = (self.AVES || []).map((a) => ({ ...a, base: true }));
let avesMinhas = [];      // {id, nome, criado}
let meusPios = [];        // {id, ave, nome, url}

const estado = {
  repetir: prefs.get('repetir', true),
  pausa: prefs.get('pausa', 5),
  parar: prefs.get('parar', 0),
  telaAcesa: prefs.get('telaAcesa', true),
  escolha: prefs.get('escolha', {}),   // aveId -> chave da gravação
  ajustes: prefs.get('ajustes', {}),   // aveId -> {tom, ritmo, notas} do pio sintético
  atual: null,                         // {ave, chave}
  sessao: 'parado',                    // parado | tocando | intervalo | pausado
  proximoEm: 0,
  fimEm: 0,
};

const audio = $('#audio');
let timerIntervalo = 0;

const fotoDe = (ave) => (ave && ave.foto ? ave.foto.src : 'icones/icone.svg');

function todasAves() { return [...AVES_BASE, ...avesMinhas.map((a) => ({ ...a, base: false, sons: [] }))]; }
function acharAve(id) { return todasAves().find((a) => a.id === id); }

/* ---------- pios sintéticos ---------- */
const PIOS = self.PIOS || { PRESETS: {}, suportado: false };
const temPio = (aveId) => PIOS.suportado && !!PIOS.PRESETS[aveId];
const sint = {};   // aveId -> {url, dur}

async function prepararPio(aveId) {
  if (!temPio(aveId)) return null;
  try {
    const r = await PIOS.renderizar(aveId, estado.ajustes[aveId] || {});
    if (!r) return null;
    const antigo = sint[aveId];
    sint[aveId] = { url: URL.createObjectURL(r.blob), dur: r.dur };
    // libera o anterior depois que o player já trocou de fonte
    if (antigo) setTimeout(() => { if (audio.src !== antigo.url) URL.revokeObjectURL(antigo.url); }, 5000);
    return sint[aveId];
  } catch (e) {
    return null;
  }
}

async function prepararTodosPios() {
  for (const a of AVES_BASE) if (temPio(a.id) && !sint[a.id]) await prepararPio(a.id);
  render();
}

function gravacoes(ave) {
  const lista = [];
  if (temPio(ave.id)) {
    lista.push({ chave: 's', src: sint[ave.id]?.url || null, rotulo: 'pio', dur: sint[ave.id]?.dur || null, meu: false, sintetico: true });
  }
  (ave.sons || []).forEach((s, i) => lista.push({ chave: 'b' + i, src: s.src, rotulo: `${i + 1}`, dur: s.dur, meu: false }));
  for (const p of meusPios.filter((p) => p.ave === ave.id)) {
    lista.push({ chave: 'u' + p.id, src: p.url, rotulo: p.nome, dur: null, meu: true, id: p.id });
  }
  return lista;
}

function escolhaDe(ave) {
  const gs = gravacoes(ave);
  return gs.find((g) => g.chave === estado.escolha[ave.id]) || gs[0] || null;
}

/* ---------- render ---------- */
function render() {
  const termo = semAcento($('#busca').value.trim());
  const lista = $('#lista');
  lista.textContent = '';
  let mostradas = 0;
  let cabecalhoMinhas = false;

  for (const ave of todasAves()) {
    const texto = semAcento(`${ave.nome} ${ave.apelidos || ''} ${ave.cientifico || ''}`);
    if (termo && !texto.includes(termo)) continue;
    if (!ave.base && !cabecalhoMinhas) { lista.append(el('h2', { class: 'secao' }, 'Minhas aves')); cabecalhoMinhas = true; }
    lista.append(cartao(ave));
    mostradas++;
  }
  $('#vazio').hidden = mostradas > 0;
  atualizarTocando();
}

function cartao(ave) {
  const gs = gravacoes(ave);
  const sel = escolhaDe(ave);

  const variantes = el('div', { class: 'variantes', role: 'group', 'aria-label': `Gravações de ${ave.nome}` });
  for (const g of gs) {
    const chip = el('button', {
      class: 'var' + (g.meu ? ' meu' : '') + (g.sintetico ? ' sint' : ''),
      'aria-pressed': String(sel && sel.chave === g.chave),
      'aria-label': g.sintetico ? 'Pio sintético (chamado)'
        : g.meu ? `Meu pio ${g.rotulo}` : `Gravação ${g.rotulo}${g.dur ? `, ${Math.round(g.dur)} segundos` : ''}`,
      onclick: () => escolherETocar(ave.id, g.chave),
    }, rotuloChip(g));
    if (g.meu) {
      chip.append(el('span', {
        class: 'x', role: 'button', 'aria-label': 'Remover este pio', tabindex: '0',
        onclick: (ev) => { ev.stopPropagation(); removerPio(g.id); },
      }, '✕'));
    }
    variantes.append(chip);
  }
  variantes.append(el('button', { class: 'add', onclick: () => pedirArquivo(ave.id), 'aria-label': `Adicionar meu pio de ${ave.nome}` }, '+ meu pio'));

  const play = el('button', {
    class: 'foto-play', 'aria-label': `Tocar ${ave.nome}`, disabled: !sel,
    onclick: () => alternarAve(ave.id),
  },
    el('img', { src: fotoDe(ave), alt: '', width: '96', height: '96', decoding: 'async' }),
    el('span', { class: 'play-ico' }, ...svgPlay()),
  );

  const info = el('div', { class: 'info' },
    el('h2', {}, ave.nome, ave.apelidos ? el('span', { class: 'apelido' }, ` · ${ave.apelidos}`) : null),
    ave.cientifico ? el('p', { class: 'cient' }, ave.cientifico) : null,
    ave.nota && !(sel && sel.sintetico) ? el('p', { class: 'nota' }, ave.nota) : null,
    variantes,
    sel && sel.sintetico ? painelAjustes(ave) : null,
    !ave.base ? el('button', { class: 'remover-ave', onclick: () => removerAve(ave.id) }, 'Remover esta ave') : null,
  );

  return el('article', { class: 'ave', 'data-id': ave.id }, play, info);
}

function rotuloChip(g) {
  if (g.sintetico) return `♪ pio${g.dur ? ` · ${Math.round(g.dur)}s` : ''}`;
  if (g.meu) return `★ ${g.rotulo}`;
  return `${g.rotulo} · ${Math.round(g.dur)}s`;
}

const AJ_PADRAO = { tom: 0, ritmo: 1 };
const fmtTom = (v) => (v > 0 ? `+${v}` : `${v}`);
const fmtRitmo = (v) => `${Number(v).toFixed(1).replace('.', ',')}×`;
const timersAjuste = {};

function painelAjustes(ave) {
  const p = PIOS.PRESETS[ave.id];
  const aj = { ...AJ_PADRAO, notas: p.notas.padrao, ...(estado.ajustes[ave.id] || {}) };
  const linha = (rotulo, chave, attrs, fmt) => {
    const out = el('output', {}, fmt(aj[chave]));
    const inp = el('input', {
      type: 'range', ...attrs, value: String(aj[chave]), 'aria-label': rotulo,
      oninput: (e) => {
        const v = Number(e.target.value);
        out.textContent = fmt(v);
        estado.ajustes[ave.id] = { ...(estado.ajustes[ave.id] || {}), [chave]: v };
        prefs.set('ajustes', estado.ajustes);
        agendarRefazerPio(ave.id);
      },
    });
    return el('label', { class: 'aj-linha' }, el('span', {}, rotulo), inp, out);
  };
  return el('div', { class: 'ajustes' },
    el('p', { class: 'chamado' }, el('strong', {}, 'Chamado: '), p.chamado),
    linha('Tom', 'tom', { min: '-6', max: '6', step: '1' }, fmtTom),
    linha('Ritmo', 'ritmo', { min: '0.6', max: '1.6', step: '0.1' }, fmtRitmo),
    linha('Notas', 'notas', { min: '1', max: String(p.notas.max), step: '1' }, String),
    el('button', {
      class: 'aj-padrao',
      onclick: async () => {
        delete estado.ajustes[ave.id];
        prefs.set('ajustes', estado.ajustes);
        await refazerPio(ave.id);
        render();
      },
    }, 'Voltar ao padrão'),
  );
}

function agendarRefazerPio(aveId) {
  clearTimeout(timersAjuste[aveId]);
  timersAjuste[aveId] = setTimeout(() => refazerPio(aveId), 150);
}

async function refazerPio(aveId) {
  const r = await prepararPio(aveId);
  if (!r) return;
  const chip = document.querySelector(`.ave[data-id="${CSS.escape(aveId)}"] .var.sint`);
  if (chip) chip.textContent = rotuloChip({ sintetico: true, dur: r.dur });
  // se este pio está tocando, recomeça já com o ajuste novo
  if (estado.atual && estado.atual.ave === aveId && estado.atual.chave === 's' &&
      (estado.sessao === 'tocando' || estado.sessao === 'intervalo')) {
    tocar(aveId, 's', { manterTimer: true });
  }
}

function atualizarTocando() {
  const ativo = estado.sessao === 'tocando' || estado.sessao === 'intervalo';
  for (const card of document.querySelectorAll('.ave')) {
    const eAtual = estado.atual && card.dataset.id === estado.atual.ave;
    card.classList.toggle('ativa', !!eAtual);
    card.classList.toggle('tocando', !!eAtual && ativo);
    const nome = acharAve(card.dataset.id)?.nome || '';
    $('.foto-play', card).setAttribute('aria-label', (eAtual && ativo ? 'Pausar ' : 'Tocar ') + nome);
  }
  const pp = $('#p-play');
  pp.classList.toggle('tocando', ativo);
  pp.disabled = !estado.atual;
  pp.setAttribute('aria-label', ativo ? 'Pausar' : 'Tocar');
  atualizarPlayer();
}

function atualizarPlayer() {
  const ave = estado.atual && acharAve(estado.atual.ave);
  const g = ave && gravacoes(ave).find((x) => x.chave === estado.atual.chave);
  $('#p-nome').textContent = ave ? ave.nome : 'Escolha uma ave';
  const pf = $('#p-foto');
  if (pf.getAttribute('src') !== fotoDe(ave)) pf.setAttribute('src', fotoDe(ave));
  $('#p-var').textContent = g ? (g.sintetico ? 'pio sintético' : g.meu ? `★ ${g.rotulo}` : `gravação ${g.rotulo}`) : '';

  const dur = audio.duration;
  const pos = audio.currentTime || 0;
  $('#p-barra').style.width = isFinite(dur) && dur > 0 ? `${Math.min(100, (pos / dur) * 100)}%` : '0%';
  $('#p-tempo').textContent = ave ? `${mmss(pos)} / ${mmss(isFinite(dur) ? dur : g?.dur || 0)}` : '0:00';

  const extra = [];
  if (estado.sessao === 'intervalo') extra.push(`próximo em ${Math.max(0, Math.ceil((estado.proximoEm - Date.now()) / 1000))} s`);
  else if (estado.sessao === 'pausado') extra.push('pausado');
  if (estado.fimEm && estado.sessao !== 'parado') extra.push(`para em ${mmss((estado.fimEm - Date.now()) / 1000)}`);
  $('#p-extra').textContent = extra.join(' · ');
}

/* ---------- reprodução ---------- */
function escolherETocar(aveId, chave) {
  estado.escolha[aveId] = chave;
  prefs.set('escolha', estado.escolha);
  render();
  const mesma = estado.atual && estado.atual.ave === aveId && estado.atual.chave === chave;
  if (mesma && (estado.sessao === 'tocando' || estado.sessao === 'intervalo')) { pausar(); return; }
  tocar(aveId, chave);
}

function alternarAve(aveId) {
  const eAtual = estado.atual && estado.atual.ave === aveId;
  if (eAtual && (estado.sessao === 'tocando' || estado.sessao === 'intervalo')) return pausar();
  if (eAtual && estado.sessao === 'pausado') return retomar();
  const ave = acharAve(aveId);
  const g = ave && escolhaDe(ave);
  if (g) tocar(aveId, g.chave);
}

// Chamado direto do toque do usuário (sem await antes do play) para o iOS liberar o áudio.
function tocar(aveId, chave, opcoes = {}) {
  const ave = acharAve(aveId);
  const g = ave && gravacoes(ave).find((x) => x.chave === chave);
  if (!g) return;
  if (!g.src) {
    // pio sintético ainda sendo gerado (só acontece nos primeiros instantes)
    toast('Preparando o pio…', 1200);
    prepararPio(aveId).then((r) => { if (r) tocar(aveId, chave, opcoes); });
    return;
  }
  clearTimeout(timerIntervalo);
  const url = new URL(g.src, location.href).href;
  if (audio.src !== url) audio.src = g.src;
  audio.loop = estado.repetir && Number(estado.pausa) === 0;
  try { audio.currentTime = 0; } catch { /* ainda sem metadados */ }
  estado.atual = { ave: aveId, chave };
  estado.sessao = 'tocando';
  if (!opcoes.manterTimer || !estado.fimEm) {
    estado.fimEm = Number(estado.parar) > 0 ? Date.now() + Number(estado.parar) * 60000 : 0;
  }
  const p = audio.play();
  if (p && p.catch) p.catch((err) => {
    if (err && err.name === 'AbortError') return;
    estado.sessao = 'parado';
    atualizarTocando();
    toast('Não consegui tocar este áudio.');
  });
  metadadosMidia(ave, g);
  segurarTela();
  atualizarTocando();
}

function pausar() {
  clearTimeout(timerIntervalo);
  audio.pause();
  estado.sessao = 'pausado';
  atualizarTocando();
}

function retomar() {
  if (!estado.atual) return;
  if (audio.ended || audio.currentTime >= (audio.duration || Infinity) - 0.05) {
    try { audio.currentTime = 0; } catch { /* ok */ }
  }
  estado.sessao = 'tocando';
  audio.play().catch(() => {});
  segurarTela();
  atualizarTocando();
}

function parar(msg) {
  clearTimeout(timerIntervalo);
  audio.pause();
  try { audio.currentTime = 0; } catch { /* ok */ }
  estado.sessao = 'parado';
  estado.fimEm = 0;
  soltarTela();
  atualizarTocando();
  if (msg) toast(msg);
}

audio.addEventListener('ended', () => {
  if (!estado.repetir) { parar(); return; }
  const pausa = Number(estado.pausa);
  if (pausa === 0) { audio.currentTime = 0; audio.play().catch(() => {}); return; }
  estado.sessao = 'intervalo';
  estado.proximoEm = Date.now() + pausa * 1000;
  timerIntervalo = setTimeout(() => {
    if (estado.sessao !== 'intervalo') return;
    estado.sessao = 'tocando';
    audio.currentTime = 0;
    audio.play().catch(() => {});
    atualizarTocando();
  }, pausa * 1000);
  atualizarTocando();
});
// Pausa vinda de fora (tela de bloqueio, fone, outra mídia).
audio.addEventListener('pause', () => {
  if (audio.ended) return;
  if (estado.sessao === 'tocando') { estado.sessao = 'pausado'; atualizarTocando(); }
});
audio.addEventListener('play', () => {
  if (estado.sessao === 'pausado' || estado.sessao === 'parado') { estado.sessao = 'tocando'; atualizarTocando(); }
});
audio.addEventListener('timeupdate', atualizarPlayer);
audio.addEventListener('loadedmetadata', atualizarPlayer);
audio.addEventListener('error', () => {
  if (!estado.atual) return;
  parar(navigator.onLine ? 'Erro ao carregar o áudio.' : 'Áudio ainda não está salvo no aparelho.');
});

setInterval(() => {
  if (estado.fimEm && estado.sessao !== 'parado' && Date.now() >= estado.fimEm) {
    parar('Tempo esgotado — pio parado.');
    return;
  }
  if (estado.sessao === 'intervalo' || estado.fimEm) atualizarPlayer();
}, 500);

function metadadosMidia(ave, g) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ave.nome,
      artist: g.sintetico ? 'Pio sintético' : g.meu ? 'Meu pio' : `Pios · gravação ${g.rotulo}`,
      artwork: ave.foto
        ? [{ src: ave.foto.src, sizes: '360x360', type: 'image/jpeg' }]
        : [{ src: 'icones/icone-512.png', sizes: '512x512', type: 'image/png' }],
    });
  } catch { /* navegador sem suporte completo */ }
}
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  const h = (acao, fn) => { try { ms.setActionHandler(acao, fn); } catch { /* ação não suportada */ } };
  h('play', () => (estado.sessao === 'parado' && estado.atual ? tocar(estado.atual.ave, estado.atual.chave) : retomar()));
  h('pause', pausar);
  h('stop', () => parar());
}

/* ---------- tela acesa ---------- */
let wake = null;
async function segurarTela() {
  if (!estado.telaAcesa || wake || !('wakeLock' in navigator)) return;
  try {
    wake = await navigator.wakeLock.request('screen');
    wake.addEventListener('release', () => { wake = null; });
  } catch { wake = null; }
}
function soltarTela() {
  if (wake) { wake.release().catch(() => {}); wake = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (estado.sessao === 'tocando' || estado.sessao === 'intervalo')) segurarTela();
});

/* ---------- controles do player ---------- */
$('#p-play').addEventListener('click', () => {
  if (!estado.atual) return;
  if (estado.sessao === 'tocando' || estado.sessao === 'intervalo') pausar();
  else if (estado.sessao === 'pausado') retomar();
  else tocar(estado.atual.ave, estado.atual.chave);
});

const btnRepetir = $('#p-repetir');
const selPausa = $('#p-pausa');
const selParar = $('#p-parar');
function sincronizarControles() {
  btnRepetir.setAttribute('aria-pressed', String(estado.repetir));
  selPausa.value = String(estado.pausa);
  selPausa.disabled = !estado.repetir;
  selParar.value = String(estado.parar);
}
btnRepetir.addEventListener('click', () => {
  estado.repetir = !estado.repetir;
  prefs.set('repetir', estado.repetir);
  audio.loop = estado.repetir && Number(estado.pausa) === 0;
  if (!estado.repetir && estado.sessao === 'intervalo') parar();
  sincronizarControles();
});
selPausa.addEventListener('change', () => {
  estado.pausa = Number(selPausa.value);
  prefs.set('pausa', estado.pausa);
  audio.loop = estado.repetir && estado.pausa === 0;
  if (estado.sessao === 'intervalo') {
    clearTimeout(timerIntervalo);
    estado.sessao = 'tocando';
    audio.currentTime = 0;
    audio.play().catch(() => {});
    atualizarTocando();
  }
});
selParar.addEventListener('change', () => {
  estado.parar = Number(selParar.value);
  prefs.set('parar', estado.parar);
  estado.fimEm = estado.parar > 0 && estado.sessao !== 'parado' ? Date.now() + estado.parar * 60000 : 0;
  atualizarPlayer();
});

/* ---------- meus pios ---------- */
let aveParaArquivo = null;
const inputArquivo = $('#arquivo');

function pedirArquivo(aveId) {
  aveParaArquivo = aveId;
  inputArquivo.value = '';
  inputArquivo.click();
}

inputArquivo.addEventListener('change', async () => {
  const f = inputArquivo.files && inputArquivo.files[0];
  if (!f || !aveParaArquivo) return;
  await salvarPio(aveParaArquivo, f);
});

async function salvarPio(aveId, arquivo) {
  if (!/^audio\//.test(arquivo.type) && !/\.(mp3|m4a|aac|wav|ogg|opus|caf|aif+)$/i.test(arquivo.name)) {
    toast('Esse arquivo não parece ser de áudio.');
    return false;
  }
  if (arquivo.size > 25 * 1024 * 1024) { toast('Arquivo grande demais (máx. 25 MB).'); return false; }
  const nome = (arquivo.name.replace(/\.[^.]+$/, '') || 'meu pio').slice(0, 24);
  try {
    const blob = new Blob([await arquivo.arrayBuffer()], { type: arquivo.type || 'audio/mpeg' });
    const id = await DB.por('audios', { ave: aveId, nome, blob, criado: Date.now() });
    meusPios.push({ id, ave: aveId, nome, url: URL.createObjectURL(blob) });
    estado.escolha[aveId] = 'u' + id;
    prefs.set('escolha', estado.escolha);
    render();
    toast('Pio salvo no aparelho.');
    return true;
  } catch (e) {
    toast('Não consegui salvar o áudio neste aparelho.');
    return false;
  }
}

async function removerPio(id) {
  if (!confirm('Remover este pio do aparelho?')) return;
  const p = meusPios.find((x) => x.id === id);
  if (estado.atual && estado.atual.chave === 'u' + id) parar();
  await DB.apagar('audios', id).catch(() => {});
  if (p) URL.revokeObjectURL(p.url);
  meusPios = meusPios.filter((x) => x.id !== id);
  render();
}

async function removerAve(aveId) {
  const ave = acharAve(aveId);
  if (!ave || !confirm(`Remover "${ave.nome}" e os pios dela?`)) return;
  if (estado.atual && estado.atual.ave === aveId) { parar(); estado.atual = null; }
  for (const p of meusPios.filter((x) => x.ave === aveId)) {
    await DB.apagar('audios', p.id).catch(() => {});
    URL.revokeObjectURL(p.url);
  }
  meusPios = meusPios.filter((x) => x.ave !== aveId);
  await DB.apagar('aves', aveId).catch(() => {});
  avesMinhas = avesMinhas.filter((a) => a.id !== aveId);
  render();
}

async function carregarMeus() {
  try {
    avesMinhas = (await DB.todos('aves')).sort((a, b) => a.criado - b.criado);
    const audios = await DB.todos('audios');
    meusPios = audios.sort((a, b) => a.criado - b.criado)
      .map((a) => ({ id: a.id, ave: a.ave, nome: a.nome, url: URL.createObjectURL(a.blob) }));
  } catch { /* sem IndexedDB: segue só com as aves do app */ }
}

/* ---------- menu e diálogos ---------- */
const dlgMenu = $('#dlg-menu');
const dlgNova = $('#dlg-nova-ave');
const dlgCred = $('#dlg-creditos');

$('#btn-menu').addEventListener('click', () => {
  $('#m-tela').checked = estado.telaAcesa;
  dlgMenu.showModal();
});
$('#m-tela').addEventListener('change', (e) => {
  estado.telaAcesa = e.target.checked;
  prefs.set('telaAcesa', estado.telaAcesa);
  if (!estado.telaAcesa) soltarTela();
  else if (estado.sessao === 'tocando' || estado.sessao === 'intervalo') segurarTela();
});
$('#m-nova-ave').addEventListener('click', () => {
  dlgMenu.close();
  $('#f-nova-ave').reset();
  dlgNova.returnValue = '';
  dlgNova.showModal();
});
$('#m-creditos').addEventListener('click', () => {
  dlgMenu.close();
  montarCreditos();
  dlgCred.showModal();
});

dlgNova.addEventListener('close', async () => {
  if (dlgNova.returnValue !== 'salvar') return;
  const nome = $('#f-nome').value.trim();
  const f = $('#f-arquivo').files[0];
  if (!nome || !f) return;
  const ave = { id: 'c' + Date.now(), nome: nome.slice(0, 40), criado: Date.now() };
  try {
    await DB.por('aves', ave);
    avesMinhas.push(ave);
    const ok = await salvarPio(ave.id, f);
    if (!ok) render();
  } catch {
    toast('Não consegui salvar neste aparelho.');
  }
});

function montarCreditos() {
  const box = $('#lista-creditos');
  box.textContent = '';
  for (const ave of AVES_BASE) {
    box.append(el('h3', {}, `${ave.nome} `, el('i', {}, `(${ave.cientifico})`)));
    const ul = el('ul');
    if (ave.foto) {
      ul.append(el('li', {},
        `Foto: ${ave.foto.autor} · ${ave.foto.licenca} · `,
        el('a', { href: ave.foto.url, target: '_blank', rel: 'noopener' }, 'iNaturalist'),
      ));
    }
    ave.sons.forEach((s, i) => {
      ul.append(el('li', {},
        `Gravação ${i + 1}: ${s.autor}${s.local ? `, ${s.local}` : ''} · ${s.licenca} · `,
        el('a', { href: s.obs, target: '_blank', rel: 'noopener' }, 'iNaturalist'),
      ));
    });
    box.append(ul);
  }
}

/* ---------- busca ---------- */
$('#busca').addEventListener('input', render);

/* ---------- instalação ---------- */
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const aviso = $('#aviso-instalar');
if (ehIOS && !instalado && !prefs.get('avisoFechado', false)) aviso.hidden = false;
$('#fechar-aviso').addEventListener('click', () => { aviso.hidden = true; prefs.set('avisoFechado', true); });

let promptInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptInstalar = e;
  if (prefs.get('avisoFechado', false)) return;
  aviso.hidden = false;
  $('p', aviso).innerHTML = '<strong>Instale o app</strong> para usar sem internet, direto da tela inicial.';
  $('#btn-instalar').hidden = false;
});
$('#btn-instalar').addEventListener('click', async () => {
  if (!promptInstalar) return;
  promptInstalar.prompt();
  await promptInstalar.userChoice.catch(() => {});
  promptInstalar = null;
  aviso.hidden = true;
});

/* ---------- offline ---------- */
const ARQUIVOS_SOM = [
  ...AVES_BASE.flatMap((a) => a.sons.map((s) => s.src)),
  ...AVES_BASE.filter((a) => a.foto).map((a) => a.foto.src),
];
async function verificarOffline(tentativa = 0) {
  const st = $('#status-offline');
  if (!('serviceWorker' in navigator) || !('caches' in window)) {
    st.textContent = 'Este navegador não guarda os sons para uso sem internet.';
    return;
  }
  try {
    const achados = await Promise.all(ARQUIVOS_SOM.map((u) => caches.match(u)));
    const n = achados.filter(Boolean).length;
    if (n === ARQUIVOS_SOM.length) {
      st.textContent = 'Pronto para usar sem internet';
      st.classList.add('ok');
      return;
    }
    st.textContent = `Guardando sons e fotos no aparelho… ${n}/${ARQUIVOS_SOM.length}`;
  } catch { st.textContent = ''; }
  if (tentativa < 60) setTimeout(() => verificarOffline(tentativa + 1), 1500);
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => verificarOffline()).catch(() => {
    $('#status-offline').textContent = 'Não consegui ativar o modo offline.';
  });
  let jaTinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (jaTinha) toast('App atualizado. Feche e abra de novo para ver a nova versão.', 4000);
    jaTinha = true;
  });
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- início ---------- */
sincronizarControles();
render();
carregarMeus().then(render).then(prepararTodosPios);
