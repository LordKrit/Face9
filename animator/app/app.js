// The editor: opens voice lines, lets the models listen, edits the tracks, plays them on the character, writes .lip and .dir.
'use strict';
const $ = q => document.querySelector(q), el = (t, a = {}, ...c) => { const e = document.createElement(t); for (const k in a) if (k.startsWith('on')) e.addEventListener(k.slice(2), a[k]); else if (k === 'html') e.innerHTML = a[k]; else if (k in e && k !== 'list') e[k] = a[k]; else e.setAttribute(k, a[k]); e.append(...c.filter(x => x !== null && x !== undefined)); return e; };
const clamp = F9.clamp, r3 = v => Math.round(v * 1000) / 1000, wait = ms => new Promise(r => setTimeout(r, ms));
const EMPTY = () => ({ mouth: [], expr: [], layer: [], head: [], eyes: [], blink: [] });
const A = { name: '', sound: null, pcm: null, rate: 44100, x16: null, an: null, dur: 0, text: '', note: '', heard: [], words: [], phrases: [], track: EMPTY(), who: null, seed: 1, strength: 1, to: 'player', listener: 18, plan: null, dirty: false };
const V = { t: 0, playing: false, from: 0, to: 6, sel: new Set(), ch: null, actor: null, line: null, snaps: [], curve: null, simT: -1, hover: null, busy: 0 };
let stage, ac = null, gain, node = null, startAt = 0;

// ---- messages -------------------------------------------------------------------------------------------------------------------------
let toastT;
function say(t, bad) { const e = $('#toast'); e.textContent = t; e.className = bad ? 'bad' : ''; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => e.hidden = true, bad ? 8000 : 3500); }
function busy(t, p) { const e = $('#busy'); if (t === null) { e.hidden = true; return; } e.hidden = false; e.querySelector('span').textContent = t; e.querySelector('i').style.setProperty('--p', Math.round((p ?? .15) * 100) + '%'); }
async function work(f) { if (V.busy) return; V.busy++; try { return await f(); } catch (e) { console.error(e); say(e.message || String(e), true); } finally { V.busy--; busy(null); } }
function modal(...c) { const m = $('#modal'); m.replaceChildren(el('div', { className: 'box' }, ...c)); m.hidden = false; const f = m.querySelector('input,textarea,button.main'); if (f) f.focus(); }
const shut = () => { $('#modal').hidden = true; $('#modal').replaceChildren(); };
$('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') shut(); });

// ---- undo --------------------------------------------------------------------------------------------------------------------------------
const past = [], future = []; const pack = () => JSON.stringify({ text: A.text, words: A.words, track: A.track, plan: A.plan, he: A.he });
let lastPack = pack();
function commit() { const p = pack(); if (p === lastPack) return; past.push(lastPack); if (past.length > 200) past.shift(); future.length = 0; lastPack = p; A.dirty = true; buttons(); }
function restore(p) { const o = JSON.parse(p); Object.assign(A, o); lastPack = p; $('#script').value = A.text; V.sel.clear(); A.phrases = []; regroup(); changed(false); inspect(); buttons(); }
function undo() { if (past.length) { future.push(lastPack); restore(past.pop()); } } function redo() { if (future.length) { past.push(lastPack); restore(future.pop()); } }
function buttons() { $('#bUndo').disabled = !past.length; $('#bRedo').disabled = !future.length; for (const i of ['#bSave', '#bExport', '#bVideo', '#bAuto', '#bTake', '#bPlay', '#bStart']) $(i).disabled = !A.pcm; }

// ---- the files the game reads ----------------------------------------------------------------------------------------------------------------
const f3 = v => v.toFixed(3), sh = v => String(Math.round(v * 100) / 100), msOf = (sec, w) => Math.max(20, Math.round(sec * 1000 / Math.max(.05, w)));
function lineEnd() { const T = A.track; let e = T.mouth.length ? T.mouth[T.mouth.length - 1].t : 0; for (const k of ['expr', 'layer', 'eyes']) for (const o of T[k]) e = Math.max(e, o.end); for (const o of T.head) e = Math.max(e, o.t + o.ms / 1000); return Math.min(e, Math.max(A.dur, .1)); }
function lipText() {
	const T = A.track, l = [], m = [...T.mouth]; if (!m.length) m.push({ t: 0, shape: 'X' }); const end = lineEnd(); if (end > m[m.length - 1].t + .3) m.push({ t: end, shape: 'X' });
	for (const k of m) l.push(f3(k.t) + '\t' + k.shape);
	T.expr.forEach((c, i) => { l.push(`e ${f3(c.t)} ${c.pose} ${sh(c.w)} ${msOf(c.in, c.w)}`); const n = T.expr[i + 1]; if (!n || n.t > c.end + .03) l.push(`e ${f3(c.end)} none 1 ${msOf(c.out, c.w)}`); });
	return l.join('\n') + '\n';
}
function dirText() {
	const T = A.track, l = []; let n = 0; const put = (t, s, first) => l.push([t, first ? 0 : 1, n++, s]);
	T.layer.forEach((c, i) => { put(c.t, `l ${f3(c.t)} ${c.pose} ${sh(c.w)} ${msOf(c.in, c.w)}`); const x = T.layer[i + 1]; if (!x || x.t > c.end + .03) put(c.end, `l ${f3(c.end)} none 0 ${msOf(c.out, c.w)}`, true); });
	for (const h of T.head) put(h.t, `h ${f3(h.t)} ${sh(h.p)} ${sh(h.y)} ${sh(h.r)} ${Math.round(h.ms)}`);
	T.eyes.forEach((c, i) => { const x = T.eyes[i + 1], on = x && x.t <= c.end + .03; if (c.who) { put(c.t, `k ${f3(c.t)} ${c.who} ${Math.round(c.ms || 600)}`); if (!on || !x.who) put(c.end, `k ${f3(c.end)} off`, true); } else { put(c.t, `g ${f3(c.t)} ${sh(c.p)} ${sh(c.y)}`); if (!on || x.who) put(c.end, `g ${f3(c.end)} off`, true); } });
	for (const b of T.blink) put(b.t, `b ${f3(b.t)}`);
	if (!l.length) return '';
	l.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
	return '# Face9 Animator: l time pose weight ms (brows, eyes) | h time pitch yaw roll ms (head) | g time pitch yaw (gaze) | k time who ms (looks at) | b time (blink)\n' + l.map(x => x[3]).join('\n') + '\n';
}
function readLine(lip, dir) { // the files back into tracks
	const T = EMPTY(), p = F9.parseLine(lip, dir); if (!p) return T;
	for (const k of p.lip) { const s = F9.SHAPES[k.shape], l = T.mouth[T.mouth.length - 1]; if (!l || l.shape !== s) T.mouth.push({ t: k.ms / 1000, shape: s, hand: true }); }
	const clips = (list, get) => { const o = []; let c = null; for (const x of list) { const { t, pose, w, ms } = get(x), off = !pose || pose === 'none' || pose === 'off' || w <= 0; if (c) { c.end = Math.max(c.t + .05, t); if (off) c.out = Math.max(.05, ms * c.w / 1000); c = null; } if (!off) o.push(c = { t, end: A.dur, pose, w: Math.min(1.5, w), in: Math.max(.05, ms * w / 1000), out: .4, hand: true }); } return o; };
	T.expr = clips(p.expressions, e => ({ t: e.ms / 1000, pose: e.pose, w: e.weight, ms: e.blend }));
	T.layer = clips(p.directions.filter(d => d.kind === 'l'), d => ({ t: d.ms / 1000, pose: d.words[0], w: F9.num(d.words[1], .6), ms: F9.num(d.words[2], 300) }));
	let c = null;
	for (const d of p.directions) {
		const t = d.ms / 1000, w = d.words, off = w[0] === 'off' || w[0] === 'none';
		if (d.kind === 'h') T.head.push({ t, p: F9.num(w[0]), y: F9.num(w[1]), r: F9.num(w[2]), ms: F9.num(w[3], 600), hand: true });
		else if (d.kind === 'b') T.blink.push({ t, hand: true });
		else if (d.kind === 'g' || d.kind === 'k') { if (c) { c.end = Math.max(c.t + .05, t); c = null; } if (!off) T.eyes.push(c = d.kind === 'g' ? { t, end: A.dur, p: F9.num(w[0]), y: F9.num(w[1]), hand: true } : { t, end: A.dur, who: w[0], ms: F9.num(w[1], 600), hand: true }); }
	}
	return T;
}

// ---- the preview: the runtime of the game runs over the line ---------------------------------------------------------------------------------
const STEP = 1 / 60;
function newActor() {
	const c = V.ch; if (!c || !c.def) return null;
	return new F9.Actor(c.def, c.profile, { has: c.has, eyeballs: c.eyeballs, seed: 7, idle: $('#idle').checked, listener: [A.listener, 0, 70] });
}
function changed(keep = true) { // something in the tracks is new
	V.actor = newActor(); V.line = F9.parseLine(lipText(), dirText()); V.snaps = []; V.curve = null; V.simT = -1;
	if (V.actor && A.pcm) {
		const a = V.actor, n = Math.ceil(A.dur / STEP) + 1, jaw = new Float32Array(n), yaw = new Float32Array(n);
		for (let i = 0; i < 100; i++) a.step(STEP);
		a.start(V.line);
		for (let i = 0; i < n; i++) { if (i % 60 === 0) V.snaps.push(a.save()); a.step(STEP); let o = 0; for (let k = 0; k < 9; k++) o += a.st.jaw[k] * F9.OPEN[k]; jaw[i] = o; yaw[i] = a.st.headNow[1]; }
		V.curve = { jaw, yaw };
	} else if (V.actor) for (let i = 0; i < 60; i++) V.actor.step(STEP);
	draw(); if (keep) buttons();
}
function simulate(t) { // the face at that time of the line
	const a = V.actor; if (!a) return;
	if (!V.snaps.length) { a.step(STEP); return; }
	const want = Math.round(t / STEP);
	if (V.simT < 0 || want < V.simT || want - V.simT > 90) { const k = clamp(Math.floor(want / 60), 0, V.snaps.length - 1); a.load(V.snaps[k]); V.simT = k * 60; }
	if (V.simT === want && !V.fresh) return;
	while (V.simT < want) { a.step(STEP); V.simT++; }
	V.fresh = false;
}
function frame(now) {
	requestAnimationFrame(frame);
	if (V.playing) {
		V.t = playTime();
		if (V.t >= A.dur + .9 || (V.loopEnd && V.t >= V.loopEnd)) { if ($('#loop').checked) play(V.loopStart || 0); else { stop(); V.t = Math.min(V.t, A.dur); } }
		const w = V.to - V.from; if (V.t > V.to - w * .06 || V.t < V.from) { V.from = clamp(V.t - w * .06, 0, Math.max(0, A.dur + 1 - w)); V.to = V.from + w; }
		draw();
	}
	if (!stage || !V.ch) return;
	const cv = stage.canvas, d = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
	if (!w || !h) return;
	if (V.hover && V.actorStill) stage.draw(V.actorStill, { back: V.back }); else { if (A.pcm) simulate(V.t); else if (V.actor) { V.actor.step(Math.min(.05, (now - (V.last || now)) / 1000)); } stage.draw(V.actor, { back: V.back }); }
	V.last = now; $('#clock').textContent = V.t.toFixed(3) + (A.pcm ? ' / ' + A.dur.toFixed(1) : '');
	snapSome();
}

// ---- sound ---------------------------------------------------------------------------------------------------------------------------------------
function audio() { if (!ac) { ac = new AudioContext(); gain = ac.createGain(); gain.connect(ac.destination); gain.gain.value = +$('#vol').value; } if (ac.state === 'suspended') ac.resume(); return ac; }
const speed = () => +$('#speed').value;
function playTime() { const lag = (ac.outputLatency || ac.baseLatency || 0); return Math.max(V.t0, V.t0 + (ac.currentTime - startAt - lag) * speed()); }
function play(from = V.t) {
	if (!A.pcm) return; const c = audio(); stopNode(); if (from >= A.dur - .02) from = 0;
	const b = c.createBuffer(1, A.pcm.length, A.rate); b.copyToChannel(A.pcm, 0); node = c.createBufferSource(); node.buffer = b; node.playbackRate.value = speed(); node.connect(gain); startAt = c.currentTime + .03; node.start(startAt, from);
	V.t0 = from; V.t = from; V.playing = true; V.simT = -1; $('#bPlay').textContent = 'Stop';
}
function stopNode() { if (node) { try { node.stop(); } catch (e) { } node.disconnect(); node = null; } }
function stop() { stopNode(); V.playing = false; $('#bPlay').textContent = 'Play'; draw(); }
function seek(t) { t = clamp(t, 0, A.dur || 0); if (V.playing) play(t); else { V.t = t; V.simT = -1; draw(); } }
let scrubNode = 0; function scrubSound(t) { if (!A.pcm || V.playing || performance.now() - scrubNode < 70) return; scrubNode = performance.now(); const c = audio(), n = Math.min(A.pcm.length - (t * A.rate | 0), A.rate * .07 | 0); if (n < 300) return; const b = c.createBuffer(1, n, A.rate), x = b.getChannelData(0), s = t * A.rate | 0; for (let i = 0; i < n; i++) x[i] = A.pcm[s + i] * Math.min(1, i / 200, (n - i) / 200); const q = c.createBufferSource(); q.buffer = b; q.connect(gain); q.start(); }

function readWav(buf) { // 8, 16, 24, 32 bit; anything else goes to the browser
	const d = new DataView(buf); if (buf.byteLength < 44 || d.getUint32(0) !== 0x52494646) return null; let p = 12, f = null;
	while (p + 8 <= buf.byteLength) {
		const id = d.getUint32(p), n = d.getUint32(p + 4, true); p += 8;
		if (id === 0x666d7420) f = { kind: d.getUint16(p, true), ch: d.getUint16(p + 2, true), rate: d.getUint32(p + 4, true), bits: d.getUint16(p + 14, true) };
		else if (id === 0x64617461 && f) {
			const by = f.bits >> 3, k = Math.floor(Math.min(n, buf.byteLength - p) / by / f.ch), o = new Float32Array(k); if (![1, 3, 0xfffe].includes(f.kind) || ![1, 2, 3, 4].includes(by)) return null;
			for (let i = 0; i < k; i++) { let s = 0; for (let c = 0; c < f.ch; c++) { const q = p + (i * f.ch + c) * by; s += by === 1 ? (d.getUint8(q) - 128) / 128 : by === 2 ? d.getInt16(q, true) / 32768 : by === 3 ? ((d.getUint8(q) | d.getUint8(q + 1) << 8 | d.getInt8(q + 2) << 16) / 8388608) : f.kind === 3 ? d.getFloat32(q, true) : d.getInt32(q, true) / 2147483648; } o[i] = s / f.ch; }
			return { pcm: o, rate: f.rate };
		}
		p += n + (n & 1);
	}
	return null;
}
async function decode(buf, name) {
	const h = new Uint8Array(buf, 0, 3), mp3 = /\.mp3$/i.test(name) || (h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33);
	const w = readWav(buf); if (w && w.pcm.length) return w;
	if (mp3) { const r = await api('mp3', { body: buf }), x = new Int16Array(await r.arrayBuffer()); return { pcm: Float32Array.from(x, v => v / 32768), rate: +r.headers.get('X-Rate') }; }
	try { const o = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf.slice(0)), m = new Float32Array(o.length); for (let c = 0; c < o.numberOfChannels; c++) { const x = o.getChannelData(c); for (let i = 0; i < m.length; i++) m[i] += x[i] / o.numberOfChannels; } return { pcm: m, rate: o.sampleRate }; } catch (e) { throw new Error('“' + name + '” can\'t be read as sound.'); }
}
function wavOf(x, rate) { const p = Speech.pcm16(x), b = new ArrayBuffer(44 + p.length * 2), d = new DataView(b), s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0))); s(0, 'RIFF'); d.setUint32(4, 36 + p.length * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, p.length * 2, true); new Int16Array(b, 44).set(p); return b; }
const cleanName = n => n.replace(/['\u2019]/g, '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').normalize('NFD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'line';

async function openSound(buf, name, source, old) { // old: { lip, dir } to edit instead of animating anew
	stop(); busy('Reading the voice line', .05); const { pcm, rate } = await decode(buf, name);
	if (pcm.length / rate > 900) throw new Error('That recording is longer than 15 minutes. Cut it into lines first.');
	Object.assign(A, { name: cleanName(name), sound: source, pcm, rate, dur: pcm.length / rate, x16: Speech.resample(pcm, rate, 16000), text: '', heard: [], words: [], phrases: [], track: EMPTY(), plan: null, seed: 1, voices: [], takes: [], he: 0, said: [], hear: null });
	A.an = Speech.analyse(A.x16); V.t = 0; V.from = 0; V.to = Math.max(1.5, Math.min(A.dur + .3, 14)); V.sel.clear(); past.length = future.length = 0; $('#script').value = ''; $('#hint').textContent = ''; peaks(); title();
	if (old) { A.track = readLine(old.lip, old.dir); changed(); }
	await listen(); if (old) { await fit(); regroup(); A.dirty = false; } else await animate();
	lastPack = pack(); past.length = 0; buttons(); inspect(); draw();
}
function title() { $('#lineName').textContent = A.pcm ? A.name : 'No voice line yet'; $('#lineInfo').textContent = A.pcm ? A.dur.toFixed(1) + ' s' + (A.dirty ? ', not saved' : '') : ''; document.title = (A.pcm ? A.name + ' – ' : '') + 'Face9 Animator'; }

// ---- AI: listening, fitting, acting ------------------------------------------------------------------------------------------------------------------
async function listen() {
	busy('Listening', .1);
	try { const h = await Speech.hear(A.x16, A.an, (t, p) => busy(t, .1 + p * .5)); A.heard = h.words; A.text = h.text; } catch (e) { A.heard = []; say('The words can\'t be heard by themselves (' + e.message + '). Type them on the right.', true); }
	$('#script').value = A.text;
}
let ownWords = {};
async function fit() { // the text on the recording
	const s = Speech.parseScript(A.text); A.dirs = s.dirs;
	if (!s.words.length) { A.words = []; return; }
	A.words = await Speech.align(A.x16, A.an, s.words, A.heard, ownWords, (t, p) => busy(t, .6 + p * .3)); await whoSpeaks();
}
// ---- AI: who speaks, and what is no part of the scene -------------------------------------------------------------------------------------------------------
const mine = w => !w.off && (w.voice || 0) === (A.he || 0);
async function whoSpeaks() {
	const was = (A.said || []); for (const w of A.words) { w.voice = 0; delete w.off; } A.voices = [];
	try { busy('Telling the voices apart', .9); A.voices = await Brain.voices(A.x16, A.words); } catch (e) { console.error(e); }
	busy('Reading what he says', .92); const ps = Acting.phrases(A.words, A.an); try { await Brain.read(ps); A.takes = Brain.ready ? Brain.takes(A.words, ps) : []; } catch (e) { console.error(e); A.takes = []; }
	const session = A.takes.filter(t => t.of > 1).length > 2; if (session) for (const t of A.takes) if (t.studio) for (const p of t.phrases) for (const w of p.words) w.off = true;
	pickHe(); for (const [a, b, set] of was) for (const w of A.words) if ((w.s + w.e) / 2 > a && (w.s + w.e) / 2 < b) put(w, set); // (what was set by hand stays)
}
const put = (w, set) => { if (set === 'off') w.off = true; else { delete w.off; w.voice = set === 'he' ? A.he || 0 : (A.he || 0) ? 0 : 1; } };
function pickHe() { A.he = 0; A.heSure = true; if (A.voices && A.voices.length > 1) { const r = Brain.whichIsHe(A.voices, A.words, V.ch && V.ch.who, V.ch && options.voices && options.voices[V.ch.who.model]); A.he = r.voice; A.heSure = r.sure; } }
function learnVoice() { const v = A.voices && A.voices[A.he || 0]; if (!v || !V.ch || v.d < 4) return; options.voices = options.voices || {}; const k = V.ch.who.model, o = options.voices[k]; options.voices[k] = o ? v.v.map((x, i) => Math.round((.5 * x + .5 * o[i]) * 1e4) / 1e4) : v.v; saveOptions(); }
function spoken() { // phrases of everybody, each with what it means; his own loudness and melody count
	A.hear = Speech.only(A.an, A.words.filter(mine).map(w => [w.s, w.e])); const ps = Acting.phrases(A.words, A.hear); ps.he = A.he || 0; return ps;
}
function regroup() { const go = () => { A.phrases = A.words.length ? spoken() : []; if (Brain.ready) Brain.read(A.phrases); Acting.feel(A.phrases, styleNow()); feelings(); }; go(); }
const styleNow = () => V.ch ? Styles.of(V.ch.who) : Styles.made({ id: 'x', title: '', model: '', cls: '', team: '' });
const handMade = row => A.track[row].filter(o => o.hand);
function mouthRow() { const st = styleNow(), pr = V.ch ? V.ch.profile : Game.profiles.default, his = A.words.filter(mine); if (!A.words.length) return Acting.mouthByLoudness(A.an, st); const an = A.hear || A.an, m = Acting.mouth(his, an, pr, st); if (!V.ch || !V.ch.def) return m; try { return Lips.tune(m, his, an, pr, st, Lips.gauge(V.ch)); } catch (e) { console.error(e); return m; } }
function merge(row, made) { // what was changed by hand stays
	const hand = handMade(row); if (!hand.length) return made; const len = o => o.end !== undefined ? [o.t, o.end] : [o.t - (row === 'mouth' ? .05 : .35), o.t + (row === 'mouth' ? .05 : .35)], h = hand.map(len);
	return [...made.filter(o => { const [a, b] = len(o); return !h.some(([c, d]) => a < d && b > c); }), ...hand].sort((a, b) => a.t - b.t);
}
async function animate(opt = {}) {
	if (!A.pcm) return; const text = $('#script').value.trim(); A.text = text; A.note = $('#note').value; A.strength = +$('#strength').value; A.to = $('#to').value.trim().replace(/\s+/g, '_');
	if (!opt.keepFit) await fit(); else A.dirs = Speech.parseScript(A.text).dirs;
	A.phrases = A.words.length ? spoken() : []; await Brain.read(A.phrases); const st = styleNow(); Acting.feel(A.phrases, st);
	if (!V.ch || !V.ch.def) { A.track.mouth = merge('mouth', mouthRow()); done(); return; }
	if (opt.newPlan !== false && !opt.keepPlan) { A.plan = null; if ($('#director').value === 'lm') { try { busy('The AI director reads the line', .92); A.plan = await askModel(); } catch (e) { say(e.message + ' The built-in director took over.', true); } } }
	const T = Acting.direct({ ps: A.phrases, def: V.ch.def, style: st, an: A.hear || A.an, seed: A.seed, plan: A.plan, strength: A.strength });
	if (A.to && A.words.length) { // he looks at whom he speaks to, but for the moments he looks away
		const o = []; let t = Math.max(0, A.phrases[0].s - .5); const end = Math.min(A.dur, A.phrases[A.phrases.length - 1].e + .6); for (const e of [...T.eyes, { t: end, end }]) { if (e.t - t > .12) o.push({ t: r3(t), end: r3(e.t), who: A.to, ms: 650 }); if (e.t < end) o.push(e); t = Math.max(t, e.end); } T.eyes = o;
	}
	A.track.mouth = merge('mouth', mouthRow()); for (const r of ['expr', 'layer', 'head', 'eyes', 'blink']) A.track[r] = opt.fresh ? T[r] : merge(r, T[r]);
	const bad = Acting.applyDirections(A.track, A.words, A.dirs || [], V.ch.def, A.dur); if (bad.length) say('Not understood: (' + bad.join('), (') + ')', true);
	done();
}
function done() { V.sel.clear(); changed(); commit(); feelings(); inspect(); title(); draw(); }
function feelings() {
	const box = $('#feelings'); box.replaceChildren(...A.phrases.map((p, i) => { const other = p.voice !== (A.phrases.he ?? p.voice); return el('button', { className: p.off ? 'off' : other ? 'other' : '', textContent: p.off ? 'studio' : other ? 'listens' : Acting.SAID[p.shown || p.feel], title: p.text + (p.off ? '\nTalk between the takes: he does not move' : other ? '\nThe other one says this' : '\nClick for another feeling'), onclick: e => { seek(p.s - .05); pickFeeling(i, e.target); } }); }));
	const v = $('#voices'), n = (A.voices || []).length, t = (A.takes || []).filter(q => q.of > 1), lines = t.filter(q => q.take === 1).length; v.replaceChildren(); v.hidden = n < 2 && lines < 3;
	if (n > 1) v.append(el('div', { className: 'row' }, el('span', { className: 'mini', textContent: n + ' voices. ' + (V.ch ? V.ch.who.title : 'He') + ' is:' }), ...A.voices.map((q, i) => el('button', { className: i === A.he ? 'main' : '', textContent: ['first', 'second', 'third', 'fourth', 'fifth'][i] || String(i + 1), title: Math.round(q.d) + ' seconds. Click: this is he, the others are listened to', onclick: () => work(async () => { A.he = i; A.heSure = true; A.plan = null; for (const w of A.words) if (w.off && !A.takes.some(t => t.studio && t.s <= w.s && t.e >= w.e)) delete w.off; learnVoice(); const a = A.phrases.find(p => p.voice === i); if (a) seek(a.s - .05); await animate({ keepFit: true, fresh: false }); }) })), A.heSure ? null : el('span', { className: 'mini warn', textContent: 'a guess' })));
	if (lines > 2) v.append(el('div', { className: 'row' }, el('span', { className: 'mini grow', textContent: lines + ' lines said more than once' }), el('button', { textContent: 'Takes', title: 'Choose the takes to keep, or make a line of each', onclick: takesDialog })));
}
// a recording session: keep the good takes, or make every line a project of its own
function takesDialog() {
	const on = new Set(), rows = A.takes.map((q, i) => { const c = el('input', { type: 'checkbox', onchange: e => { e.target.checked ? on.add(i) : on.delete(i); count(); } }); return { c, q, i, row: el('div', { className: 'take' + (q.studio ? ' studio' : '') + (q.take === 1 ? ' head' : '') }, c, el('button', { className: 'ic', textContent: '\u25b6', title: 'Listen', onclick: () => { play(Math.max(0, q.s - .1)); clearTimeout(takesDialog.t); takesDialog.t = setTimeout(stop, (q.e - q.s + .35) * 1000 / speed()); } }), el('span', { className: 'when', textContent: Math.floor(q.s / 60) + ':' + String(Math.floor(q.s % 60)).padStart(2, '0') }), el('span', { className: 'what', textContent: q.text, title: q.text }), el('span', { className: 'mini', textContent: q.studio ? 'studio talk' : q.of > 1 ? 'take ' + q.take + ' of ' + q.of : '' })) }; });
	const set = f => { on.clear(); for (const r of rows) { r.c.checked = !r.q.studio && (V.ch ? r.q.voice === (A.he || 0) : true) && f(r.q); if (r.c.checked) on.add(r.i); } count(); }, info = el('span', { className: 'mini grow' }), count = () => { const s = [...on].reduce((n, i) => n + A.takes[i].e - A.takes[i].s, 0); info.textContent = on.size + ' chosen, ' + Math.round(s) + ' seconds'; one.disabled = each.disabled = !on.size; };
	const parts = () => [...on].sort((a, b) => a - b).map(i => A.takes[i]), one = el('button', { className: 'main', textContent: 'Keep only these', title: 'One shorter recording of the chosen takes, animated anew', onclick: () => { const p = parts(); shut(); stop(); work(() => keepTakes(p, A.name + '_cut')); } }), each = el('button', { textContent: 'Each as its own line', title: 'Saves one project for each chosen take', onclick: () => { const p = parts(); shut(); stop(); work(() => eachTake(p)); } });
	modal(el('h1', { textContent: 'Takes' }), el('div', { className: 'row' }, el('button', { textContent: 'Last takes', onclick: () => set(q => q.take === q.of) }), el('button', { textContent: 'First takes', onclick: () => set(q => q.take === 1) }), el('button', { textContent: 'All', onclick: () => set(() => true) }), el('button', { textContent: 'None', onclick: () => set(() => false) })), el('div', { className: 'takes' }, ...rows.map(r => r.row)), el('div', { className: 'end' }, info, el('button', { textContent: 'Cancel', onclick: () => { stop(); shut(); } }), each, one)); set(q => q.take === q.of);
}
function cutSound(parts) { // with a breath of room before and after each
	const R = A.rate, P = parts.map(q => { const i = A.takes.indexOf(q), a = A.takes[i - 1], b = A.takes[i + 1]; return [Math.max(0, q.s - Math.min(.3, a ? (q.s - a.e) / 2 : .3)), Math.min(A.dur, q.e + Math.min(.55, b ? (b.s - q.e) / 2 : .55))].map(t => Math.round(t * R)); }), o = new Float32Array(P.reduce((n, [a, b]) => n + b - a, 0)), f = Math.round(R * .012); let at = 0;
	for (const [a, b] of P) { o.set(A.pcm.subarray(a, b), at); for (let i = 0; i < f; i++) { o[at + i] *= i / f; o[at + b - a - 1 - i] *= i / f; } at += b - a; } return o;
}
async function keepTakes(parts, name) { const x = cutSound(parts), r = A.rate; if (A.dirty) await save(); await openSound(wavOf(x, r), name + '.wav', { kind: 'own', file: name + '.wav' }); A.dirty = true; title(); }
async function eachTake(parts) {
	if (A.dirty) await save(); const r = A.rate, base = A.name.slice(0, 20), cuts = parts.map(q => [cutSound([q]), q]), used = new Set();
	for (let i = 0; i < cuts.length; i++) { const [x, q] = cuts[i], words = q.text.replace(/['\u2019]/g, '').split(/[^A-Za-z]+/).filter(Boolean).slice(0, 2).join('_'); let n = cleanName(base + '_' + String(i + 1).padStart(2, '0') + '_' + words).slice(0, 32); while (used.has(n)) n = n.slice(0, 29) + '_' + used.size; used.add(n); await openSound(wavOf(x, r), n + '.wav', { kind: 'own', file: n + '.wav' }); await save(); busy('Line ' + (i + 1) + ' of ' + cuts.length, (i + 1) / cuts.length); }
	say(cuts.length + ' lines are saved under Projects.');
}
function pickFeeling(i, at) {
	const p = A.phrases[i], other = p.voice !== (A.phrases.he ?? p.voice), now = A.plan && A.plan[i] || {}, set = how => { A.said = (A.said || []).filter(([a, b]) => b <= p.s || a >= p.e); A.said.push([p.s - .01, p.e + .01, how]); for (const w of p.words) put(w, how); A.plan = null; shut(); work(() => animate({ keepFit: true })); }; const amount = el('input', { type: 'range', min: .1, max: 1, step: .05, value: now.amount ?? p.amount });
	modal(el('h1', { textContent: '“' + p.text + '”' }), el('p', { textContent: 'What does ' + (V.ch ? V.ch.who.title : 'he') + ' feel here?' }), el('div', { style: 'display:flex;flex-wrap:wrap;gap:5px' }, ...Object.keys(Acting.LOOK).map(f => el('button', { textContent: Acting.SAID[f], className: f === (p.shown || p.feel) ? 'main' : '', onclick: () => { if (!A.plan) A.plan = A.phrases.map(q => ({ feel: q.shown || q.feel, amount: q.shownAmount ?? q.amount })); A.plan[i] = { feel: f, amount: +amount.value }; shut(); work(() => animate({ keepFit: true, keepPlan: true })); } }))), el('label', { className: 'mini' }, 'How much ', amount), el('div', { className: 'row' }, el('span', { className: 'mini', textContent: 'Who says it?' }), el('button', { className: !p.off && !other ? 'main' : '', textContent: V.ch ? V.ch.who.title : 'He', onclick: () => set('he') }), el('button', { className: !p.off && other ? 'main' : '', textContent: 'The other one', onclick: () => set('other') }), el('button', { className: p.off ? 'main' : '', textContent: 'Nobody (studio talk)', onclick: () => set('off') })));
}
// a model on this computer, or any other one by copy and paste
async function askModel() {
	const text = Acting.prompt(A.phrases, V.ch.who.title, styleNow(), V.ch.def, A.note), host = options.lm || '127.0.0.1:1234';
	const model = $('#models').value; if (!model) throw new Error('No local AI model is running. Start the server in LM Studio (Developer, Start server) or Ollama.');
	const r = await (await api('model?path=/v1/chat/completions&host=' + E8(host), { body: JSON.stringify({ model, temperature: .7, messages: [{ role: 'user', content: text }], stream: false }) })).json();
	return Acting.readPlan(r.choices[0].message.content || '', A.phrases.length);
}
async function findModels() {
	const s = $('#models'); s.replaceChildren(); for (const h of [options.lm, '127.0.0.1:1234', '127.0.0.1:11434', '127.0.0.1:8080'].filter(Boolean)) { try { const l = (await (await api('model?path=/v1/models&host=' + h, { method: 'POST' })).json()).data.map(m => m.id).filter(m => !/embed/i.test(m)); if (l.length) { options.lm = h; s.replaceChildren(...l.map(m => el('option', { value: m, textContent: m }))); s.hidden = false; return true; } } catch (e) { } }
	s.replaceChildren(el('option', { value: '', textContent: 'none is running' })); s.hidden = false; return false;
}
function pasteDirector() {
	if (!A.phrases.length) return say('Open a voice line first.', true);
	const text = Acting.prompt(A.phrases, V.ch.who.title, styleNow(), V.ch.def, $('#note').value), a = el('textarea', { placeholder: 'Paste the answer here' });
	modal(el('h1', { textContent: 'Let any AI direct the line' }), el('p', { textContent: '1. Copy the brief and give it to Claude, ChatGPT or any other assistant.  2. Paste its answer below.' }), el('div', { className: 'row' }, el('button', { textContent: 'Copy the brief', onclick: async e => { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; } })), a,
		el('div', { className: 'end' }, el('button', { textContent: 'Cancel', onclick: shut }), el('button', { className: 'main', textContent: 'Use it', onclick: () => { try { A.plan = Acting.readPlan(a.value, A.phrases.length); } catch (e) { return say(e.message + ' Paste the whole answer.', true); } shut(); work(() => animate({ keepFit: true, keepPlan: true, fresh: true })); } })));
}

// ---- the cast ---------------------------------------------------------------------------------------------------------------------------------------------
let castFilter = 'all', options = {};
function cast() {
	const q = $('#search').value.toLowerCase().split(/\s+/).filter(Boolean), l = Game.npcs.filter(n => (castFilter === 'all' || (castFilter === 'own' ? n.own : n.npc)) && q.every(w => (n.title + ' ' + n.id + ' ' + n.model).toLowerCase().includes(w)));
	const box = $('#cast'), show = l.slice(0, 400); box.replaceChildren(...show.map(n => el('div', { className: V.ch && V.ch.who === n ? 'on' : '', title: n.id + '  (' + n.model + ')', onclick: () => work(() => choose(n)) }, el('em', { className: n.own ? 'own' : '' }), el('b', { textContent: n.title }), el('i', { textContent: n.id === n.title ? n.model : n.id }))));
	$('#castInfo').textContent = l.length + (l.length === 1 ? ' character' : ' characters') + (l.length > 400 ? ', the first 400 are shown' : '');
}
async function choose(n) {
	busy('Loading ' + n.title, .4); const ch = await loadCharacter(n); ch.arms = 'lhumerus' in ch.sk.index; await stage.show(ch); V.ch = ch; options.who = n.id; saveOptions();
	$('#whoName').textContent = n.title; $('#poseName').textContent = ch.def ? (ch.own ? 'Own Face9 rig' : 'Standard Face9 face') + ', ' + Object.keys(ch.def.poses).length + ' poses' : 'No face to move: only the head';
	V.actorStill = ch.def ? new F9.Actor(ch.def, ch.profile, { has: ch.has, eyeballs: ch.eyeballs }) : null; V.actor = newActor(); cast(); styleTab(); poseGrid(); if (A.pcm) { A.plan = null; if (A.words.length) pickHe(); await animate({ keepFit: true }); } else changed(); inspect();
}
const saveOptions = () => api('own?name=options.json', { body: JSON.stringify(options) }).catch(() => { });

// ---- how he acts ---------------------------------------------------------------------------------------------------------------------------------------------
function styleTab() {
	const box = $('#tab-style'); if (!V.ch) { box.replaceChildren(el('p', { textContent: 'Choose a character first.' })); return; }
	const who = V.ch.who, s = Styles.of(who), re = () => { clearTimeout(re.t); re.t = setTimeout(() => { if (A.pcm) work(() => animate({ keepFit: true, keepPlan: true })); }, 260); }, keep = async () => { await Styles.set(who, s); info.textContent = 'Your own profile'; back.disabled = false; re(); };
	const slide = (name, get, set, lo, hi, st = .05) => { const o = el('output', { textContent: (+get()).toFixed(2) }), r = el('input', { type: 'range', min: lo, max: hi, step: st, value: get() }); r.oninput = () => { o.textContent = (+r.value).toFixed(2); set(+r.value); }; r.onchange = keep; return el('label', { className: 'sl' }, name, r, o); }, one = (n, k, lo, hi, st) => slide(n, () => s[k], v => s[k] = v, lo, hi, st);
	const info = el('span', { textContent: s.by === 'own' ? 'Your own profile' : s.by === 'film' ? s.name : 'Type: ' + s.name }), back = el('button', { textContent: 'Reset', disabled: s.by !== 'own', onclick: async () => { await Styles.clear(who); styleTab(); re(); } });
	const about = el('textarea', { value: s.about || '', onchange: () => { s.about = about.value; keep(); } }), pr = V.ch.profile;
	box.replaceChildren(el('h2', { style: 'margin-top:0' }, info, back), about,
		one('Expression', 'intensity', .2, 1.8), one('Stillness', 'still', 0, 1), one('Mouth opening', 'jaw', .4, 1.6), one('Articulation', 'crisp', .4, 1.4), one('Blinking', 'blink', .1, 1.6), one('Chin down', 'chin', -8, 8, .5), one('Head tilt', 'tilt', -8, 8, .5),
		el('h2', {}, 'Tends to'), ...Acting.FEELS.map(f => slide(Acting.SAID[f], () => s.bias[f] ?? 0, v => s.bias[f] = v, -.6, 1)),
		el('h2', {}, 'Listener stands'), (() => { const o = el('output', { textContent: A.listener + '°' }), r = el('input', { type: 'range', min: -60, max: 60, step: 1, value: A.listener }); r.oninput = () => { A.listener = +r.value; o.textContent = r.value + '°'; changed(); }; return el('label', { className: 'sl', title: 'Only for the preview: in the game he looks at whoever is there' }, 'To his side', r, o); })(),
		el('p', { textContent: 'Face9\'s own movement for him (profiles.txt) stays as it is: ' + (pr === Game.profiles.default ? 'the default one' : who.model) + ', blinks every ' + pr.blink[0] + ' to ' + pr.blink[1] + ' s, head ' + (pr.visDynamics[0] > 0 ? 'alive' : 'left to the game') + '.' }));
}

// ---- poses -----------------------------------------------------------------------------------------------------------------------------------------------------
const GROUPS = [['Mouth shapes', 'A B C D E F G H X'], ['Smiles', 'close_smile warm_smile private_smile smile smile2 smile3 happy amused satisfied triumph restrained_grin polite_mask smile_fade laugh chuckle'], ['Sly', 'smirk faintsmirk knowing_smirk cocky dry_irony mocking temptation bait evilgrin cold_smile scheming'], ['Anger', 'frown displeased angry quiet_rage fury rage shout hate plag_scowl cold_warning menace dooku_anger dooku_stern'], ['Contempt', 'contempt disdain superiority sneer disgust disgusted'], ['Resolve', 'determined resolve resolve_quiet focus focused scrutiny alert'], ['Doubt and thought', 'suspicious suspicious2 suspicion guarded listen_hard listen_soft curious check_reaction disbelief thoughtful searching realization conceal avert held_breath'], ['Fear and sorrow', 'worried uneasy afraid fear afraid2 dread doublethefall false_sympathy sad quiet_loss grief'], ['Shock and pain', 'surprise surprised shock pain pained grimace wince'], ['Brows and eyes', 'eye_anger eye_wide eye_narrow eye_heavy eye_raise eye_intent eye_worry eye_smug eye_doubt eye_brow_l eye_brow_r eye_sneer eye_sneer_l eye_sneer_r brow_up brow_in browraise_l browraise_r lid_soft squint narrow emphasis forehead_lift forehead_knit eyesclosed eye_lid_l eye_lid_r wink_l wink_r cheek_release smile_breath']], NEVER = /^(blink|look_|lag_|side_|glance_|nasal_breath|accent$|ear_)/;
let thumbs = [], thumbFor = null;
function poseGrid() {
	const box = $('#poseList'), q = $('#poseSearch').value.toLowerCase(); thumbs = []; if (!V.ch || !V.ch.def) { box.replaceChildren(); return; }
	const all = Object.keys(V.ch.def.poses).filter(p => !NEVER.test(p)), used = new Set(), groups = GROUPS.map(([n, l]) => [n, l.split(' ').filter(p => all.includes(p) && !used.has(p) && used.add(p))]); const rest = all.filter(p => !used.has(p)); if (rest.length) groups.push([V.ch.who.title, rest]);
	if (!V.ch.thumbs) V.ch.thumbs = {};
	box.replaceChildren(...groups.flatMap(([n, l]) => { const s = l.filter(p => p.toLowerCase().includes(q) || n.toLowerCase().includes(q)); if (!s.length) return []; const layer = n === 'Brows and eyes', mouth = n === 'Mouth shapes'; return [el('h3', { textContent: n }), el('div', { className: 'grid' }, ...s.map(p => { const c = el('canvas', { width: 92, height: 92 }), b = el('button', { title: mouth ? 'Puts the shape at the playhead (key ' + p + ')' : 'Puts it at the playhead, or into the marked block', onpointerenter: () => hover(p), onpointerleave: () => hover(null), onclick: () => usePose(p, mouth ? 'mouth' : layer ? 'layer' : 'expr') }, c, el('span', { textContent: p.replace(/^eye_/, '').replace(/_/g, ' ') })); b.dataset.pose = p; if (V.ch.thumbs[p]) c.getContext('2d').putImageData(V.ch.thumbs[p], 0, 0); else thumbs.push([p, c]); return b; }))]; }));
	markPose();
}
function snapSome() { if (!thumbs.length || V.playing || !V.actorStill) return; const t = performance.now(); while (thumbs.length && performance.now() - t < 9) { const [p, c] = thumbs.shift(); V.actorStill.still([[p, 1]]); const i = V.ch.thumbs[p] = stage.snap(V.actorStill, 92); c.getContext('2d').putImageData(i, 0, 0); } if (V.hover) V.actorStill.still([[V.hover, 1]]); }
function hover(p) { V.hover = p; if (p && V.actorStill) V.actorStill.still([[p, 1]]); else V.simT = -1; }
function markPose() { const s = chosen(), p = s.length === 1 ? s[0].o.pose || s[0].o.shape : null; for (const b of document.querySelectorAll('#poseList button')) b.classList.toggle('on', b.dataset.pose === p); }
function usePose(p, row) {
	if (!A.pcm) return say('Open a voice line first.', true);
	const s = chosen().filter(x => x.row === row); if (s.length) { for (const x of s) { if (row === 'mouth') x.o.shape = p; else x.o.pose = p; x.o.hand = true; } done2(); return; }
	add(row, V.t, p);
}

// ---- the timeline -----------------------------------------------------------------------------------------------------------------------------------------------
const ROWS = [{ id: 'rule', h: 20, name: '' }, { id: 'wave', h: 56, name: 'Voice' }, { id: 'words', h: 22, name: 'Words' }, { id: 'phones', h: 17, name: 'Sounds' }, { id: 'mouth', h: 50, name: 'Mouth', c: '--mouth' }, { id: 'expr', h: 32, name: 'Expression', c: '--expr' }, { id: 'layer', h: 32, name: 'Brows and eyes', c: '--layer' }, { id: 'head', h: 34, name: 'Head', c: '--head' }, { id: 'eyes', h: 30, name: 'Looks at', c: '--eyes' }, { id: 'blink', h: 20, name: 'Blinks', c: '--blink' }];
const COL = {}; let tl, tx, rowsAt = [], wavePeaks = null, drag = null, drawAsked = false, box = null;
const X = t => (t - V.from) / (V.to - V.from) * tl.clientWidth, TT = x => V.from + x / tl.clientWidth * (V.to - V.from);
function layout() { const H = tl.clientHeight, sum = ROWS.reduce((a, r) => a + r.h, 0), k = Math.max(.72, H / sum); let y = 0; rowsAt = ROWS.map(r => { const h = r.id === 'rule' ? r.h : Math.round(r.h * k), o = { ...r, y, H: h }; y += h; return o; }); $('#labels').replaceChildren(...rowsAt.filter(r => r.name).map(r => el('div', { textContent: r.name, style: `top:${r.y}px;height:${r.H}px;${r.c ? '--c:var(' + r.c + ')' : ''}` }))); }
function peaks() { const n = Math.ceil(A.dur * 200), o = new Float32Array(n), s = A.pcm.length / n; let m = .01; for (let i = 0; i < n; i++) { let v = 0; for (let k = i * s | 0; k < (i + 1) * s && k < A.pcm.length; k++) { const a = Math.abs(A.pcm[k]); if (a > v) v = a; } o[i] = v; if (v > m) m = v; } for (let i = 0; i < n; i++) o[i] /= m; wavePeaks = o; }
function draw() { if (!drawAsked) { drawAsked = true; requestAnimationFrame(paint); } }
const isSel = (row, o) => V.sel.has(o), chosen = () => { const s = []; for (const row in A.track) for (const o of A.track[row]) if (V.sel.has(o)) s.push({ row, o }); return s; };
function paint() {
	drawAsked = false; const d = devicePixelRatio || 1, W = tl.clientWidth, H = tl.clientHeight; if (tl.width !== Math.round(W * d) || tl.height !== Math.round(H * d)) { tl.width = Math.round(W * d); tl.height = Math.round(H * d); layout(); }
	const c = tx; c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = '#141619'; c.fillRect(0, 0, W, H); c.font = '11.5px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif'; c.textBaseline = 'middle';
	const span = V.to - V.from, px = W / span, R = {}; for (const r of rowsAt) { R[r.id] = r; if (r.id !== 'rule') { c.fillStyle = '#23262a'; c.fillRect(0, r.y + r.H - 1, W, 1); } }
	const step = [.05, .1, .2, .5, 1, 2, 5, 10, 30].find(s => s * px > 58) || 60; c.fillStyle = '#73777a'; for (let t = Math.floor(V.from / step) * step; t < V.to; t += step) { const x = X(t); c.fillStyle = '#1c1f22'; c.fillRect(x, 20, 1, H); c.fillStyle = '#73777a'; c.fillRect(x, 14, 1, 6); c.fillText(+(t.toFixed(2)) + '', x + 4, 9); }
	if (!A.pcm) return;
	if (A.dur < V.to) { c.fillStyle = '#0d0f11'; c.fillRect(X(A.dur), 20, W, H); }
	// phrases as soft bands behind everything
	A.phrases.forEach((p, i) => { c.fillStyle = i % 2 ? '#ffffff09' : '#ffffff05'; c.fillRect(X(p.s), 20, (p.e - p.s) * px, H); });
	{ const r = R.wave, m = r.y + r.H / 2, n = wavePeaks.length; c.fillStyle = '#a7a59c'; for (let x = 0; x < W; x++) { const a = Math.max(0, TT(x) * 200 | 0), b = Math.min(n, Math.max(a + 1, TT(x + 1) * 200 | 0)); let v = 0; for (let i = a; i < b; i++) if (wavePeaks[i] > v) v = wavePeaks[i]; const h = Math.max(.5, v * (r.H / 2 - 3)); c.fillRect(x, m - h, 1, h * 2); } }
	const clipText = (t, x, w, y, col) => { if (w < 9) return; c.save(); c.beginPath(); c.rect(x, y - 14, w, 28); c.clip(); c.fillStyle = col; c.fillText(t, Math.max(x + 4, x < 0 ? 4 : 0), y); c.restore(); };
	for (const w of A.words) { if (w.e < V.from || w.s > V.to) continue; const r = R.words, x = X(w.s), l = (w.e - w.s) * px; c.fillStyle = !mine(w) ? '#212428' : w.rough ? '#4d3f33' : '#33383e'; c.fillRect(x + .5, r.y + 2, Math.max(1, l - 1), r.H - 5); clipText(w.w, x, l, r.y + r.H / 2, mine(w) ? '#e6e3dc' : '#8b8d90'); if (w.ph) for (const p of w.ph) { const q = R.phones, a = X(p.s), b = (p.e - p.s) * px; c.fillStyle = Speech.VOW.has(p.p) ? '#3b3f44' : '#292c30'; c.fillRect(a + .5, q.y + 1, Math.max(1, b - 1), q.H - 4); if (b > 13) { c.fillStyle = '#a3a59f'; c.fillText(p.p.toLowerCase(), a + 3, q.y + q.H / 2); } } }
	const T = A.track;
	{ // mouth: how far it is open; the line is what the jaw really does in the game
		const r = R.mouth, base = r.y + r.H - 5, top = r.H - 18; T.mouth.forEach((k, i) => { const n = T.mouth[i + 1], e = n ? n.t : Math.min(A.dur, k.t + .4); if (e < V.from || k.t > V.to) return; const x = X(k.t), w = Math.max(1, (e - k.t) * px), h = 4 + F9.OPEN[F9.SHAPES.indexOf(k.shape)] / .55 * top, s = isSel('mouth', k); if (k.shape !== 'X') { c.fillStyle = s ? '#ffd9cc' : k.hand ? '#e0785a' : '#9d5a47'; c.fillRect(x + .5, base - h, Math.max(1, w - 1), h); } else if (s) { c.fillStyle = '#ffd9cc'; c.fillRect(x, base - 3, w, 3); } if (w > 9) { c.fillStyle = s ? '#fff' : k.shape === 'X' ? '#565b60' : '#cfa99c'; c.fillText(k.shape, x + 2.5, r.y + 8); } });
		if (V.curve) { c.strokeStyle = '#ffffffb0'; c.lineWidth = 1.2; c.beginPath(); for (let x = 0; x < W; x += 1.5) { const v = V.curve.jaw[Math.round(TT(x) / STEP)]; if (v === undefined) break; c.lineTo(x, base - v / .55 * top); } c.stroke(); }
	}
	const clip = (r, o, text, col) => { if (o.end < V.from || o.t > V.to) return; const x = X(o.t), w = Math.max(3, (o.end - o.t) * px), y = r.y + 3, h = r.H - 7, s = isSel(r.id, o); c.globalAlpha = s ? 1 : .32 + .5 * clamp(o.w ?? .6, 0, 1); c.fillStyle = col; const i = Math.min(w / 2, (o.in || .06) * px), q = Math.min(w * .5, (o.out || .06) * px); c.beginPath(); c.moveTo(x, y + h); c.lineTo(x + i, y); c.lineTo(x + w - 1, y); c.lineTo(x + w - 1, y + h); c.closePath(); c.fill(); c.globalAlpha = 1; if (s) { c.strokeStyle = '#fff'; c.lineWidth = 1.4; c.stroke(); } else if (o.hand) { c.fillStyle = '#fff'; c.fillRect(x, y + h - 2, w - 1, 2); } clipText(text, x + Math.min(5, i), w - 6, r.y + r.H / 2, '#fff'); };
	for (const id of ['expr', 'layer']) for (const o of T[id]) clip(R[id], o, o.pose.replace(/^eye_/, '').replace(/_/g, ' '), COL[id]);
	for (const o of T.eyes) clip(R.eyes, o, o.who || (Math.abs(o.y) > 3 ? (o.y > 0 ? 'left' : 'right') : '') + (Math.abs(o.p) > 3 ? (o.p > 0 ? ' down' : ' up') : '') || 'ahead', o.who ? '#6d5f86' : COL.eyes);
	{ const r = R.head, m = r.y + r.H / 2; if (V.curve) { c.strokeStyle = '#6f9bd188'; c.lineWidth = 1.2; c.beginPath(); for (let x = 0; x < W; x += 2) { const v = V.curve.yaw[Math.round(TT(x) / STEP)]; if (v === undefined) break; c.lineTo(x, m - clamp(v / 30, -1, 1) * (r.H / 2 - 3)); } c.stroke(); } for (const k of T.head) { const x = X(k.t); if (x < -20 || x > W + 10) continue; const s = isSel('head', k), y = m - clamp(k.y / 30, -1, 1) * (r.H / 2 - 7); c.fillStyle = s ? '#fff' : k.hand ? '#a9c7ec' : COL.head; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 5.5, y); c.lineTo(x, y + 6); c.lineTo(x - 5.5, y); c.fill(); } }
	for (const b of T.blink) { const x = X(b.t), r = R.blink; c.fillStyle = isSel('blink', b) ? '#fff' : COL.blink; c.beginPath(); c.arc(x, r.y + r.H / 2, 4, 0, 7); c.fill(); }
	if (box) { c.fillStyle = '#8fb4dd22'; c.strokeStyle = '#8fb4dd'; c.lineWidth = 1; const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1); c.fillRect(x, y, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0)); c.strokeRect(x + .5, y + .5, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0)); }
	const x = X(V.t); c.fillStyle = '#f4f1ea'; c.fillRect(x - .5, 0, 1.4, H); c.beginPath(); c.moveTo(x - 5, 0); c.lineTo(x + 5, 0); c.lineTo(x, 8); c.fill();
}
const rowAt = y => rowsAt.find(r => y >= r.y && y < r.y + r.H) || rowsAt[rowsAt.length - 1];
function hit(x, y) { // -> { row, o, part }
	const r = rowAt(y), T = A.track, t = TT(x);
	if (r.id === 'mouth') { const i = T.mouth.findLastIndex(k => X(k.t) <= x + 3); if (i < 0) return { row: r.id }; const k = T.mouth[i], n = T.mouth[i + 1], e = n ? X(n.t) : X(k.t + .4); return x < e + 3 ? { row: r.id, o: k, part: 'move' } : { row: r.id }; }
	if (['expr', 'layer', 'eyes'].includes(r.id)) { for (const o of [...T[r.id]].reverse()) { const a = X(o.t), b = X(o.end), g = Math.min(6, (b - a) / 4); if (x >= a - 3 && x <= b + 3) return { row: r.id, o, part: x < a + g ? 'start' : x > b - g ? 'end' : 'move' }; } return { row: r.id }; }
	if (r.id === 'head' || r.id === 'blink') { let best = null, d = 9; for (const o of T[r.id]) { const q = Math.abs(X(o.t) - x); if (q < d) { d = q; best = o; } } return best ? { row: r.id, o: best, part: 'move' } : { row: r.id }; }
	if (r.id === 'words') { for (const w of A.words) { const a = X(w.s), b = X(w.e); if (x >= a - 3 && x <= b + 3) return { row: 'words', w, part: x < a + 5 ? 'start' : x > b - 5 ? 'end' : 'move' }; } }
	return { row: r.id, t };
}
function add(row, t, pose) {
	const T = A.track[row]; if (!T) return; let o; t = r3(clamp(t, 0, A.dur));
	if (row === 'mouth') { const same = T.find(k => Math.abs(k.t - t) < .012); if (same) { same.shape = pose || 'C'; same.hand = true; o = same; } else T.push(o = { t, shape: pose || 'C', hand: true }); }
	else if (row === 'head') { const h = T.filter(k => k.t <= t).pop() || { p: 0, y: 0, r: 0 }; T.push(o = { t, p: h.p, y: h.y, r: h.r, ms: 600, hand: true }); }
	else if (row === 'blink') T.push(o = { t, hand: true });
	else { const under = T.find(k => k.t <= t && k.end > t), next = T.filter(k => k.t > t).sort((a, b) => a.t - b.t)[0]; let end = Math.min(A.dur + .5, t + 1.2); if (under) { end = Math.min(end, Math.max(under.end, t + .4)); if (t - under.t < .1) T.splice(T.indexOf(under), 1); else { under.end = t; under.hand = true; } } if (next && next.t < end) { if (next.t - t > .25) end = next.t; else if (next.end > end + .1) next.t = end; else T.splice(T.indexOf(next), 1); }
		T.push(o = row === 'eyes' ? { t, end: r3(end), p: 0, y: 12, hand: true } : { t, end: r3(end), pose: pose || (row === 'layer' ? 'eye_intent' : V.ch.def.poses.private_smile ? 'private_smile' : 'smile'), w: row === 'layer' ? .5 : .6, in: .25, out: .35, hand: true }); }
	T.sort((a, b) => a.t - b.t); V.sel = new Set([o]); done2();
}
function done2() { for (const r in A.track) A.track[r].sort((a, b) => a.t - b.t); changed(); commit(); inspect(); title(); markPose(); }
function remove() { if (!V.sel.size) return; for (const r in A.track) A.track[r] = A.track[r].filter(o => !V.sel.has(o)); if (A.track.mouth.length) A.track.mouth = A.track.mouth.filter((k, i, l) => !i || k.shape !== l[i - 1].shape); V.sel.clear(); done2(); }
function timeline() {
	tl = $('#tl'); tx = tl.getContext('2d'); for (const r of ROWS) if (r.c) COL[r.id] = getComputedStyle(document.documentElement).getPropertyValue(r.c).trim(); layout(); new ResizeObserver(() => { layout(); draw(); }).observe(tl);
	tl.addEventListener('wheel', e => { e.preventDefault(); const s = V.to - V.from; if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { const d = (e.deltaX || e.deltaY) / tl.clientWidth * s; V.from = clamp(V.from + d, 0, Math.max(0, A.dur + 1 - s)); V.to = V.from + s; } else { const t = TT(e.offsetX), n = clamp(s * Math.exp(e.deltaY * .0016), .25, Math.max(2, A.dur + 1)); V.from = Math.max(0, t - (t - V.from) * n / s); V.to = V.from + n; } draw(); }, { passive: false });
	tl.addEventListener('pointermove', e => { if (drag) return; const h = A.pcm ? hit(e.offsetX, e.offsetY) : {}; tl.style.cursor = h.part === 'start' || h.part === 'end' ? 'ew-resize' : h.o ? 'grab' : 'default'; tl.title = h.o && h.row === 'head' ? `down ${sh(h.o.p)}, to his left ${sh(h.o.y)}, tilt ${sh(h.o.r)}` : ''; });
	tl.addEventListener('pointerdown', e => {
		if (!A.pcm) return; tl.setPointerCapture(e.pointerId); const x = e.offsetX, y = e.offsetY;
		if (e.button === 1 || e.button === 2) { drag = { kind: 'pan', x, from: V.from }; return; }
		const h = hit(x, y);
		if (h.o) { if (e.ctrlKey || e.shiftKey) { V.sel.has(h.o) ? V.sel.delete(h.o) : V.sel.add(h.o); } else if (!V.sel.has(h.o)) V.sel = new Set([h.o]); drag = { kind: 'items', h, x, was: chosen().map(s => ({ ...s, t: s.o.t, end: s.o.end })), moved: false }; inspect(); markPose(); draw(); }
		else if (h.w) { drag = { kind: 'word', h, x, was: structuredClone(A.words), moved: false }; }
		else if (h.row === 'rule' || h.row === 'wave' || h.row === 'phones' || h.row === 'words') { drag = { kind: 'seek' }; seek(TT(x)); scrubSound(V.t); }
		else { drag = { kind: 'box', x0: x, y0: y, keep: e.ctrlKey || e.shiftKey ? new Set(V.sel) : new Set(), moved: false }; }
	});
	tl.addEventListener('pointermove', e => {
		if (!drag) return; const x = e.offsetX, y = e.offsetY, d = (x - drag.x) / tl.clientWidth * (V.to - V.from);
		if (drag.kind === 'pan') { const s = V.to - V.from; V.from = clamp(drag.from - d, 0, Math.max(0, A.dur + 1 - s)); V.to = V.from + s; draw(); }
		else if (drag.kind === 'seek') { seek(TT(x)); scrubSound(V.t); }
		else if (drag.kind === 'box') { if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) < 4) return; drag.moved = true; box = { x0: drag.x0, y0: drag.y0, x1: x, y1: y }; const a = TT(Math.min(box.x0, x)), b = TT(Math.max(box.x0, x)), lo = Math.min(box.y0, y), hi = Math.max(box.y0, y); V.sel = new Set(drag.keep); for (const r of rowsAt) if (A.track[r.id] && r.y < hi && r.y + r.H > lo) for (const o of A.track[r.id]) if (o.t < b && (o.end ?? o.t) >= a) V.sel.add(o); draw(); }
		else if (drag.kind === 'items') {
			if (!drag.moved && Math.abs(x - drag.x) < 3) return; drag.moved = true; const p = drag.h.part;
			for (const w of drag.was) { const o = w.o; o.hand = true; if (w.end === undefined || p === 'move') { const m = Math.max(-Math.min(...drag.was.map(q => q.t)), d); o.t = r3(w.t + m); if (w.end !== undefined) o.end = r3(w.end + m); } else if (p === 'start') o.t = r3(clamp(w.t + d, 0, w.end - .08)); else o.end = r3(Math.max(w.t + .08, w.end + d)); }
			$('#clock').textContent = drag.h.o.t.toFixed(3); draw();
		} else if (drag.kind === 'word') {
			if (!drag.moved && Math.abs(x - drag.x) < 3) return; drag.moved = true; const i = A.words.indexOf(drag.h.w) >= 0 ? A.words.indexOf(drag.h.w) : drag.i; drag.i = i; const w = drag.was[i], a = drag.was[i - 1], b = drag.was[i + 1]; let s = w.s, en = w.e;
			if (drag.h.part !== 'end') s = clamp(w.s + d, a ? a.s + .04 : 0, drag.h.part === 'start' ? w.e - .04 : 1e9); if (drag.h.part !== 'start') en = clamp(w.e + d, s + .04, b ? b.e - .04 : A.dur);
			const put = (w0, s, e) => ({ ...w0, s, e, ph: w0.ph && w0.ph.map(p => ({ ...p, s: s + (p.s - w0.s) * (e - s) / (w0.e - w0.s), e: s + (p.e - w0.s) * (e - s) / (w0.e - w0.s) })) }); A.words = drag.was.map((q, k) => k === i ? put(w, s, en) : k === i - 1 && a.e > s ? put(a, a.s, s) : k === i + 1 && b.s < en ? put(b, en, b.e) : q); draw();
		}
	});
	const up = e => { if (!drag) return; const g = drag; drag = null; box = null; if (g.kind === 'items' && g.moved) { untangle(g.was); done2(); } else if (g.kind === 'box') { if (!g.moved) { V.sel.clear(); seek(TT(e.offsetX)); scrubSound(V.t); } inspect(); markPose(); } else if (g.kind === 'word') { if (g.moved) { A.track.mouth = merge('mouth', mouthRow()); A.phrases = Acting.feel(Acting.phrases(A.words, A.an), styleNow()); done2(); } else seek(g.h.w.s); } draw(); };
	tl.addEventListener('pointerup', up); tl.addEventListener('pointercancel', up); tl.addEventListener('contextmenu', e => e.preventDefault());
	tl.addEventListener('dblclick', e => { const h = hit(e.offsetX, e.offsetY); if (!A.pcm) return; if (!h.o && A.track[h.row]) add(h.row, TT(e.offsetX)); else if (h.row === 'wave') { V.from = 0; V.to = A.dur + .3; draw(); } });
}
function untangle(moved) { // one at a time in each row: what was moved wins
	const m = new Set(moved.map(w => w.o)); for (const row of ['expr', 'layer', 'eyes']) { const mine = A.track[row].filter(o => m.has(o)); if (!mine.length) continue; A.track[row] = [...A.track[row].filter(o => !m.has(o)).flatMap(o => { let l = [o]; for (const k of mine) l = l.flatMap(q => { if (q.end <= k.t || q.t >= k.end) return [q]; const out = []; if (k.t - q.t > .12) out.push({ ...q, end: k.t }); if (q.end - k.end > .12) out.push({ ...q, t: k.end }); return out; }); return l; }), ...mine].sort((a, b) => a.t - b.t); for (let i = 0; i + 1 < A.track[row].length; i++) { const a = A.track[row][i], b = A.track[row][i + 1]; if (a.end > b.t) a.end = b.t; } A.track[row] = A.track[row].filter(o => o.end - o.t > .04); }
}

// ---- the marked thing --------------------------------------------------------------------------------------------------------------------------------------------------
function inspect() {
	const box = $('#inspect'), s = chosen(); if (!s.length) { box.hidden = true; return; } box.hidden = false; const { row, o } = s[0], many = s.length > 1, R = ROWS.find(r => r.id === row);
	const live = () => { clearTimeout(live.t); live.t = setTimeout(() => { changed(); if (!V.playing && o.t > V.t) seek(Math.min(A.dur, o.t + (o.in || (o.ms || 400) / 1000) * .9)); }, 30); }, fin = () => { for (const q of s) q.o.hand = true; done2(); };
	const slide = (name, k, lo, hi, st, f = v => v.toFixed(2)) => { const out = el('output', { textContent: f(o[k]) }), r = el('input', { type: 'range', min: lo, max: hi, step: st, value: o[k] }); r.oninput = () => { const v = +r.value, d = v - o[k]; for (const q of s) if (q.row === row || q.o[k] !== undefined) q.o[k] = many ? clamp(q.o[k] + d, lo, hi) : v; out.textContent = f(o[k]); live(); }; r.onchange = fin; return el('label', { className: 'sl' }, name, r, out); };
	const pad = (lim) => { const p = el('div', { className: 'pad', style: '--c:var(' + R.c + ')' }, el('i'), el('span', { textContent: 'his right', style: 'left:6px;top:47%' }), el('span', { textContent: 'his left', style: 'right:6px;top:47%' }), el('span', { textContent: 'up', style: 'left:50%;top:3px;margin-left:5px' }), el('span', { textContent: 'down', style: 'left:50%;bottom:3px;margin-left:5px' })), dot = p.firstChild, set = () => { dot.style.left = 50 + o.y / lim[1] * 48 + '%'; dot.style.top = 50 + o.p / lim[0] * 46 + '%'; }; set(); const mv = e => { const b = p.getBoundingClientRect(); o.y = Math.round(clamp((e.clientX - b.left) / b.width * 2 - 1, -1, 1) * lim[1] * 2) / 2; o.p = Math.round(clamp((e.clientY - b.top) / b.height * 2 - 1, -1, 1) * lim[0] * 2) / 2; set(); live(); }; p.onpointerdown = e => { p.setPointerCapture(e.pointerId); p.onpointermove = mv; mv(e); }; p.onpointerup = () => { p.onpointermove = null; fin(); }; return p; };
	const c = [el('div', { className: 'head' }, el('h2', { style: 'margin:0', textContent: many ? s.length + ' marked' : R.name + (o.pose ? ': ' + o.pose.replace(/_/g, ' ') : o.shape ? ': ' + o.shape : '') }), el('span', {}, el('button', { textContent: 'Delete', title: 'Del', onclick: remove })))];
	if (row === 'expr' || row === 'layer') { c.push(slide('Strength', 'w', .05, 1.2, .01), slide('Fades in', 'in', .03, 1.5, .01, v => v.toFixed(2) + ' s'), slide('Fades out', 'out', .03, 2, .01, v => v.toFixed(2) + ' s')); if (row === 'expr' && !many && V.ch && V.ch.def) { const w = Acting.speechWeight(V.ch.def, o.pose, 1); const talks = A.words.some(q => q.s < o.end - .1 && q.e > o.t + .1); if (talks && o.w > w + .12) c.push(el('p', { className: 'warn', style: 'margin:6px 0 0', textContent: 'He speaks here. Above ' + w.toFixed(2) + ' this expression keeps his lips from meeting.' })); } }
	else if (row === 'head') c.push(...(many ? [] : [pad([25, 45])]), slide('Tilt', 'r', -20, 20, .5, v => v.toFixed(1)), slide('Takes', 'ms', 100, 2500, 10, v => (v / 1000).toFixed(2)));
	else if (row === 'eyes' && !many) { const w = el('input', { value: o.who || '', placeholder: 'nobody: a direction', size: 14, onchange: () => { const v = w.value.trim().replace(/\s+/g, '_'); if (v) { o.who = v; delete o.p; delete o.y; o.ms = o.ms || 600; } else { delete o.who; o.p = 0; o.y = 12; } fin(); } }); c.push(el('label', { className: 'sl', style: 'grid-template-columns:92px 1fr' }, 'Looks at', w)); if (!o.who) c.push(pad([18, 22])); }
	else if (row === 'mouth') c.push(el('p', { style: 'margin:6px 0 0;color:var(--soft)', textContent: 'Choose another shape below, or press its letter.' }));
	box.replaceChildren(...c);
}

// ---- opening, saving, putting it into the game -----------------------------------------------------------------------------------------------------------------------------
function openDialog() {
	const file = el('input', { type: 'file', accept: 'audio/*,video/*,.wav,.mp3,.ogg,.flac,.m4a', hidden: true, onchange: () => { const f = file.files[0]; shut(); if (f) work(async () => openSound(await f.arrayBuffer(), f.name, { kind: 'own', file: f.name })); } }), list = el('div', { className: 'list' }), q = el('input', { type: 'search', placeholder: 'Search the sounds of the game', autocomplete: 'off' }); let all = [];
	const show = () => { const w = q.value.toLowerCase().split(/\s+/).filter(Boolean); list.replaceChildren(...all.filter(s => w.every(x => s.path.toLowerCase().includes(x))).slice(0, 250).map(s => el('div', { onclick: () => { shut(); work(() => openGame(s, false)); } }, el('b', { textContent: s.path.replace(/^sound\/(cine\/)?/i, '') }), s.lip ? el('button', { textContent: 'Edit its animation', onclick: e => { e.stopPropagation(); shut(); work(() => openGame(s, true)); } }) : el('span', { textContent: '' })))); };
	const read = async where => { const l = await (await api('list?in=' + where + '&ends=.mp3,.wav,.lip,.dir')).json(), names = new Map(); for (const [n, pack] of l) { const b = n.toLowerCase().replace(/\.\w+$/, ''), e = /\.(\w+)$/.exec(n.toLowerCase())[1], o = names.get(b) || {}; o[e] = n; names.set(b, o); } all = [...names.values()].filter(o => o.wav || o.mp3).map(o => ({ path: o.wav || o.mp3, lip: o.lip, dir: o.dir })); show(); };
	let whole = false; q.oninput = async () => { if (!whole && q.value.length > 2) { whole = true; await read('sound/'); } show(); };
	modal(el('h1', { textContent: 'Open a voice line' }), el('p', { textContent: 'From your computer (wav, mp3, ogg, flac, or a video), or one the game already has. You can also drop a file into the window.' }), el('div', { className: 'row' }, el('button', { className: 'main', textContent: 'Choose a file', onclick: () => file.click() }), file, q), list, el('div', { className: 'end' }, el('button', { textContent: 'Cancel', onclick: shut }))); q.style.flex = 1; read('sound/cine/').catch(() => { });
}
async function openGame(s, edit) { const old = edit ? { lip: await Game.text(s.lip), dir: s.dir ? await Game.text(s.dir) : '' } : null; await openSound(await Game.bytes(s.path), s.path, { kind: 'game', path: s.path }, old); }
const b64 = b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, un64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer;
async function save() {
	if (!A.pcm) return; const p = { face9: 1, name: A.name, who: V.ch ? V.ch.who.id : null, sound: A.sound, text: $('#script').value, note: $('#note').value, words: A.words, heard: A.heard, track: A.track, plan: A.plan, seed: A.seed, strength: A.strength, to: $('#to').value, listener: A.listener, voices: A.voices, he: A.he, said: A.said };
	if (A.sound.kind !== 'game') p.wav = b64(wavOf(A.pcm, A.rate)); await api('own?name=' + E8('projects/' + A.name + '.f9p'), { body: JSON.stringify(p) }); A.dirty = false; title(); say('Saved as project “' + A.name + '”.');
}
async function openProject(n) {
	const p = await (await api('own?name=' + E8('projects/' + n + '.f9p'))).json(); stop(); busy('Opening ' + n, .3); const who = Game.npcs.find(x => x.id === p.who); A.pcm = null; if (who && (!V.ch || V.ch.who !== who)) await choose(who);
	const buf = p.wav ? un64(p.wav) : await Game.bytes(p.sound.path), { pcm, rate } = await decode(buf, p.wav ? 'x.wav' : p.sound.path);
	Object.assign(A, { name: p.name, sound: p.sound, pcm, rate, dur: pcm.length / rate, x16: Speech.resample(pcm, rate, 16000), text: p.text, note: p.note, words: p.words, heard: p.heard, track: Object.assign(EMPTY(), p.track), plan: p.plan, seed: p.seed, strength: p.strength, to: p.to, listener: p.listener ?? 18, dirty: false, voices: p.voices || [], he: p.he || 0, said: p.said || [], takes: [], hear: null, heSure: true });
	A.an = Speech.analyse(A.x16); $('#script').value = A.text; $('#note').value = A.note || ''; $('#strength').value = A.strength; $('#to').value = A.to; V.t = 0; V.from = 0; V.to = Math.max(1.5, Math.min(A.dur + .3, 14)); V.sel.clear(); past.length = future.length = 0; $('#hint').textContent = ''; peaks(); if (await Brain.load() && A.words.length) { const ps = Acting.phrases(A.words, A.an); await Brain.read(ps); A.takes = Brain.takes(A.words, ps); } regroup(); changed(); lastPack = pack(); buttons(); inspect(); styleTab(); title(); draw();
}
async function projects() {
	const l = await (await api('projects')).json(); modal(el('h1', { textContent: 'Projects' }), l.length ? el('div', { className: 'list' }, ...l.map(n => el('div', { onclick: () => { shut(); work(() => openProject(n)); } }, el('b', { textContent: n })))) : el('p', { textContent: 'Nothing saved yet. Save keeps the voice line with all its tracks, so you can go on with it later.' }), el('div', { className: 'end' }, el('button', { textContent: 'Open the folder', onclick: () => api('show?what=projects', { method: 'POST' }) }), el('button', { textContent: 'Close', onclick: shut })));
}
function exportDialog() {
	const name = el('input', { value: A.name, maxLength: 34, spellcheck: false }), who = el('input', { value: 'player', spellcheck: false }), warn = el('p', { className: 'warn' }), go = el('button', { className: 'main', textContent: 'Put into the game' }), cmd = el('code'); let there = {}, bad = false;
	if (V.ch) who.value = options.on || V.ch.who.model;
	const same = () => A.sound.kind === 'game' && A.sound.path.toLowerCase().replace(/\.\w+$/, '') === 'sound/cine/' + name.value.toLowerCase();
	const look = async () => {
		const n = name.value = name.value.replace(/[^A-Za-z0-9_-]/g, '_'); cmd.textContent = 'cineaudio play ' + n + ' ' + (who.value.trim() || 'player'); const l = await (await api('list?in=' + E8('sound/cine/' + n.toLowerCase() + '.'))).json(); if (n !== name.value) return; there = {}; for (const [f, p] of l) there[/\.(\w+)$/.exec(f.toLowerCase())[1]] = p; const packs = Object.entries(there).filter(([k, p]) => p && !(same() && (k === 'mp3' || k === 'wav'))).map(([, p]) => p); bad = !n || packs.length > 0; go.disabled = bad;
		let free = null; if (packs.length) { for (let i = 2; i < 50 && !free; i++) { const c = n.replace(/_\d+$/, '') + '_' + i; if (!(await (await api('list?in=' + E8('sound/cine/' + c.toLowerCase() + '.'))).json()).length) free = c; } }
		warn.replaceChildren(...(packs.length ? ['The game takes “' + n + '” from ' + packs[0] + ', so a new one beside it would never be seen. ', el('button', { textContent: 'Use “' + free + '”', onclick: () => { name.value = free; look(); } })] : Object.keys(there).length && !(same() && !there.lip && there.lip !== '') ? ['There is a “' + n + '” already. The old files go into the backup folder of this program.'] : []));
	};
	name.oninput = who.oninput = look;
	go.onclick = () => work(async () => {
		const n = name.value, stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), put = (f, body, more = '') => api('save?stamp=' + stamp + '&path=' + E8('sound/cine/' + n + f) + more, { body }); options.on = who.value.trim() !== V.ch.who.model ? who.value.trim() : ''; saveOptions();
		if (!same()) { if (A.sound.kind === 'game') await put('.' + /\.(\w+)$/.exec(A.sound.path)[1].toLowerCase(), await Game.bytes(A.sound.path)); else await put('.wav', wavOf(A.rate === 44100 ? A.pcm : Speech.resample(A.pcm, A.rate, 44100), 44100)); }
		learnVoice(); await put('.lip', lipText()); const d = dirText(); if (d) await put('.dir', d); else if (there.dir === '') await put('.dir', '', '&remove=1');
		A.name = n; title(); const line = cmd.textContent;
		modal(el('h1', { textContent: 'It is in the game' }), el('p', { textContent: 'Open the console in Movie Duels and enter:' }), el('code', { textContent: line }), el('p', { textContent: 'The files are read anew every time, so you can change the line here and play it again without leaving the map. Face9 has to be on (cg_face9 1).' }), el('div', { className: 'end' }, el('button', { textContent: 'Open the folder', onclick: () => api('show?what=cine', { method: 'POST' }) }), el('button', { textContent: 'Copy the command', onclick: async e => { await navigator.clipboard.writeText(line); e.target.textContent = 'Copied'; } }), el('button', { className: 'main', textContent: 'Done', onclick: shut })));
	});
	modal(el('h1', { textContent: 'Put into the game' }), el('label', { className: 'f' }, 'Name of the line', name), el('label', { className: 'f' }, 'Spoken by', who), el('p', { textContent: '“Spoken by” is only for the command: player, aim (whoever you look at), an NPC\'s targetname, or the folder of a model.' }), cmd, warn, el('div', { className: 'end' }, el('button', { textContent: 'Cancel', onclick: shut }), go)); look();
}
async function video() {
	const c = audio(), dest = c.createMediaStreamDestination(); gain.connect(dest); const s = stage.canvas.captureStream(60); s.addTrack(dest.stream.getAudioTracks()[0]); const kind = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'].find(k => MediaRecorder.isTypeSupported(k)), rec = new MediaRecorder(s, { mimeType: kind, videoBitsPerSecond: 12e6 }), parts = []; rec.ondataavailable = e => parts.push(e.data);
	V.back = [.13, .14, .155, 1]; $('#loop').checked = false; rec.start(); play(0); busy('Recording', .5); await wait(200); while (V.playing) await wait(80); await wait(150); const end = new Promise(r => rec.onstop = r); rec.stop(); await end; gain.disconnect(dest); V.back = null;
	const a = el('a', { href: URL.createObjectURL(new Blob(parts, { type: kind })), download: A.name + (kind.includes('mp4') ? '.mp4' : '.webm') }); a.click(); say('The video is in your downloads.');
}
function gameDialog(why) { const p = el('input', { value: '', placeholder: 'D:\\Steam\\steamapps\\common\\Jedi Academy\\GameData', spellcheck: false }); modal(el('h1', { textContent: 'Where is Jedi Academy?' }), el('p', { textContent: why || 'Enter the GameData folder. The characters, their faces and the finished lines are in there.' }), p, el('div', { className: 'end' }, el('button', { className: 'main', textContent: 'Open', onclick: () => work(async () => { busy('Reading the game', .3); await api('game?path=' + E8(p.value.trim().replace(/"/g, '')), { method: 'POST' }); shut(); await begin(); }) }))); }

// ---- start --------------------------------------------------------------------------------------------------------------------------------------------------------------------------
async function begin() {
	busy('Reading the characters', .3); let s; for (let i = 0; i < 120; i++) { s = await (await api('state')).json(); if (s.game) break; if (i > 12) break; await wait(500); }
	if (!s.game) { busy(null); return gameDialog(); }
	await Game.open(); cast(); if (!s.speech) say('The speech model is missing in the models folder, so the words have to be typed.', true);
	const w = Game.npcs.find(n => n.id === options.who) || Game.npcs.find(n => n.own && /dooku/i.test(n.id)) || Game.npcs.find(n => n.own) || Game.npcs.find(n => n.npc); if (w) await choose(w); $('#hint').textContent = A.pcm ? '' : 'Drop a voice line here, or open one the game has. The rest happens by itself.';
}
async function start() {
	(async () => { const r = (await fetch('/api/alive?key=' + KEY)).body.getReader(); while (!(await r.read()).done); })().catch(() => { }); // (as long as this is open, the program behind the page stays)
	try { options = await (await api('own?name=options.json')).json(); } catch (e) { } try { ownWords = await (await api('own?name=words.json')).json(); } catch (e) { } await Styles.load();
	stage = new Stage($('#gl')); timeline(); buttons(); requestAnimationFrame(frame);
	const cam = { face: { yaw: 14, pitch: 1, dist: .72, pan: [0, -.02] }, bust: { yaw: 18, pitch: 2, dist: 1.02, pan: [0, -.08] }, side: { yaw: 82, pitch: 0, dist: .95, pan: [0, -.05] }, front: { yaw: 0, pitch: 0, dist: .9, pan: [0, -.04] } }; stage.cam = structuredClone(cam.bust);
	for (const b of document.querySelectorAll('#cams button')) b.onclick = () => { stage.cam = structuredClone(cam[b.dataset.cam]); document.querySelectorAll('#cams button').forEach(x => x.classList.toggle('on', x === b)); };
	const g = $('#gl'); let m = null; g.onpointerdown = e => { g.setPointerCapture(e.pointerId); m = [e.clientX, e.clientY, e.button || (e.shiftKey ? 2 : 0)]; }; g.onpointermove = e => { if (!m) return; const dx = e.clientX - m[0], dy = e.clientY - m[1], c = stage.cam; if (m[2]) { c.pan[0] -= dx * .0022 * c.dist; c.pan[1] += dy * .0022 * c.dist; } else { c.yaw -= dx * .35; c.pitch = clamp(c.pitch + dy * .3, -80, 80); } m[0] = e.clientX; m[1] = e.clientY; }; g.onpointerup = () => m = null; g.oncontextmenu = e => e.preventDefault(); g.addEventListener('wheel', e => { e.preventDefault(); stage.cam.dist = clamp(stage.cam.dist * Math.exp(e.deltaY * .001), .2, 8); }, { passive: false });
	for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => { document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b)); $('#tab-who').hidden = b.dataset.tab !== 'who'; $('#tab-style').hidden = b.dataset.tab !== 'style'; };
	for (const b of document.querySelectorAll('#filter button')) b.onclick = () => { castFilter = b.dataset.f; document.querySelectorAll('#filter button').forEach(x => x.classList.toggle('on', x === b)); cast(); };
	$('#search').oninput = cast; $('#poseSearch').oninput = poseGrid; $('#bOpen').onclick = openDialog; $('#bProjects').onclick = () => work(projects); $('#bSave').onclick = () => work(save); $('#bUndo').onclick = undo; $('#bRedo').onclick = redo; $('#bExport').onclick = exportDialog; $('#bVideo').onclick = () => work(video);
	$('#bPlay').onclick = () => V.playing ? stop() : play(); $('#bStart').onclick = () => seek(0); $('#idle').onchange = () => changed(); $('#vol').oninput = e => { audio(); gain.gain.value = +e.target.value; }; $('#speed').onchange = () => { if (V.playing) play(V.t); };
	$('#bAuto').onclick = () => work(() => $('#director').value === 'paste' ? (async () => { await animate({}); pasteDirector(); })() : animate({ fresh: !chosen().length && false })); $('#bTake').onclick = () => work(() => { A.seed++; return animate({ keepFit: $('#script').value.trim() === A.text, keepPlan: !!A.plan && $('#director').value !== 'lm' }); }); $('#strength').onchange = () => { if (A.words.length) work(() => animate({ keepFit: true, keepPlan: true })); }; $('#to').onchange = () => { if (A.words.length) work(() => animate({ keepFit: true, keepPlan: true })); };
	$('#director').onchange = async e => { $('#models').hidden = true; if (e.target.value === 'lm' && !await findModels()) say('No local AI model is running. In LM Studio: Developer, load a model, Start server.', true); if (e.target.value === 'paste' && A.phrases.length) pasteDirector(); };
	const v = document.body; let over = 0; v.addEventListener('dragenter', e => { e.preventDefault(); over++; $('#view').classList.add('drop'); }); v.addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('#view').classList.remove('drop'); } }); v.addEventListener('dragover', e => e.preventDefault()); v.addEventListener('drop', e => { e.preventDefault(); over = 0; $('#view').classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) work(async () => openSound(await f.arrayBuffer(), f.name, { kind: 'own', file: f.name })); });
	{ const s = $('#split'); s.onpointerdown = e => { s.setPointerCapture(e.pointerId); s.onpointermove = q => document.body.style.setProperty('--tl', clamp(innerHeight - q.clientY, 190, innerHeight - 330) + 'px'); }; s.onpointerup = () => s.onpointermove = null; }
	let clipboard = [];
	addEventListener('keydown', e => {
		const typing = /^(TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && !/range|checkbox/.test(e.target.type)), k = e.key, ctrl = e.ctrlKey || e.metaKey;
		if (k === 'Escape') { if (!$('#modal').hidden) shut(); else { V.sel.clear(); inspect(); draw(); } return; } if (ctrl && k.toLowerCase() === 's') { e.preventDefault(); work(save); return; } if (typing || !$('#modal').hidden) return;
		if (k === ' ') { e.preventDefault(); V.playing ? stop() : play(); } else if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); redo(); } else if (k === 'Delete' || k === 'Backspace') remove(); else if (k === 'Home') seek(0); else if (k === 'End') seek(A.dur);
		else if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); const d = (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? .1 : 1 / 60); seek(V.t + d); scrubSound(V.t); }
		else if (ctrl && k.toLowerCase() === 'a') { e.preventDefault(); for (const r in A.track) for (const o of A.track[r]) V.sel.add(o); inspect(); draw(); }
		else if (ctrl && k.toLowerCase() === 'c') { const s = chosen(); if (s.length) { const t0 = Math.min(...s.map(q => q.o.t)); clipboard = s.map(q => ({ row: q.row, o: { ...q.o, t: q.o.t - t0, ...(q.o.end !== undefined ? { end: q.o.end - t0 } : {}) } })); say(s.length + ' copied'); } }
		else if (ctrl && k.toLowerCase() === 'v' && clipboard.length && A.pcm) { V.sel.clear(); const n = clipboard.map(q => { const o = { ...q.o, t: r3(q.o.t + V.t), hand: true }; if (o.end !== undefined) o.end = r3(q.o.end + V.t); A.track[q.row].push(o); V.sel.add(o); return { o }; }); untangle(n); done2(); }
		else if (!ctrl && !e.altKey && /^[a-hx]$/i.test(k) && A.pcm) { const s = chosen().filter(q => q.row === 'mouth'); if (s.length) { for (const q of s) { q.o.shape = k.toUpperCase(); q.o.hand = true; } done2(); } else add('mouth', V.t, k.toUpperCase()); }
	});
	addEventListener('beforeunload', e => { if (A.dirty) e.preventDefault(); });
	await work(begin); window.DONE = 1;
}
start();
