// What the lines mean and who says them: a small sentence model (Universal Sentence Encoder Lite, Apache 2.0, trained further on GoEmotions and on
// lines written for these films), and the voices of a recording told apart. Everything runs here, without a network.
'use strict';
const Brain = (() => {
let M = null, loading = null, failed = false;
async function load() {
	if (M || failed) return M;
	return loading = loading || (async () => {
		try {
			const r = await fetch('brain.bin'); if (!r.ok) throw new Error('brain.bin is missing');
			const b = await r.arrayBuffer(), n = new DataView(b).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))), at = 8 + n, m = { f: h.feelings, tok: new Map() };
			for (const [name, [r, c], kind, o] of h.index.map(x => [x[0], x[1].length > 1 ? x[1] : [1, x[1][0]], x[2], x[3]])) {
				if (kind === 'q') { const s = new Float32Array(b.slice(at + o, at + o + r * 4)), q = new Int8Array(b, at + o + r * 4, r * c), w = new Float32Array(r * c); for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) w[i * c + j] = q[i * c + j] * s[i]; m[name] = { r, c, w }; }
				else m[name] = { r, c, w: new Float32Array(b.slice(at + o, at + o + r * c * 4)) };
			}
			h.vocab.forEach((t, i) => { if (i >= 6 && h.scores[i] !== 0) { m.tok.set(t, [i, h.scores[i]]); m.most = Math.max(m.most || 0, t.length); } }); M = m;
		} catch (e) { failed = true; console.error(e); } return M;
	})();
}
function tokens(text) { // the likeliest way to cut the words into known pieces
	const s = '\u2581' + text.normalize('NFKC').trim().replace(/ /g, '\u2581'), n = s.length, best = new Float64Array(n + 1).fill(-1e9), back = []; best[0] = 0;
	for (let i = 0; i < n; i++) { if (best[i] < -1e8) continue; for (let L = 1; L <= Math.min(M.most, n - i); L++) { const q = M.tok.get(s.slice(i, i + L)); if (q && best[i] + q[1] > best[i + L]) { best[i + L] = best[i] + q[1]; back[i + L] = [i, q[0]]; } } if (best[i + 1] < -1e8) { best[i + 1] = best[i] - 20; back[i + 1] = [i, 0]; } }
	const o = []; for (let i = n; i;) { const [j, k] = back[i]; o.push(k); i = j; } o.reverse(); return o.filter((k, i) => k || !i || o[i - 1]).slice(0, 48);
}
function times(x, n, W, B) { const { r, c, w } = W, o = new Float32Array(n * r); for (let t = 0; t < n; t++) for (let i = 0; i < r; i++) { let s = B ? B.w[i] : 0; const a = i * c, b = t * c; for (let j = 0; j < c; j++) s += w[a + j] * x[b + j]; o[t * r + i] = s; } return o; }
function norm(x, n, S, B) { const d = x.length / n, o = new Float32Array(x.length); for (let t = 0; t < n; t++) { let m = 0, v = 0; for (let j = 0; j < d; j++) m += x[t * d + j]; m /= d; for (let j = 0; j < d; j++) v += (x[t * d + j] - m) ** 2; v = 1 / Math.sqrt(v / d + 1e-6); for (let j = 0; j < d; j++) o[t * d + j] = (x[t * d + j] - m) * v * S.w[j] + B.w[j]; } return o; }
function run(text) { // -> { feel: {anger: .1, ...}, studio: 0..1 }
	const id = tokens(text), n = id.length, d = 256; if (!n) return null; let x = new Float32Array(n * d);
	for (let t = 0; t < n; t++) for (let j = 0; j < 128; j++) { const a = t * M.tim.w[j]; x[t * d + j] = M.emb.w[id[t] * d + j] + Math.sin(a); x[t * d + 128 + j] = M.emb.w[id[t] * d + 128 + j] + Math.cos(a); }
	for (const l of ['0', '1']) {
		const P = k => M[l + k], D = x.length / n, H = 4, e = D / H, y = times(norm(x, n, P('a_s'), P('a_b')), n, P('q'), P('qb')), z = new Float32Array(n * D), k = 1 / Math.sqrt(e);
		for (let h = 0; h < H; h++) for (let t = 0; t < n; t++) { const w = new Float32Array(n); let m = -1e9, s = 0; for (let u = 0; u < n; u++) { let q = 0; for (let j = 0; j < e; j++) q += y[t * 3 * D + h * e + j] * y[u * 3 * D + D + h * e + j]; w[u] = q * k; m = Math.max(m, w[u]); } for (let u = 0; u < n; u++) s += w[u] = Math.exp(w[u] - m); for (let u = 0; u < n; u++) { const a = w[u] / s; for (let j = 0; j < e; j++) z[t * D + h * e + j] += a * y[u * 3 * D + 2 * D + h * e + j]; } }
		const o = times(z, n, P('o'), P('ob')), r = l === '0' ? times(x, n, P('r'), P('rb')) : x; for (let i = 0; i < o.length; i++) o[i] += r[i];
		const f = times(norm(o, n, P('f_s'), P('f_b')), n, P('c1'), P('c1b')); for (let i = 0; i < f.length; i++) if (f[i] < 0) f[i] = 0; const g = times(f, n, P('c2'), P('c2b')); for (let i = 0; i < g.length; i++) g[i] += o[i]; x = g;
	}
	const m = new Float32Array(512); for (let t = 0; t < n; t++) for (let j = 0; j < 512; j++) m[j] += x[t * 512 + j] / n; const v = times(m, 1, M.h, M.hb).map(Math.tanh), a = times(v, 1, M.w, M.b), top = Math.max(...a), ex = a.map(q => Math.exp(q - top)), sum = ex.reduce((p, q) => p + q, 0), feel = {};
	M.f.forEach((f, i) => feel[f] = ex[i] / sum); return { feel, studio: 1 / (1 + Math.exp(-times(v, 1, M.s, M.sb)[0])) };
}
const kept = new Map(), know = t => { if (!kept.has(t)) { if (kept.size > 4000) kept.clear(); kept.set(t, run(t)); } return kept.get(t); };
async function read(ps, tell) { // gives every phrase what its sentence means
	if (!await load()) return false;
	const S = []; ps.forEach((p, i) => { const a = ps[i - 1]; if (!i || /[.!?\u2026]/.test(a.end) || p.s - a.e > 1.2 || a.voice !== p.voice || !!a.off !== !!p.off) S.push([]); S[S.length - 1].push(p); });
	for (let i = 0; i < S.length; i++) { const all = S[i].map(p => p.text).join(' '), w = know(all); for (const p of S[i]) { const own = S[i].length > 1 && p.words.length > 3 ? know(p.text) : null; p.mind = {}; for (const f of M.f) p.mind[f] = own ? .65 * w.feel[f] + .35 * own.feel[f] : w.feel[f]; p.studio = w.studio; } if (i % 12 === 11) { tell && tell('Reading what he says', i / S.length); await new Promise(r => setTimeout(r)); } }
	return true;
}

// ---- voices ------------------------------------------------------------------------------------------------------------------------------------
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }, unit = a => { const l = Math.sqrt(dot(a, a)) || 1; return a.map(v => v / l); };
function units(words) { const U = []; let c = null; words.forEach((w, i) => { const a = words[i - 1]; if (!c || w.s - a.e > .28 || /[.!?\u2026]/.test(a.end)) U.push(c = { i, n: 0 }); c.n++; c.s = words[c.i].s; c.e = w.e; c.d = c.e - c.s; }); return U; }
async function voices(x16, words) { // every word gets .voice 0, 1, ... (0 speaks most); -> [{ v, d, first }]
	for (const w of words) w.voice = 0; const U = units(words); if (!U.length) return [];
	const ask = U.map(u => Math.round(Math.max(0, u.s - .05) * 16000) + '-' + Math.round((u.e + .05) * 16000)), V = []; const body = Speech.pcm16(x16);
	for (let i = 0; i < ask.length; i += 120) V.push(...await (await api('voices?at=' + E8(ask.slice(i, i + 120).join(',')), { body })).json());
	U.forEach((u, i) => u.v = V[i] && unit(V[i]));
	// long phrases first: the two nearest groups become one until nothing is near enough
	const long = U.filter(u => u.v && u.d > 1.2), G = long.map(u => ({ m: [u], d: u.d })), S = long.map(a => long.map(b => dot(a.v, b.v)));
	const live = G.map((_, i) => i), sim = S.map(r => Float64Array.from(r)), size = G.map(() => 1);
	while (live.length > 1) { let best = -1, a = 0, b = 0; for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) if (sim[live[i]][live[j]] > best) { best = sim[live[i]][live[j]]; a = live[i]; b = live[j]; } if (best < .30) break; for (const k of live) if (k !== a && k !== b) sim[a][k] = sim[k][a] = (sim[a][k] * size[a] + sim[b][k] * size[b]) / (size[a] + size[b]); size[a] += size[b]; G[a].m.push(...G[b].m); G[a].d += G[b].d; live.splice(live.indexOf(b), 1); }
	const total = long.reduce((s, u) => s + u.d, 0); let C = live.map(i => G[i]).filter(g => g.m.length > 1 && g.d >= Math.max(4, total * .06)); if (!C.length) { const all = U.filter(u => u.v); if (!all.length) return []; C = [{ m: all }]; }
	const mean = m => unit(m.reduce((s, u) => s.map((v, i) => v + u.v[i] * u.d), new Array(m[0].v.length).fill(0))); let cen = C.map(g => mean(g.m));
	for (let pass = 0; pass < 4; pass++) { U.forEach((u, i) => { if (!u.v) return; const r = cen.map(c => dot(c, u.v)); u.g = r.indexOf(Math.max(...r)); const p = U[i - 1]; if (u.d < .6 && p && p.g !== undefined && p.g !== u.g && u.s - p.e < 1.6 && !/[.!?\u2026]/.test(words[p.i + p.n - 1].end) && r[u.g] - r[p.g] < .25) u.g = p.g; }); /* (a scrap of a sentence goes with its sentence) */ cen = cen.map((c, i) => { const m = U.filter(u => u.g === i && u.v); return m.length ? mean(m) : c; }); }
	U.forEach((u, i) => { if (u.g === undefined) { const n = [U[i - 1], U[i + 1]].filter(q => q && q.g !== undefined).sort((p, q) => Math.min(Math.abs(p.e - u.s), Math.abs(p.s - u.e)) - Math.min(Math.abs(q.e - u.s), Math.abs(q.s - u.e))); u.g = n.length ? n[0].g : 0; } });
	const len = cen.map((_, i) => U.reduce((s, u) => s + (u.g === i ? u.d : 0), 0)), order = len.map((_, i) => i).filter(i => len[i] > 0).sort((a, b) => len[b] - len[a]);
	for (const u of U) { const k = order.indexOf(u.g); for (let j = 0; j < u.n; j++) words[u.i + j].voice = k; } return order.map(i => ({ v: cen[i].map(q => Math.round(q * 1e4) / 1e4), d: len[i], first: Math.min(...U.filter(u => u.g === i).map(u => u.s)) }));
}
// which of them is he? By a voice we know, else by the names they call each other
const CALLS = [['dooku|tyranus', /^(dooku|tyranus)('s)?$/], ['sidious|palpatine|emperor|chancellor', /^(sidious|chancellor|palpatine)('s)?$/], ['maul', /^maul$/], ['plagueis|damask', /^(plagueis|damask|hego)$/], ['gunray', /^(viceroy|gunray)$/], ['anakin|vader', /^(anakin|vader|skywalker)$/], ['obiwan|kenobi', /^(obi-?wan|kenobi|obiwan)$/], ['padme|amidala', /^(padme|amidala)$/], ['yoda', /^yoda$/], ['mace|windu', /^(mace|windu)$/], ['quigon', /^(qui-?gon|jinn)$/], ['grievous', /^(grievous|general)$/], ['valorum', /^valorum$/], ['veruna', /^veruna$/], ['ahsoka', /^(ahsoka|snips)$/], ['luke', /^luke$/], ['leia', /^leia$/], ['solo', /^han$/]];
function whichIsHe(list, words, who, known) {
	if (list.length < 2) return { voice: 0, sure: true };
	if (known) { const s = list.map(l => dot(l.v, known)), b = s.indexOf(Math.max(...s)), r = [...s].sort((p, q) => q - p); if (r[0] > .45 && r[0] - r[1] > .12) return { voice: b, sure: true }; }
	const id = ((who && (who.id + ' ' + who.model + ' ' + who.title)) || '').toLowerCase(), own = CALLS.find(c => new RegExp(c[0]).test(id)), score = list.map(() => 0);
	words.forEach((w, i) => { const a = words[i - 1], call = /[,.!?]/.test(w.end) && (!a || /[,.!?]/.test(a.end) || /^(lord|darth|master|viceroy|chancellor|general|count)$/.test(a.key)); if (!call && !(i && /[,]/.test((words[i - 1] || {}).end || ''))) return; if (own && own[1].test(w.key)) score[w.voice] -= 2; else if (own && CALLS.some(c => c[1].test(w.key))) score[w.voice] += 1; if (/^master$/.test(w.key)) score[w.voice] += /maul|dooku|tyranus|vader|anakin|apprentice|padawan/.test(id) ? .7 : -.3; });
	const b = score.indexOf(Math.max(...score)), r = [...score].sort((p, q) => q - p); return { voice: r[0] > r[1] ? b : 0, sure: r[0] - r[1] >= 1 };
}

// ---- a recording session: the same line again and again, and talk between the takes ------------------------------------------------------------------------
function takes(words, ps) { // -> [{ i, n, s, e, text, take, of, studio }]: parts of the recording, one for each time he says a line
	const S = []; let c = null; ps.forEach((p, i) => { const a = ps[i - 1], key = (q, k) => (q.words[k] || {}).key, again = c && p.s - a.e > .55 && key(p, 0) === key(c.ps[0], 0) && key(p, 1) === key(c.ps[0], 1); if (!c || again || /[.!?\u2026]/.test(a.end) || p.s - a.e > 1.6) S.push(c = { from: i, ps: [] }); c.ps.push(p); });
	for (const s of S) { s.s = s.ps[0].s; s.e = s.ps[s.ps.length - 1].e; s.text = s.ps.map(p => p.text).join(' '); s.keys = s.ps.flatMap(p => p.words.map(w => w.key)); s.studio = Math.max(...s.ps.map(p => p.studio || 0)); s.voice = s.ps[0].voice; }
	const like = (a, b) => { const n = a.length, m = b.length; if (Math.min(n, m) / Math.max(n, m) < .55) return 0; let p = new Array(m + 1).fill(0); for (let i = 1; i <= n; i++) { const q = [0]; for (let j = 1; j <= m; j++) q[j] = Speech.near(a[i - 1], b[j - 1]) < .34 ? p[j - 1] + 1 : Math.max(p[j], q[j - 1]); p = q; } return 2 * p[m] / (n + m); };
	// a block of 1 to 4 sentences that comes again at once is one line said again
	const o = []; let i = 0;
	while (i < S.length) {
		let found = null; for (let L = 4; L >= 1 && !found; L--) { const A = S.slice(i, i + L), ka = A.flatMap(s => s.keys); if (A.length < L || (L > 1 && A.some(s => s.studio > .6))) continue; const list = [[i, L]]; let j = i + L; for (; ;) { let hit = 0; for (const M of [L, L - 1, L + 1, L + 2]) { if (M < 1 || j + M > S.length) continue; const kb = S.slice(j, j + M).flatMap(s => s.keys); if (like(ka, kb) > .74) { hit = M; break; } } if (!hit) break; list.push([j, hit]); j += hit; } if (list.length > 1 && (L === 1 || !(like(S[i].keys, S[i + 1].keys) > .74))) found = { list, j }; }
		if (found) { found.list.forEach(([a, n], k) => o.push({ from: a, n, take: k + 1, of: found.list.length })); i = found.j; } else { o.push({ from: i, n: 1, take: 1, of: 1 }); i++; }
	}
	return o.map(q => { const P = S.slice(q.from, q.from + q.n), studio = Math.max(...P.map(s => s.studio)); return { ...q, s: P[0].s, e: P[P.length - 1].e, text: P.map(s => s.text).join(' '), studio: q.of === 1 && studio > .5, voice: P[0].voice, phrases: P.flatMap(s => s.ps) }; });
}
return { load, run: know, read, voices, whichIsHe, takes, dot, get ready() { return !!M; } };
})();
