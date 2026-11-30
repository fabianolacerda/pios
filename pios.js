/* Pios sintéticos: o chamado de cada ave gerado no próprio aparelho (Web Audio), sem ruído do mato.
   As frequências e durações vieram da medição das notas nas gravações do app (ferramentas/track.py). */
(function () {
  'use strict';

  // Uma nota assobiada. f0 -> f1 em Hz, tempos em segundos.
  const nota = (t, d, f0, f1, o = {}) => ({
    t, d, f0, f1: f1 == null ? f0 : f1,
    curva: o.curva || 'lin',          // lin | fim (sobe/desce mais no final)
    vib: o.vib || 0, vibHz: o.vibHz || 6,
    ataque: o.ataque != null ? o.ataque : 0.02,
    solta: o.solta != null ? o.solta : 0.04,
    ganho: o.ganho != null ? o.ganho : 1,
    crescendo: !!o.crescendo,
    harm: o.harm != null ? o.harm : 0.12,   // 2º harmônico (timbre de apito de madeira)
    sopro: o.sopro != null ? o.sopro : 0.05, // chiado de ar
  });

  // Série que acelera: intervalos e durações mudam em progressão geométrica.
  function serie(n, o) {
    const notas = [];
    let t = 0;
    for (let i = 0; i < n; i++) {
      const x = n > 1 ? i / (n - 1) : 0;
      const lerp = (a, b) => a + (b - a) * x;
      const geo = (a, b) => a * Math.pow(b / a, x);
      const f = lerp(o.fIni, o.fFim);
      const d = geo(o.dIni, o.dFim);
      notas.push(nota(t, d, f * (o.liga || 1), f, o.nota || {}));
      t += geo(o.iIni, o.iFim);
    }
    return notas;
  }

  const PRESETS = {
    uru: {
      chamado: '“u-ru, u-ru” em notas curtas e graves, num ritmo constante.',
      notas: { padrao: 8, max: 16 },
      gerar: (n) => {
        const out = [];
        for (let i = 0; i < n; i++) {
          const b = i * 0.46;
          out.push(nota(b, 0.10, 850, 800, { harm: 0.22, sopro: 0.04 }));
          out.push(nota(b + 0.18, 0.11, 1000, 1015, { harm: 0.22, sopro: 0.04 }));
        }
        return out;
      },
    },
    inhambuguacu: {
      chamado: 'Um assobio longo e tremido, que sobe de leve e ganha força.',
      notas: { padrao: 1, max: 4 },
      gerar: (n) => Array.from({ length: n }, (_, i) =>
        nota(i * 2.6, 1.5, 2350 + i * 40, 2700 + i * 40, { vib: 30, vibHz: 7, ataque: 0.12, solta: 0.12, crescendo: true, harm: 0.08 })),
    },
    chororo: {
      chamado: 'Série de piados curtos que vai acelerando até virar trinado.',
      notas: { padrao: 14, max: 22 },
      gerar: (n) => serie(n, { fIni: 2000, fFim: 2250, dIni: 0.16, dFim: 0.07, iIni: 0.55, iFim: 0.11, liga: 0.96, nota: { harm: 0.08 } }),
    },
    jacu: {
      chamado: 'Assobio que sobe (“fiuuí”), mais forte no fim. Repetido com intervalo.',
      notas: { padrao: 2, max: 5 },
      gerar: (n) => Array.from({ length: n }, (_, i) =>
        nota(i * 2.4, 1.0, 760, 1500, { curva: 'fim', ataque: 0.06, solta: 0.06, crescendo: true, harm: 0.45, sopro: 0.08, vib: 12, vibHz: 9 })),
    },
    macuco: {
      chamado: 'Piados curtos e espaçados e depois uma nota longa e cheia, bem grave.',
      notas: { padrao: 3, max: 8 },
      gerar: (n) => {
        const out = [];
        let t = 0;
        for (let i = 0; i < n - 1; i++) { out.push(nota(t, 0.22, 1245 - i * 4, 1240 - i * 4, { vib: 5, vibHz: 4, harm: 0.1 })); t += 0.5; }
        out.push(nota(t + 0.2, 0.7, 1265, 1300, { vib: 6, vibHz: 4, ataque: 0.05, solta: 0.1, crescendo: true, harm: 0.1 }));
        return out;
      },
    },
    codorna: {
      chamado: 'Piados agudos e curtos, “fi… fi… fi”, em ritmo regular.',
      notas: { padrao: 8, max: 16 },
      gerar: (n) => Array.from({ length: n }, (_, i) => nota(i * 0.5, 0.12, 2530, 2420, { harm: 0.06, ataque: 0.01 })),
    },
    perdiz: {
      chamado: 'Frase de flauta: “fiu-fiu-fiuuu”, a última nota mais longa e descendo.',
      notas: { padrao: 1, max: 4 },
      gerar: (n) => {
        const out = [];
        for (let i = 0; i < n; i++) {
          const b = i * 2.6;
          out.push(nota(b, 0.25, 1900, 2250, { harm: 0.07 }));
          out.push(nota(b + 0.47, 0.25, 2250, 2100, { harm: 0.07 }));
          out.push(nota(b + 1.02, 0.6, 2200, 1750, { harm: 0.07, solta: 0.1 }));
        }
        return out;
      },
    },
    jao: {
      chamado: '“Jaó”: uma nota longa que sobe um pouco, seguida de duas curtas.',
      notas: { padrao: 1, max: 4 },
      gerar: (n) => {
        const out = [];
        for (let i = 0; i < n; i++) {
          const b = i * 3.0;
          out.push(nota(b, 1.0, 1250, 1360, { ataque: 0.06, solta: 0.1, vib: 6, vibHz: 5, harm: 0.1 }));
          out.push(nota(b + 1.3, 0.3, 1330, 1320, { harm: 0.1 }));
          out.push(nota(b + 1.85, 0.3, 1340, 1320, { harm: 0.1 }));
        }
        return out;
      },
    },
    chinta: {
      chamado: 'Trinado que desce de tom e vai acelerando.',
      notas: { padrao: 16, max: 24 },
      gerar: (n) => serie(n, { fIni: 1950, fFim: 1650, dIni: 0.24, dFim: 0.07, iIni: 0.32, iFim: 0.1, liga: 0.95, nota: { harm: 0.08 } }),
    },
    juriti: {
      chamado: 'Um “uuuu” grave, liso e soprado.',
      notas: { padrao: 1, max: 4 },
      gerar: (n) => Array.from({ length: n }, (_, i) =>
        nota(i * 1.8, 0.86, 470, 462, { ataque: 0.14, solta: 0.2, harm: 0.03, sopro: 0.12 })),
    },
    'asa-branca': {
      chamado: 'Arrulho “u-uuu-uuu”, as notas longas subindo no final.',
      notas: { padrao: 1, max: 3 },
      gerar: (n) => {
        const out = [];
        for (let i = 0; i < n; i++) {
          const b = i * 3.6;
          out.push(nota(b, 0.35, 500, 520, { ataque: 0.06, solta: 0.1, harm: 0.15, sopro: 0.1 }));
          out.push(nota(b + 0.6, 1.1, 510, 625, { curva: 'fim', ataque: 0.1, solta: 0.15, harm: 0.15, sopro: 0.1 }));
          out.push(nota(b + 2.05, 1.0, 510, 620, { curva: 'fim', ataque: 0.1, solta: 0.15, harm: 0.15, sopro: 0.1 }));
        }
        return out;
      },
    },
  };

  const SR = 44100;
  const suportado = typeof OfflineAudioContext !== 'undefined' || typeof webkitOfflineAudioContext !== 'undefined';

  function ruido(ctx, seg) {
    const b = ctx.createBuffer(1, Math.max(1, Math.ceil(seg * SR)), SR);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  function curvaFreq(n, mult) {
    const pts = new Float32Array(48);
    for (let i = 0; i < pts.length; i++) {
      const x = i / (pts.length - 1);
      const k = n.curva === 'fim' ? Math.pow(x, 2.5) : x;
      pts[i] = (n.f0 + (n.f1 - n.f0) * k) * mult;
    }
    return pts;
  }

  function agendar(ctx, destino, n, mult) {
    const t0 = n.t + 0.05;            // pequena folga no início
    const fim = t0 + n.d;
    const total = n.d + n.solta + 0.02;

    // envelope de volume
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(n.crescendo ? 0.55 * n.ganho : n.ganho, t0 + n.ataque);
    if (n.crescendo) env.gain.linearRampToValueAtTime(n.ganho, Math.max(t0 + n.ataque, fim - 0.02));
    else env.gain.setValueAtTime(n.ganho, Math.max(t0 + n.ataque, fim - 0.005));
    env.gain.linearRampToValueAtTime(0, fim + n.solta);
    env.connect(destino);

    const freqs = curvaFreq(n, mult);
    const vozes = [[1, 1], [2, n.harm], [3, n.harm * 0.3]];
    let lfo = null;
    if (n.vib > 0) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = n.vibHz;
      lfo.start(t0); lfo.stop(t0 + total);
    }
    for (const [h, g] of vozes) {
      if (g <= 0) continue;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueCurveAtTime(freqs.map((f) => f * h), t0, n.d);
      const vg = ctx.createGain();
      vg.gain.value = g;
      osc.connect(vg).connect(env);
      if (lfo) { const p = ctx.createGain(); p.gain.value = n.vib * mult * h; lfo.connect(p).connect(osc.frequency); }
      osc.start(t0); osc.stop(t0 + total);
    }
    if (n.sopro > 0) {
      const src = ctx.createBufferSource();
      src.buffer = ruido(ctx, total);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 6;
      bp.frequency.setValueCurveAtTime(freqs, t0, n.d);
      const ng = ctx.createGain();
      ng.gain.value = n.sopro * 4;
      src.connect(bp).connect(ng).connect(env);
      src.start(t0); src.stop(t0 + total);
    }
  }

  function wav(canal) {
    const n = canal.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVE');
    txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    txt(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, canal[i])) * 0x7fff, true);
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ajustes: { tom: semitons (-6..6), ritmo: 0.6..1.6 (maior = mais rápido), notas: quantidade }
  async function renderizar(aveId, ajustes = {}) {
    const p = PRESETS[aveId];
    if (!p || !suportado) return null;
    const mult = Math.pow(2, (ajustes.tom || 0) / 12);
    const ritmo = ajustes.ritmo || 1;
    const qtd = Math.max(1, Math.min(p.notas.max, Math.round(ajustes.notas || p.notas.padrao)));
    const notas = p.gerar(qtd).map((n) => ({ ...n, t: n.t / ritmo, d: n.d / ritmo }));
    const dur = Math.max(...notas.map((n) => n.t + n.d + n.solta)) + 0.15;
    const Ctx = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : webkitOfflineAudioContext;
    const ctx = new Ctx(1, Math.ceil(dur * SR), SR);
    const mestre = ctx.createGain();
    mestre.connect(ctx.destination);
    for (const n of notas) agendar(ctx, mestre, n, mult);
    const buf = await new Promise((ok, erro) => {
      const r = ctx.startRendering();
      if (r && r.then) r.then(ok, erro);
      else ctx.oncomplete = (e) => ok(e.renderedBuffer);   // Safari antigo
    });
    const d = buf.getChannelData(0);
    let pico = 0;
    for (let i = 0; i < d.length; i++) pico = Math.max(pico, Math.abs(d[i]));
    if (pico > 0) { const g = 0.89 / pico; for (let i = 0; i < d.length; i++) d[i] *= g; }
    return { blob: wav(d), dur, notas: qtd };
  }

  self.PIOS = { PRESETS, renderizar, suportado };
})();
