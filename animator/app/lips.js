// The mouth of this character, measured on his own mesh, and the keys of a line tuned until his lips, on their springs, do what the sounds need.
'use strict';
const Lips = (() => {
const S9 = F9.SHAPES, UP = ['ltlip2', 'rtlip2'], LOW = ['lblip2', 'rblip2'];
// pairs of points, one on each lip, in the middle of the mouth -> how far every shape opens them: by the jaw's spring and by the lips' spring
function gauge(ch) {
	if (ch.gauge !== undefined) return ch.gauge; ch.gauge = null; const def = ch.def; if (!def) return null;
	const at = n => ch.sk.index[n], up = UP.map(at), low = LOW.map(at); if ([...up, ...low].some(v => v === undefined)) return null;
	const A = [], B = [];
	for (const p of ch.parts) for (let v = 0; v < p.pos.length / 3; v++) { let u = 0, l = 0; for (let k = 0; k < 4; k++) { if (up.includes(p.bi[v * 4 + k])) u += p.bw[v * 4 + k]; if (low.includes(p.bi[v * 4 + k])) l += p.bw[v * 4 + k]; } const q = { p: [p.pos[v * 3], p.pos[v * 3 + 1], p.pos[v * 3 + 2]], b: [0, 1, 2, 3].map(k => [p.bi[v * 4 + k], p.bw[v * 4 + k]]).filter(x => x[1] > 0) }; if (u > .45) A.push(q); if (l > .45) B.push(q); }
	if (A.length < 4 || B.length < 4) return null;
	let pairs = B.map(b => { let best = null, d = 1e9; for (const a of A) { const e = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]); if (e < d) { d = e; best = a; } } return { a: best, b, d }; }).sort((p, q) => p.d - q.d);
	const near = pairs[0].d, xs = pairs.filter(p => p.d < near + .25).map(p => p.b.p[0]), mid = (Math.min(...xs) + Math.max(...xs)) / 2, half = Math.max(.2, (Math.max(...xs) - Math.min(...xs)) / 2); pairs = pairs.filter(p => p.d < near + .25 && Math.abs(p.b.p[0] - mid) < half * .55).slice(0, 24); if (!pairs.length) return null;
	const M = {}, move = (q, mats) => { const o = [0, 0, 0]; for (const [b, w] of q.b) { const m = mats[b]; for (let i = 0; i < 3; i++) o[i] += w * (m ? m[i * 4] * q.p[0] + m[i * 4 + 1] * q.p[1] + m[i * 4 + 2] * q.p[2] + m[i * 4 + 3] : q.p[i]); } return o; };
	const open = pick => { const act = new F9.Actor(def, ch.profile, { has: ch.has, idle: false }); act.sum.fill(0); for (const [n, w, lip] of pick) for (const k of def.poses[n] || []) if (lip === undefined || def.bones[k.bone].lip === lip) act.key(k, w); const mats = {}, by = act.bones(); for (const n in by) if (n in ch.sk.index) mats[ch.sk.index[n]] = by[n]; let s = 0; for (const p of pairs) { const a = move(p.a, mats), b = move(p.b, mats); s += (a[2] - b[2]) - (p.a.p[2] - p.b.p[2]); } return s / pairs.length; };
	const jaw = S9.map(s => open([[s, 1, false]])), lips = S9.map(s => open([[s, 1, true]])), all = S9.map(s => open([[s, 1]])), ref = Math.max(.05, ...all);
	return ch.gauge = { jaw: jaw.map(v => v / ref), lips: lips.map((v, i) => (all[i] - jaw[i]) / ref), all: all.map(v => v / ref), ref };
}
const STEP = .005;
// how far the lips are apart at every 5 ms, 0 shut (as at rest), 1 as in the widest vowel
function simulate(keys, g, pr, from, to, state) {
	const hz = pr.visDynamics, n = Math.max(1, Math.round((to - from) / STEP)), o = new Float32Array(n), J = state ? state.J : new Float64Array(9), JS = state ? state.JS : new Float64Array(9), L = state ? state.L : new Float64Array(9), LS = state ? state.LS : new Float64Array(9); if (!state) J[8] = L[8] = 1;
	let k = 0; while (k + 1 < keys.length && keys[k + 1].t <= from) k++; const soft = !(hz[0] > 0), e = 1 - Math.exp(-STEP / .045), sp = {}; if (!soft) for (const c of [0, 1]) { const q = c && hz[1] > 0 ? hz[1] / hz[0] : 1; sp[c] = [F9.spring(hz[0] * q, 1, STEP), F9.spring((hz[2] > 0 ? hz[2] : hz[0]) * q, hz[3] > 0 ? hz[3] : 1, STEP)]; }
	for (let i = 0; i < n; i++) {
		const t = from + i * STEP; while (k + 1 < keys.length && keys[k + 1].t <= t) k++; const w = keys[k] ? keys[k].i : 8; let s = 0;
		if (soft) for (let c = 0; c < 9; c++) { J[c] += ((c === w ? 1 : 0) - J[c]) * e; s += J[c] * g.all[c]; }
		else { const [a, b] = sp[w === 0 || w === 6 || w === 8 || J[0] + J[6] > .45 ? 1 : 0]; for (let c = 0; c < 9; c++) { const goal = c === w ? 1 : 0; let off = J[c] - goal, was = JS[c]; J[c] = goal + a[0] * off + a[1] * was; JS[c] = a[2] * off + a[3] * was; off = L[c] - goal; was = LS[c]; L[c] = goal + b[0] * off + b[1] * was; LS[c] = b[2] * off + b[3] * was; s += Math.min(1, Math.max(0, J[c])) * g.jaw[c] + Math.min(1, Math.max(0, L[c])) * g.lips[c]; } }
		o[i] = s;
	}
	return o;
}
const index = track => track.map(k => ({ ...k, i: S9.indexOf(k.shape) }));
// what the sounds need: [from, to, lowest, highest, how much it matters]
function needs(words, an, style, g) {
	const VOW = Speech.VOW, H = { AA: .95, AE: .80, AH: .48, AO: .70, AW: .88, AY: .88, EH: .58, ER: .38, EY: .50, IH: .30, IY: .24, OW: .52, OY: .62, UH: .30, UW: .20 }, o = [], ph = []; words.forEach(w => w.ph && w.ph.forEach(p => p.p !== 'SIL' && ph.push(p)));
	ph.forEach((p, i) => { const a = ph[i - 1], b = ph[i + 1], d = p.e - p.s, lv = Math.max(-2, Math.min(2, an.level(p.s, p.e)));
		if ('MBP'.includes(p.p)) o.push({ k: 'shut', p: p.p, s: p.s, e: p.e, at: p.s + Math.min(.035, d * .5), len: Math.min(.05, d * .6), hi: 0, lo: -1, w: 12 });
		else if (p.p === 'F' || p.p === 'V') o.push({ k: 'bite', p: p.p, s: p.s, e: p.e, at: p.s + Math.min(.03, d * .4), len: Math.min(.045, d * .5), hi: Math.max(.06, g.all[6] + .07), lo: -1, w: 6 });
		else if (VOW.has(p.p)) { const h = H[p.p] * Math.max(.5, Math.min(1.5, 1 + lv * .2)) * (style.jaw ?? 1) * (d < .06 ? .75 : 1); o.push({ k: 'vowel', p: p.p, s: p.s, e: p.e, at: p.s + Math.min(.07, d * .35), len: Math.max(.02, d * .35), lo: h * .78, hi: Math.min(1.05, h * 1.25), w: d > .07 ? 3 : 1.2 }); }
		else if (/^(S|Z|SH|ZH|CH|JH|T|D|N)$/.test(p.p)) o.push({ k: 'teeth', p: p.p, s: p.s, e: p.e, at: p.s, len: d * .8, lo: .02, hi: .42, w: 1 });
		const gap = b ? b.s - p.e : 9; if (gap > .35) o.push({ k: 'rest', s: p.e, e: p.e + Math.min(gap, 2), at: p.e + .26, len: Math.max(.05, Math.min(gap, 1.5) - .36), lo: -1, hi: .05, w: 3 }); });
	return o;
}
function cost(G, from, list) { let c = 0; for (const n of list) { const a = Math.max(0, Math.round((n.at - from) / STEP)), b = Math.min(G.length, a + Math.max(1, Math.round(n.len / STEP))); if (b <= a) continue; let s = 0; if (n.k === 'shut' || n.k === 'bite') { let m = 9; for (let i = a; i < b; i++) m = Math.min(m, Math.max(0, G[i] - n.hi)); s = m * .7; let q = 0; for (let i = a; i < b; i++) q += Math.max(0, G[i] - n.hi); s += .3 * q / (b - a); } else { for (let i = a; i < b; i++) s += Math.max(0, n.lo - G[i], G[i] - n.hi); s /= b - a; } c += n.w * s * s * 10 + n.w * s; } return c; }
// small steps of the keys, and another rung of the same kind, as long as the mouth gets nearer to what the sounds need
function tune(track, words, an, pr, style, g, tell) {
	if (!g || track.length < 4) return track; const K = index(track), N = needs(words, an, style, g), T0 = K[0].t, end = K[K.length - 1].t + .5; let st = { J: new Float64Array(9), JS: new Float64Array(9), L: new Float64Array(9), LS: new Float64Array(9) }; st.J[8] = st.L[8] = 1;
	const NEXT = { B: ['C'], C: ['B', 'D'], D: ['C'], E: ['F', 'D'], F: ['E'], H: ['C', 'B'] }, before = .35, after = .30, copy = s => ({ J: s.J.slice(), JS: s.JS.slice(), L: s.L.slice(), LS: s.LS.slice() });
	for (let pass = 0; pass < 2; pass++) {
		let at = 0, state = copy(st); let n0 = 0; // (the springs as they are at time "at")
		for (let i = 1; i < K.length; i++) {
			const from = Math.max(0, K[i].t - before); if (from > at + STEP) { const m = Math.round((from - at) / STEP); simulate(K, g, pr, at, at + m * STEP, state); at += m * STEP; }
			const to = K[i].t + after; while (n0 < N.length && N[n0].at + N[n0].len < at) n0++; const list = []; for (let j = n0; j < N.length && N[j].at < to; j++) if (N[j].at >= at) list.push(N[j]); if (!list.length) continue;
			const J = (() => { const s = []; for (let j = Math.max(0, i - 8); j < Math.min(K.length, i + 9); j++) s.push(K[j]); return s; })(), me = K[i], lo = K[i - 1].t + .03, hi = (K[i + 1] ? K[i + 1].t : 1e9) - .03, run = () => cost(simulate(J, g, pr, at, to, copy(state)), at, list);
			let best = run(), t = me.t, sh = me.i; const was = t, try_ = (nt, ns) => { if (nt < lo || nt > hi || Math.abs(nt - (me.t0 ?? was)) > .075) return; me.t = nt; me.i = ns; const c = run() + Math.abs(nt - (me.t0 ?? was)) * .35 + (ns !== (me.i0 ?? sh) ? .012 : 0); if (c < best - .004) { best = c; t = nt; sh = ns; } };
			me.t0 = me.t0 ?? was; me.i0 = me.i0 ?? sh; for (const d of pass ? [-.01, .01] : [-.045, -.03, -.015, .015, .03]) try_(was + d, me.i0 !== undefined ? sh : me.i); for (const s of NEXT[S9[sh]] || []) { const k = S9.indexOf(s); try_(t, k); } me.t = t; me.i = sh;
			if (tell && i % 200 === 0) tell('Tuning the lips', (pass + i / K.length) / 2);
		}
	}
	mend(K, N, g, pr); K.sort((a, b) => a.t - b.t);
	const o = []; for (const k of K) { const l = o[o.length - 1], s = S9[k.i]; if (l && l.shape === s) continue; o.push({ t: Math.round(k.t * 1000) / 1000, shape: s }); } return o;
}
// lips that must meet and still do not: they get more time, from their neighbours
function mend(K, N, g, pr) {
	const A = 0, G = 6, hard = k => k.i === A || k.i === G;
	for (let round = 0; round < 3; round++) for (const n of N) {
		if (n.k !== 'shut' && n.k !== 'bite') continue; const want = n.k === 'shut' ? A : G, from = Math.max(0, n.at - .9), to = n.at + n.len + .4, list = N.filter(q => q.at >= n.at - .35 && q.at < to);
		const a = K.findIndex(k => k.t >= from - .1), b = K.findIndex(k => k.t > to), lo = Math.max(0, a < 0 ? 0 : a - 1), hi = b < 0 ? K.length : b, part = () => K.slice(lo, K.length > hi + 2 ? hi + 2 : K.length), low = Y => { const y = simulate(Y, g, pr, from, n.at + n.len); let m = 9; for (let i = Math.max(0, Math.round((n.at - from) / STEP)); i < y.length; i++) m = Math.min(m, y[i]); return m; };
		const base = part().map(k => ({ ...k })); if (low(base) < n.hi + .02) continue; const c0 = cost(simulate(base, g, pr, from, to), from, list), tries = [];
		let c = -1, d = .16; base.forEach((k, i) => { if (k.i === want && Math.abs(k.t - n.at + .06) < d) { d = Math.abs(k.t - n.at + .06); c = i; } });
		const give = (i, early, late, cutA, cutB) => { const q = base.map(k => ({ ...k })); let j = i; if (j < 0) { const t = n.at - .075; j = q.findIndex(k => k.t > t); if (j < 0) j = q.length; q.splice(j, 0, { t, i: want, t0: t, i0: want }); } q[j].t -= early; if (cutA && q[j - 1] && !hard(q[j - 1]) && j > 1) { q.splice(j - 1, 1); j--; } for (let m = j - 1, t = q[j].t; m >= 0 && q[m].t > t - .035; m--) { if (hard(q[m])) return; q[m].t = t - .035; t = q[m].t; } if (cutB && q[j + 1] && !hard(q[j + 1]) && q[j + 2] && q[j + 2].t - q[j + 1].t < .13) q.splice(j + 1, 1); const need = Math.max(q[j].t + .075, n.at + late); if (q[j + 1] && q[j + 1].t < need) { if (hard(q[j + 1]) && q[j + 1].i !== want && need - q[j + 1].t > .03) return; q[j + 1].t = need; for (let m = j + 2, t = need; m < q.length && q[m].t < t + .035; m++) { if (hard(q[m]) && t + .035 - q[m].t > .03) return; q[m].t = t + .035; t = q[m].t; } } if (q.every((k, m) => !m || k.t > q[m - 1].t)) tries.push(q); };
		for (const i of c >= 0 ? [c] : [-1]) for (const e of [0, .015, .03, .045, .06]) for (const l of [0, .015, .03]) for (const ca of [0, 1]) for (const cb of [0, 1]) give(i, e, l, ca, cb);
		let best = null, bc = c0 - .01; for (const q of tries) { const v = cost(simulate(q, g, pr, from, to), from, list); if (v < bc) { bc = v; best = q; } } if (best) K.splice(lo, base.length, ...best);
	}
}
// numbers about a track, for tests: how many lips shut, how far off the vowels are, how restless it is
function report(track, words, an, pr, style, g) {
	const K = index(track), end = K[K.length - 1].t + .5, G = simulate(K, g, pr, 0, end), N = needs(words, an, style, g), c = { shut: [0, 0], bite: [0, 0], vowel: [0, 0], rest: [0, 0], teeth: [0, 0] }; let err = 0, nv = 0, lead = 0;
	for (const n of N) { const a = Math.round(n.at / STEP), b = Math.min(G.length, a + Math.max(1, Math.round(n.len / STEP))); let m = 9, s = 0; for (let i = a; i < b; i++) { m = Math.min(m, G[i]); s += G[i]; } s /= Math.max(1, b - a); c[n.k][1]++; if (n.k === 'shut') c.shut[0] += m < .03; else if (n.k === 'bite') c.bite[0] += m < n.hi + .03; else if (n.k === 'vowel') { c.vowel[0] += s > n.lo - .05 && s < n.hi + .05; err += Math.max(0, n.lo - s, s - n.hi); nv++; } else c[n.k][0] += s < n.hi + .04; }
	let turns = 0, dir = 0, last = G[0], speak = 0; for (let i = 1; i < G.length; i++) { const d = G[i] - last; if (Math.abs(d) > .035) { const s = Math.sign(d); if (s !== dir) turns++; dir = s; last = G[i]; } else if (Math.sign(d) === dir) last = G[i]; } for (const w of words) speak += w.e - w.s;
	const pc = q => q[1] ? Math.round(100 * q[0] / q[1]) : 100, short = track.filter((k, i) => i + 1 < track.length && track[i + 1].t - k.t < .05).length; return { shut: pc(c.shut), bite: pc(c.bite), vowels: pc(c.vowel), off: +(err / Math.max(1, nv)).toFixed(3), rest: pc(c.rest), turns: +(turns / speak).toFixed(1), keys: +(track.length / speak).toFixed(1), short: +(short / track.length).toFixed(2), cost: +(cost(G, 0, N) / N.length).toFixed(3) };
}
return { gauge, simulate, needs, tune, report };
})();
