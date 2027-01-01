// Face9 as the game has it (shared/cgame/cg_face.cpp), line by line in JavaScript, so the preview moves like the game does.
'use strict';
const F9 = (() => {
const SHAPES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'X'], A = 0, B = 1, C = 2, D = 3, G = 6, X = 8;
const OPEN = [0, .0698, .2446, .5348, .3199, .1144, .0167, .2027, 0];
const TURN = 6.2831853;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const angle180 = a => { a %= 360; return a > 180 ? a - 360 : a < -180 ? a + 360 : a; };

function* lines(text) {
	for (const l of text.split('\n')) {
		const w = [];
		for (const x of l.split(/[ \t\r]+/)) { if (!x) continue; if (x[0] === '#' || x.startsWith('//')) break; w.push(x); }
		if (w.length) yield w;
	}
}
const num = (s, other = 0) => { if (s === undefined) return other; const n = parseFloat(s); return n > -1e6 && n < 1e6 ? n : 0; };

function invert(m) { // 3x4, row by row in 12 numbers
	const [a, b, c, , d, e, f, , g, h, i] = m;
	const x = e * i - f * h, y = f * g - d * i, z = d * h - e * g, det = a * x + b * y + c * z;
	if (Math.abs(det) <= 1e-6 * Math.sqrt((a * a + b * b + c * c) * (d * d + e * e + f * f) * (g * g + h * h + i * i))) return null;
	const r = [x / det, (c * h - b * i) / det, (b * f - c * e) / det, y / det, (a * i - c * g) / det, (c * d - a * f) / det, z / det, (b * g - a * h) / det, (a * e - b * d) / det];
	const t = k => -(r[k * 3] * m[3] + r[k * 3 + 1] * m[7] + r[k * 3 + 2] * m[11]);
	return [r[0], r[1], r[2], t(0), r[3], r[4], r[5], t(1), r[6], r[7], r[8], t(2)];
}
function mul(a, b) {
	const o = new Array(12);
	for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
	return o;
}
function turnMatrix(v, k) { // axis * angle and a shift
	const a = Math.hypot(v[k], v[k + 1], v[k + 2]), s = Math.sin(a), c = Math.cos(a), d = 1 - c, by = a > 1e-7 ? 1 / a : 0;
	const x = v[k] * by, y = v[k + 1] * by, z = v[k + 2] * by;
	return [c + x * x * d, x * y * d - z * s, x * z * d + y * s, v[k + 3], y * x * d + z * s, c + y * y * d, y * z * d - x * s, v[k + 4], z * x * d - y * s, z * y * d + x * s, c + z * z * d, v[k + 5]];
}

function parseFace(text) {
	const def = { bones: [], poses: {} }, by = {};
	let pose = null;
	for (const w of lines(text)) {
		if (w[0] === 'bone') {
			const base = []; for (let i = 0; i < 12; i++) base.push(num(w[2 + i]));
			const inverse = invert(base);
			if (!inverse) continue;
			const n = w[1], l = n.toLowerCase(), has = (...p) => p.some(q => l.includes(q));
			by[n] = def.bones.length;
			def.bones.push({ name: n, base, inverse, lip: has('lip') || l.startsWith('corner'), mouth: has('lip', 'jaw', 'chin', 'tongue', 'mouth', 'teeth'),
				gaze: l === 'gaze_l' ? 1 : l === 'gaze_r' ? 2 : 0, nostril: l === 'alar_l' ? 1 : l === 'alar_r' ? 2 : 0 });
		} else if (w[0] === 'pose') pose = def.poses[w[1]] = def.poses[w[1]] || [];
		else if (w[0] === 'end') pose = null;
		else if (pose && w[0] in by) { const v = []; for (let i = 0; i < 6; i++) v.push(num(w[1 + i])); pose.push({ bone: by[w[0]], v }); }
	}
	return def.bones.length ? def : null;
}

const newProfile = () => ({ moods: [], moodStrength: .35, moodHold: [4, 10], blink: [2, 6], blinkLen: [200, 300], doubleBlink: .12, halfBlink: .1, pauseBlink: .35, vergence: 1,
	saccade: [.6, 2.5, 3], glance: [.12, 14], micro: .12, combat: ['focus', .6, .6, .12], talkEmphasis: .5, headDrift: [.9, 1.4, .7], breath: [.3, .24], nod: 1.8, headTalk: 1.5,
	headFollow: .3, headShift: [7, 2.2, 2.4], shiftGap: [.9, 2.2], shiftHz: 1.1, headLead: .12, mouthAsym: 0, speechJitter: 0, visDynamics: [0, 0, 0, 0] });
function parseProfiles(text) {
	const all = { default: Object.assign(newProfile(), { moods: [['neutral', 4], ['thoughtful', 1], ['lid_soft', 1]] }) };
	let to = null, own = false;
	for (const w of lines(text)) {
		const k = w[0], v = w.slice(1);
		if (k === 'profile') { const n = (w[1] || '').toLowerCase(); to = all[n] = all[n] || newProfile(); own = false; }
		else if (k === 'end' || !to) to = null;
		else if (k === 'mood') { if (!own) { to.moods = []; own = true; } to.moods.push([v[0], num(v[1])]); }
		else if (k === 'combat') to.combat = [v[0], num(v[1]), num(v[2], to.combat[2]), num(v[3], to.combat[3])];
		else if (k in to) to[k] = Array.isArray(to[k]) ? to[k].map((_, i) => num(v[i])) : num(v[0]);
	}
	return all;
}

// ---- lines: .lip and .dir -------------------------------------------------------------------------------------------------
const ms = s => Math.trunc(clamp(s, -86400, 86400) * 1000);
function parseLine(lip, dir) {
	const line = { lip: [], expressions: [], directions: [], length: 0 };
	for (const w of lines(lip || '')) {
		if (w[0] === 'e') line.expressions.push({ ms: ms(num(w[1])), pose: w[2] || '', weight: num(w[3], 1), blend: num(w[4], 300) });
		else { const s = SHAPES.indexOf((w[1] || ' ')[0]); line.lip.push({ ms: ms(num(w[0])), shape: s < 0 ? X : s }); }
	}
	for (const w of lines(dir || '')) if (w[0].length === 1 && 'lhgkb'.includes(w[0])) line.directions.push({ kind: w[0], ms: ms(num(w[1])), words: w.slice(2) });
	for (const k of ['lip', 'expressions', 'directions']) line[k].sort((a, b) => a.ms - b.ms);
	if (!line.lip.length && !line.directions.length) return null;
	line.length = (line.lip.length ? line.lip[line.lip.length - 1].ms : line.directions[line.directions.length - 1].ms) + 100;
	return line;
}

// ---- one frame of a damped spring, solved exactly ---------------------------------------------------------------------------
function spring(hz, damping, dt) {
	const w = TURN * hz;
	if (damping >= 1) { const e = Math.exp(-w * dt); return [(1 + w * dt) * e, dt * e, -w * w * dt * e, (1 - w * dt) * e]; }
	const swing = w * Math.sqrt(1 - damping * damping), e = Math.exp(-damping * w * dt), c = e * Math.cos(swing * dt), s = e * Math.sin(swing * dt) / swing;
	return [c + damping * w * s, s, -w * w * s, c - damping * w * s];
}
function run(sp, place, speed, goal, n) {
	for (let i = 0; i < n; i++) { const off = place[i] - goal[i], was = speed[i]; place[i] = goal[i] + sp[0] * off + sp[1] * was; speed[i] = sp[2] * off + sp[3] * was; }
}
const saccadeTau = d => (.025 + .0024 * Math.abs(d)) / 3;
const saccadeTo = (a, b) => saccadeTau(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])));

const newBlend = () => ({ pose: null, old: null, weight: 0, oldWeight: 0, goal: 0, rate: 4 });
function blendTo(b, next, strength, msec) { // next: the name of a pose or null
	b.rate = 1000 / Math.max(1, msec);
	if (!next) { b.goal = 0; return; }
	if (next !== b.pose) { if (b.weight > b.oldWeight) { b.old = b.pose; b.oldWeight = b.weight; } b.pose = next; b.weight = 0; }
	b.goal = strength;
}
function blendRun(b, dt) {
	const step = b.rate * dt;
	b.weight = b.weight < b.goal ? Math.min(b.goal, b.weight + step) : Math.max(b.goal, b.weight - step);
	b.oldWeight = Math.max(0, b.oldWeight - step);
}
const z3 = () => [0, 0, 0], z9 = () => new Array(9).fill(0);

class Actor {
	// def: his .face, has: which of its bones his skeleton has, eyeballs: he has bones for them
	constructor(def, profile, opt = {}) {
		this.def = def; this.pr = profile; this.has = opt.has || def.bones.map(() => true); this.eyeballs = !!opt.eyeballs;
		this.idle = opt.idle !== false;
		this.listener = opt.listener || [20, 0, 70]; // where the one he looks at stands: yaw, pitch, distance
		this.sum = new Float64Array(def.bones.length * 6);
		this.reset(opt.seed || 7);
	}
	has_(n) { return n in this.def.poses; }
	reset(seed) {
		const st = this.st = { random: (0x9E3779B9 ^ Math.imul(seed, 2654435761 | 0)) >>> 0 || 1, now: 0, clock: 0, lineAt: 0, line: false, nextE: 0, nextD: 0, jaw: z9(), jawSpeed: z9(), lips: z9(), lipsSpeed: z9(),
			nostril: [z3(), z3()], expression: newBlend(), expressionOfLine: false, layer: newBlend(), nextBlink: 0, blinkStart: -1000, blinkLength: 150, blinkDepth: 1, secondBlink: 0, lastBlink: -100000,
			mood: null, oldMood: null, moodWeight: 0, oldMoodWeight: 0, moodGoal: 0, moodUntil: 0, phase: [0, 0, 0, 0], tension: 0, eyes: [0, 0], eyesGoal: [0, 0], eyesTau: .012, nextSaccade: 0, glanceUntil: 0,
			vergence: 0, eyeballsAt: [0, 0], talking: false, talkingSince: 0, sounding: false, quietSince: 0, pauseBlinked: false, lastShape: X, lastAhead: X, emphasis: 0, energy: 0, headPhase: new Array(8).fill(0),
			drift: z3(), driftSpeed: z3(), beat: z3(), beatSpeed: z3(), beatGoal: z3(), beatUntil: 0, shift: z3(), shiftSpeed: z3(), shiftGoal: z3(), nextShift: 0, lastShift: 0, jitter: z3(), chin: 0, corner: 0, cornerGoal: 0,
			headBase: z3(), headGoal: z3(), head: z3(), headSpeed: z3(), headRate: 6, headFree: 1, gazeOn: false, gazeGoal: [0, 0], gaze: [0, 0], gazeLook: [0, 0], gazeTau: .05, lookAt: false, headNow: z3() };
		st.jaw[X] = st.lips[X] = 1;
		for (let i = 0; i < 4; i++) st.phase[i] = this.rnd() * 100;
		for (let i = 0; i < 8; i++) st.headPhase[i] = this.rnd() * 100;
		const p = this.pr;
		st.nextBlink = ms(this.rnd() * p.blink[1]); st.nextSaccade = this.rnd() * 1500 | 0; st.moodUntil = ms(this.rnd() * p.moodHold[1]);
		this.moods = p.moods.map(m => [this.has_(m[0]) ? m[0] : null, m[1]]);
		this.moodsTotal = p.moods.reduce((a, m) => a + m[1], 0);
	}
	save() { return structuredClone(this.st); }
	load(s) { this.st = structuredClone(s); }
	rnd() { const st = this.st; let s = st.random | 0; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; st.random = s >>> 0; return (s & 0xffffff) / 16777216; }
	side() { return this.rnd() * 2 - 1; }
	of(r) { return r[0] + (r[1] - r[0]) * this.rnd(); }
	start(line) { // a voice line starts now
		const st = this.st; this.line = line; st.line = !!line; st.lineAt = 0; st.nextE = st.nextD = 0;
	}
	shapeAt(at) {
		const l = this.line.lip; let a = 0, b = l.length;
		while (a < b) { const m = (a + b) >> 1; if (at < l[m].ms) b = m; else a = m + 1; }
		return a ? l[a - 1].shape : l[0].shape;
	}
	step(dt) { // seconds
		const st = this.st, pr = this.pr, line = st.line ? this.line : null;
		const was = Math.round(st.now); st.now += dt * 1000; const now = st.now | 0;
		st.clock = (st.clock + dt) % 4096;
		if (line) st.lineAt += dt * 1000;
		const tracked = !!line && line.lip.length > 0 && st.lineAt < line.length;
		const fr = { now, dt, tracked, talking: tracked, shape: X };
		this.mouth(fr, tracked); this.expressions(fr, line); this.words(fr);
		if (this.idle) this.moveEyes(fr);
		this.moveMood(fr); this.direct(fr);
		const blink = this.lids(fr);
		this.movesHead = pr.visDynamics[0] > 0 && this.idle;
		if (this.movesHead) this.moveHead(fr);
		const h = st.headNow;
		for (let i = 0; i < 3; i++) h[i] = this.movesHead ? st.drift[i] + st.beat[i] + st.shift[i] * st.headFree + st.jitter[i] + st.head[i] : 0;

		const sum = this.sum.fill(0), P = this.def.poses;
		for (let i = 0; i < 9; i++) {
			const j = clamp(st.jaw[i], 0, 1), l = clamp(st.lips[i], 0, 1), p = P[SHAPES[i]];
			if (p && (j > .001 || l > .001)) for (const k of p) this.key(k, this.def.bones[k.bone].lip ? l : j);
		}
		for (const b of [st.expression, st.layer]) { this.pose(b.pose, b.weight); this.pose(b.old, b.oldWeight); }
		this.pose('blink', blink);
		if (this.idle && P.look_left) this.looks(fr);
		const idle = this.idle ? 1 - Math.min(1, st.expression.weight) : 0;
		if (idle > 0) {
			const t = st.clock, f = st.phase;
			this.quiet(st.mood, st.moodWeight * idle, fr.talking); this.quiet(st.oldMood, st.oldMoodWeight * idle, fr.talking);
			const one = .5 + .5 * Math.sin(t * .37 + f[0]) * Math.sin(t * .91 + f[1]), two = .5 + .5 * Math.sin(t * .53 + f[2]) * Math.sin(t * 1.27 + f[3]);
			this.quiet('brow_up', (one * pr.micro + st.emphasis * pr.talkEmphasis) * idle, fr.talking);
			this.quiet('brow_in', two * pr.micro * .7 * idle, fr.talking);
			this.quiet('lid_soft', (1 - one) * pr.micro * idle, fr.talking);
		}
		if (this.idle && pr.mouthAsym > 0) {
			const m = pr.mouthAsym * (1 - .5 * Math.min(1, st.expression.weight));
			this.pose('side_l', (st.corner - .5) * 2 * m); this.pose('side_r', (.5 - st.corner) * 2 * m);
		}
		if (this.idle && P.nasal_breath) {
			const i = .5 + .5 * Math.sin(TURN * pr.breath[1] * st.clock + st.headPhase[6]);
			this.pose('nasal_breath', i * i * (.34 + .66 * st.jaw[X]));
		}
		for (let i = 0; i < this.def.bones.length; i++) {
			const n = this.def.bones[i].nostril;
			if (n) { const o = st.nostril[n - 1]; for (let k = 0; k < 3; k++) { const w = sum[i * 6 + 3 + k]; o[k] += (w - o[k]) * ease(dt, Math.abs(w) > Math.abs(o[k]) ? .047 : .102); sum[i * 6 + 3 + k] = o[k]; } }
		}
		if (this.eyeballs) this.turnEyeballs(fr);
	}
	key(k, w) { const s = this.sum, a = k.bone * 6; for (let i = 0; i < 6; i++) s[a + i] += w * k.v[i]; }
	pose(n, w) { const p = n && this.def.poses[n]; if (p && w > .001) for (const k of p) this.key(k, w); }
	quiet(n, w, talking) { const p = n && this.def.poses[n]; if (p && w > .001) for (const k of p) this.key(k, talking && this.def.bones[k.bone].mouth ? w * .15 : w); }
	mouth(fr, tracked) {
		const st = this.st, want = z9();
		if (tracked) { fr.shape = this.shapeAt(st.lineAt); want[fr.shape] = 1; } else want[X] = 1;
		const hz = this.pr.visDynamics;
		if (hz[0] > 0) {
			const contact = want[A] > .5 || want[G] > .5 || want[X] > .5 || st.jaw[A] + st.jaw[G] > .45, q = contact && hz[1] > 0 ? hz[1] / hz[0] : 1;
			run(spring(hz[0] * q, 1, fr.dt), st.jaw, st.jawSpeed, want, 9);
			run(spring((hz[2] > 0 ? hz[2] : hz[0]) * q, hz[3] > 0 ? hz[3] : 1, fr.dt), st.lips, st.lipsSpeed, want, 9);
		} else { const p = ease(fr.dt, .045); for (let i = 0; i < 9; i++) { st.jaw[i] += (want[i] - st.jaw[i]) * p; st.lips[i] = st.jaw[i]; } }
	}
	expressions(fr, line) {
		const st = this.st;
		if (line) {
			const e = line.expressions;
			while (st.nextE < e.length && e[st.nextE].ms <= st.lineAt) { const x = e[st.nextE++]; blendTo(st.expression, x.pose === 'none' || !this.has_(x.pose) ? null : x.pose, x.weight, x.blend); st.expressionOfLine = true; }
			if (st.expressionOfLine && st.lineAt > line.length + 500) { st.expressionOfLine = false; st.expression.goal = 0; }
		}
		blendRun(st.expression, fr.dt);
	}
	lids(fr) {
		const st = this.st, pr = this.pr, now = fr.now;
		if (now >= st.nextBlink && this.idle) {
			st.blinkStart = st.lastBlink = now; st.blinkLength = Math.max(60, this.of(pr.blinkLen) | 0);
			st.blinkDepth = this.rnd() < pr.halfBlink ? .55 + .2 * this.rnd() : 1;
			let gap = this.of(pr.blink);
			if (this.rnd() < .15) gap *= .4;
			st.nextBlink = now + ms(gap);
			st.secondBlink = this.rnd() < pr.doubleBlink ? now + st.blinkLength + 70 + (this.rnd() * 80 | 0) : 0;
		}
		if (st.secondBlink && now >= st.secondBlink) { st.blinkStart = now; st.blinkDepth = 1; st.secondBlink = 0; }
		const at = (now - st.blinkStart) / st.blinkLength;
		if (at >= 0 && at < .35) { const u = at / .35; return st.blinkDepth * u * u * (3 - 2 * u); }
		if (at >= .35 && at < 1) { const u = 1 - (at - .35) / .65; return st.blinkDepth * u * u; }
		return 0;
	}
	moveEyes(fr) {
		const st = this.st, pr = this.pr, now = fr.now, S = pr.saccade;
		if (now >= st.nextSaccade) {
			const glance = this.rnd() < pr.glance[0], size = glance ? pr.glance[1] : S[2];
			if (glance) st.glanceUntil = now + 400 + (this.rnd() * 900 | 0);
			const common = [15.54, 6.46, 17.69, 7.44, 16.80, 7.89, 20.38, 7.79];
			let r = this.rnd() * 99.99, k = 0;
			while (k < 7 && r >= common[k]) r -= common[k++];
			const an = k * .78539816, reach = size * (.4 + (glance ? .6 : .8) * this.rnd()), move = [-Math.sin(an) * reach * .5, -Math.cos(an) * reach], range = [size * .5, size];
			for (let i = 0; i < 2; i++) {
				const from = glance ? 0 : clamp(st.eyesGoal[i], -range[i], range[i]);
				st.eyesGoal[i] = clamp(Math.abs(from + move[i]) > range[i] ? from - move[i] : from + move[i], -range[i], range[i]);
			}
			st.eyesTau = saccadeTo(st.eyes, st.eyesGoal);
			st.nextSaccade = glance ? st.glanceUntil : now + ms(this.of(S));
			if (glance && !st.secondBlink && this.rnd() < .5) st.nextBlink = now + 60;
		} else if (st.glanceUntil && now >= st.glanceUntil) {
			st.glanceUntil = 0; st.eyesGoal[0] *= .15; st.eyesGoal[1] *= .15; st.eyesTau = saccadeTo(st.eyes, st.eyesGoal);
		}
		const p = ease(fr.dt, st.eyesTau), much = st.gazeOn ? .25 : 1;
		for (let i = 0; i < 2; i++) st.eyes[i] += (st.eyesGoal[i] * much - st.eyes[i]) * p;
	}
	moveMood(fr) {
		const st = this.st, pr = this.pr;
		if (this.idle && fr.now >= st.moodUntil && this.moods.length) {
			let next = this.moods[this.moods.length - 1][0], r = this.rnd() * this.moodsTotal;
			for (const m of this.moods) { if (r < m[1]) { next = m[0]; break; } r -= m[1]; }
			if (next !== st.mood) { st.oldMood = st.mood; st.oldMoodWeight = st.moodWeight; st.mood = next; st.moodWeight = 0; }
			st.moodGoal = pr.moodStrength * (.6 + .4 * this.rnd());
			st.moodUntil = fr.now + ms(this.of(pr.moodHold));
		}
		const p = ease(fr.dt, 1.2);
		st.moodWeight += ((this.idle ? st.moodGoal : 0) - st.moodWeight) * p; st.oldMoodWeight -= st.oldMoodWeight * p;
	}
	shiftHead(now) {
		const st = this.st, h = this.pr.headShift;
		let side = st.shiftGoal[1] > 0 ? -1 : 1;
		if (this.rnd() < .3) side = -side;
		st.shiftGoal[0] = h[1] * this.side(); st.shiftGoal[1] = h[0] * side * (.35 + .65 * this.rnd()); st.shiftGoal[2] = h[2] * this.side();
		st.cornerGoal = this.rnd(); st.lastShift = now; st.nextShift = now + ms(this.of(this.pr.shiftGap));
	}
	words(fr) {
		const st = this.st, pr = this.pr, now = fr.now, opens = (a, b) => (b === D || b === C) && (a === A || a === X || a === B);
		let stress = false, headStress = false, energy = 0;
		if (fr.tracked) {
			const ahead = this.shapeAt(st.lineAt + pr.headLead * 1000);
			stress = opens(st.lastShape, fr.shape); headStress = opens(st.lastAhead, ahead); energy = Math.min(1, OPEN[ahead] / .3); st.lastAhead = ahead;
		}
		st.lastShape = fr.shape;
		if (!this.idle) stress = headStress = false;
		if (stress && this.rnd() < .6) st.emphasis = .6 + .4 * this.rnd(); else st.emphasis *= Math.exp(-fr.dt / .35);
		st.energy += (energy - st.energy) * ease(fr.dt, .12);
		if (headStress && this.rnd() < .6) {
			if (now >= st.nextShift) this.shiftHead(now);
			if (now >= st.beatUntil) { st.beatGoal = [pr.nod * (.82 + .18 * this.rnd()), pr.nod * .35 * this.side(), pr.nod * .25 * this.side()]; st.beatUntil = now + 90 + (this.rnd() * 60 | 0); }
		}
		const sounding = fr.talking && fr.shape !== X;
		if (sounding && !st.sounding && this.idle && now - st.quietSince > 300 && now - st.lastShift > 700) this.shiftHead(now);
		if (!sounding && st.sounding) { st.quietSince = now; st.pauseBlinked = false; }
		st.sounding = sounding;
		if (fr.talking && !sounding && !st.pauseBlinked && now - st.quietSince >= 150) {
			st.pauseBlinked = true;
			if (now - st.lastBlink > 900 && this.rnd() < pr.pauseBlink) st.nextBlink = Math.min(st.nextBlink, now);
		}
		if (fr.talking !== st.talking) {
			st.talking = fr.talking;
			if (fr.talking) st.talkingSince = now;
			else if (this.idle && now - st.talkingSince > 800) { st.beatGoal = [pr.nod * .6, 0, 0]; st.beatUntil = now + 260; }
		}
		if (!fr.talking || !this.idle) { const left = Math.exp(-fr.dt / 2); for (let i = 0; i < 3; i++) st.shiftGoal[i] *= left; }
		st.corner += (st.cornerGoal - st.corner) * ease(fr.dt, .5);
	}
	moveHead(fr) {
		const st = this.st, pr = this.pr, t = st.clock, f = st.headPhase, goal = z3(), sin = Math.sin;
		if (this.idle) {
			const slow = [.071, .053, .061], quick = [.19, .137, .163], much = fr.talking ? pr.headTalk : 1;
			for (let i = 0; i < 3; i++) goal[i] = pr.headDrift[i] * much * (.62 * sin(TURN * slow[i] * t + f[i]) + .38 * sin(TURN * quick[i] * t + f[i + 3]));
			goal[0] += pr.headFollow * st.eyesGoal[0]; goal[1] += pr.headFollow * st.eyesGoal[1];
		}
		goal[0] += pr.breath[0] * sin(TURN * pr.breath[1] * t + f[6]);
		st.chin += ((fr.talking && this.idle ? -.7 : 0) - st.chin) * ease(fr.dt, .6); goal[0] += st.chin;
		const rates = [[1.7, 2.3, 3.1], [1.9, 2.6, 3.4], [1.5, 2.1, 2.9]], axis = [1, 1.3, .7];
		for (let i = 0; i < 3; i++) st.jitter[i] = pr.speechJitter * st.energy * axis[i] * (.5 * sin(TURN * rates[i][0] * t + f[i] * 1.3) + .3 * sin(TURN * rates[i][1] * t + f[i + 3] * 1.7) + .2 * sin(TURN * rates[i][2] * t + f[7] + i));
		if (st.beatUntil && fr.now >= st.beatUntil) { st.beatGoal = z3(); st.beatUntil = 0; }
		run(spring(1.1, 1, fr.dt), st.drift, st.driftSpeed, goal, 3); run(spring(3, 1, fr.dt), st.beat, st.beatSpeed, st.beatGoal, 3); run(spring(Math.max(.1, pr.shiftHz), 1, fr.dt), st.shift, st.shiftSpeed, st.shiftGoal, 3);
	}
	direct(fr) {
		const st = this.st, line = st.line ? this.line : null;
		if (line) {
			const all = line.directions;
			while (st.nextD < all.length && all[st.nextD].ms <= st.lineAt) {
				const d = all[st.nextD++], w = d.words, off = w[0] === 'off' || w[0] === 'none';
				const others = d.kind === 'h' ? 3 : d.kind === 'k' || (d.kind === 'g' && off) ? 1 : 2, timed = w.length > others;
				const m = timed ? Math.max(1, num(w[others])) : d.kind === 'l' ? 300 : 600;
				if (d.kind === 'b') { if (fr.now - st.lastBlink > 250) st.nextBlink = fr.now; }
				else if (d.kind === 'l' && w.length) blendTo(st.layer, off || !this.has_(w[0]) ? null : w[0], num(w[1], .6), m);
				else if (d.kind === 'h') { for (let i = 0; i < 3; i++) st.headBase[i] = st.headGoal[i] = num(w[i]); st.headRate = 3900 / m; }
				else if (d.kind === 'g' && w.length) { st.gazeOn = !off; st.gazeGoal = off ? [0, 0] : [num(w[0]), num(w[1])]; st.gazeTau = timed ? m / 3000 : saccadeTo(st.gaze, st.gazeGoal); }
				else if (d.kind === 'k' && off) { st.lookAt = false; st.gazeOn = false; st.gazeTau = saccadeTau(Math.max(Math.abs(st.gaze[0]), Math.abs(st.gaze[1]))); st.headGoal = [...st.headBase]; }
				else if (d.kind === 'k' && w.length) { st.lookAt = true; st.headRate = 3900 / m; st.gazeTau = saccadeTau(0); }
			}
			if (all.length && st.nextD >= all.length && st.lineAt > line.length + 1100) {
				if (st.lookAt) st.gazeTau = .06;
				st.lookAt = st.gazeOn = false; blendTo(st.layer, null, 0, 900); st.headBase = z3(); st.headGoal = z3(); st.headRate = 3.9 / 1.1; st.line = false;
			}
		}
		if (st.lookAt) {
			const [ly, lp] = this.listener, yaw = clamp(angle180(ly), -70, 70), pitch = clamp(lp, -35, 35);
			st.headGoal = [st.headBase[0] + pitch * .6, st.headBase[1] + yaw * .65, st.headBase[2] - yaw * .05];
			st.gazeOn = true; st.gazeGoal = [clamp(lp - st.headNow[0], -18, 18), clamp(angle180(ly - st.headNow[1]), -22, 22)];
			const miss = Math.max(Math.abs(st.gazeGoal[0] - st.gaze[0]), Math.abs(st.gazeGoal[1] - st.gaze[1]));
			if (miss > 6) st.gazeTau = Math.max(st.gazeTau, saccadeTau(miss)); else if (miss < 1.5) st.gazeTau = saccadeTau(0);
		}
		blendRun(st.layer, fr.dt);
		run(spring(st.headRate / TURN, 1, fr.dt), st.head, st.headSpeed, st.headGoal, 3);
		const p = ease(fr.dt, Math.max(.008, st.gazeTau));
		for (let i = 0; i < 2; i++) { st.gaze[i] += ((st.gazeOn ? st.gazeGoal[i] : 0) - st.gaze[i]) * p; st.gazeLook[i] += ((st.gazeOn && st.lookAt ? st.gazeGoal[i] : 0) - st.gazeLook[i]) * p; }
		const directed = st.lookAt || st.headGoal.some(v => Math.abs(v) > .5);
		st.headFree += ((directed ? .35 : 1) - st.headFree) * ease(fr.dt, .4);
	}
	looks(fr) {
		const st = this.st, P = this.def.poses, pitch = clamp(st.eyes[0] + st.gaze[0], -18, 18) / 10, yaw = clamp(st.eyes[1] + st.gaze[1], -22, 22) / 10;
		const want = st.lookAt ? Math.min(6, 57.29578 * Math.atan(1.1 / Math.max(1, this.listener[2]))) * this.pr.vergence : 0;
		st.vergence += (want - st.vergence) * ease(fr.dt, .1);
		const i = st.vergence / 10, look = (p, w, l, r) => { if (p) for (const k of p) { const g = this.def.bones[k.bone].gaze; this.key(k, Math.max(0, g === 1 ? l : g === 2 ? r : w)); } };
		look(P.look_left, yaw, yaw - i, yaw + i); look(P.look_right, -yaw, i - yaw, -yaw - i); this.pose('look_down', pitch); this.pose('look_up', -pitch);
	}
	turnEyeballs(fr) {
		const st = this.st, want = [0, 0];
		if (st.lookAt) { const p = this.listener[1] - st.headNow[0], y = angle180(this.listener[0] - st.headNow[1]); if (Math.abs(y) <= 60 && Math.abs(p) <= 45) { want[0] = clamp(p, -18, 18); want[1] = clamp(y, -30, 30); } }
		const part = ease(fr.dt, .045), at = [0, 0];
		for (let i = 0; i < 2; i++) { st.eyeballsAt[i] += (want[i] - st.eyeballsAt[i]) * part; at[i] = st.eyeballsAt[i] + (this.idle ? st.eyes[i] + st.gaze[i] - st.gazeLook[i] : 0); }
		const inn = st.lookAt ? Math.min(6, 57.29578 * Math.atan(1.1 / Math.max(1, this.listener[2]))) * this.pr.vergence : 0;
		const p = clamp(at[0], -20, 20), y = clamp(at[1], -32, 32);
		this.eyeballTurn = [[p, y - inn, 0], [p, y + inn, 0]];
	}
	// bone name -> the matrix that goes on top of his animation
	bones() {
		const o = {};
		this.def.bones.forEach((b, i) => { if (this.has[i]) o[b.name.toLowerCase()] = mul(b.base, mul(turnMatrix(this.sum, i * 6), b.inverse)); });
		return o;
	}
	still(poses) { // only these poses: [[name, weight], ...], for pictures
		this.sum.fill(0);
		for (const [n, w] of poses) this.pose(n, w);
		this.st.headNow = z3(); this.eyeballTurn = [z3(), z3()];
	}
}
// what BG_G2SetBoneAngles does with angles for the bones of the neck and the eyes: POSITIVE_X, NEGATIVE_Y, NEGATIVE_Z
function angleMatrix(a, base, inverse) {
	const r = Math.PI / 180, p = a[0] * r, y = a[2] * r, o = a[1] * r;
	const sp = Math.sin(p), cp = Math.cos(p), sy = Math.sin(y), cy = Math.cos(y), sr = Math.sin(o), cr = Math.cos(o);
	const f = [cp * cy, cp * sy, -sp], right = [-sr * sp * cy + cr * sy, -sr * sp * sy - cr * cy, -sr * cp], up = [cr * sp * cy + sr * sy, cr * sp * sy - sr * cy, cr * cp];
	const m = [f[0], -right[0], up[0], 0, f[1], -right[1], up[1], 0, f[2], -right[2], up[2], 0];
	return mul(base, mul(m, inverse));
}
return { SHAPES, OPEN, spring, parseFace, parseProfiles, parseLine, Actor, invert, mul, angleMatrix, clamp, lines, num };
})();
if (typeof module !== 'undefined') module.exports = F9;
