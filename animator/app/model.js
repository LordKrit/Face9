// Characters as the game has them: .npc, .skin, .shader, .glm, .gla, textures. And a small WebGL picture of them.
'use strict';
const KEY = new URLSearchParams(location.search).get('key') || '';
async function api(path, opt = {}) {
	const { body, method } = opt;
	const r = await fetch('/api/' + path, { method: method || (body !== undefined ? 'POST' : 'GET'), body, headers: { 'X-Key': KEY, ...(body !== undefined ? { 'Content-Type': 'application/octet-stream' } : {}) } });
	if (!r.ok && !opt.raw) { let e = r.statusText; try { e = (await r.json()).error || e; } catch (_) { } const x = new Error(e); x.status = r.status; throw x; }
	return r;
}
const E8 = encodeURIComponent;
const Game = {
	files: new Map(), // lower-case name -> [name, pack, size]
	npcs: [], shaders: null, defs: {}, profiles: null, looks: new Map(), skels: {},
	async open() {
		this.files.clear(); this.shaders = null; this.defs = {}; this.skels = {}; this.looks.clear();
		for (const f of ['models/', 'gfx/', 'ext_data/faces/', 'textures/']) for (const x of await (await api('list?in=' + f + '&ends=.glm,.gla,.skin,.jpg,.png,.tga,.face,.txt')).json()) this.files.set(x[0].toLowerCase(), x);
		this.profiles = this.has('ext_data/faces/profiles.txt') ? F9.parseProfiles(await this.text('ext_data/faces/profiles.txt')) : F9.parseProfiles('');
		await this.readNpcs();
	},
	has(n) { return this.files.has(n.toLowerCase()); },
	async bytes(n, max) { return (await api('file?path=' + E8(n) + (max ? '&max=' + max : ''))).arrayBuffer(); },
	async text(n) { return new TextDecoder('latin1').decode(await this.bytes(n)); },
	profileOf(folder) { return this.profiles[folder.toLowerCase()] || this.profiles.default; },
	async defOf(n) {
		n = n.toLowerCase();
		if (!(n in this.defs)) this.defs[n] = this.has('ext_data/faces/' + n + '.face') ? F9.parseFace(await this.text('ext_data/faces/' + n + '.face')) : null;
		return this.defs[n];
	},
	// everybody: the NPCs of the .npc files, and the models nobody of them wears
	async readNpcs() {
		const text = await (await api('cat?in=ext_data/npcs&ends=.npc')).text(), npcs = new Map();
		for (const part of text.split('\x01').slice(1)) {
			const cut = part.indexOf('\n'), t = part.slice(cut + 1).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').match(/"[^"\n]*"|[{}]|[^\s{}"]+/g) || [];
			for (let i = 0; i + 1 < t.length;) {
				const name = t[i].replace(/"/g, '');
				if (t[i + 1] !== '{') { i++; continue; }
				const n = { name, file: part.slice(0, cut) };
				for (i += 2; i < t.length && t[i] !== '}'; i += 2) { const k = t[i].toLowerCase().replace(/"/g, ''); if (t[i + 1] === '}' || t[i + 1] === undefined) { i++; break; } if (!(k in n)) n[k] = t[i + 1].replace(/"/g, ''); }
				i++;
				if (!npcs.has(name.toLowerCase())) npcs.set(name.toLowerCase(), n);
			}
		}
		const all = [], worn = new Set(), DROID = /^(class_)?(assassin_droid|battledroid|droideka|protocol|saber_droid|sbd|vehicle|r2d2|r5d2|gonk|mouse|probe|seeker|sentry|remote|interrogator|mark1|mark2|atst|object|minemonster|howler|rancor|wampa|sand_creature|fish|lizard|swamp|flier2|glider|tauntaun)$/i;
		for (const n of npcs.values()) {
			let m = (n.playermodel || '').toLowerCase();
			if (!m || !this.has('models/players/' + m + '/model.glm')) continue;
			worn.add(m);
			const own = this.has('ext_data/faces/' + m + '.face');
			if (!own && DROID.test(n.class || '')) continue;
			all.push({ id: n.name, title: niceName(n), model: m, skin: n.customskin || '', off: n.surfoff || '', on: n.surfon || '', cls: (n.class || '').replace(/^CLASS_/i, ''), team: (n.playerteam || '').replace(/^TEAM_/i, ''), own, npc: true });
		}
		for (const [f] of this.files) {
			const m = /^models\/players\/([^/]+)\/model\.glm$/.exec(f);
			if (!m || worn.has(m[1]) || m[1][0] === '_') continue;
			const own = this.has('ext_data/faces/' + m[1] + '.face'); if (!own && (this.has('models/players/' + m[1] + '/' + m[1] + '.gla') || this.has('models/players/' + m[1] + '/model.gla') || !this.has('models/players/' + m[1] + '/model_default.skin') && !this.has('models/players/' + m[1] + '/head_a1.skin'))) continue; // (ships, beasts, machines)
			all.push({ id: m[1], title: m[1].replace(/_/g, ' '), model: m[1], skin: '', off: '', on: '', cls: '', team: '', own: this.has('ext_data/faces/' + m[1] + '.face'), npc: false });
		}
		all.sort((a, b) => a.title.localeCompare(b.title));
		this.npcs = all;
	},
	async shader(name) {
		if (!this.shaders) {
			this.shaders = new Map();
			const parts = (await (await api('cat?in=shaders/&ends=.shader')).text()).split('\x01').slice(1);
			for (let k = parts.length - 1; k >= 0; k--) { // the last file wins, as in the game
				const t = parts[k].slice(parts[k].indexOf('\n') + 1).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
				let i = 0; const n = t.length;
				while (i < n) {
					const open = t.indexOf('{', i); if (open < 0) break;
					const nm = t.slice(i, open).trim().split(/\s+/).pop().toLowerCase().replace(/\\/g, '/').replace(/"/g, '');
					let d = 1, j = open + 1;
					while (j < n && d) { const c = t.charCodeAt(j++); if (c === 123) d++; else if (c === 125) d--; }
					if (nm && !this.shaders.has(nm)) this.shaders.set(nm, t.slice(open + 1, j - 1));
					i = j;
				}
			}
		}
		return this.shaders.get(name.toLowerCase().replace(/\.(tga|jpg|png)$/, ''));
	},
	image(n) { // the file of a picture, whatever its ending
		n = n.toLowerCase().replace(/\\/g, '/'); const b = n.replace(/\.(tga|jpg|jpeg|png|dds)$/, '');
		for (const f of [n, b + '.jpg', b + '.png', b + '.tga']) if (/\.(jpg|png|tga)$/.test(f) && this.has(f)) return f;
		return null;
	},
	// what a surface looks like: { image, cull, alpha: 0 none, 1 cut out, 2 blended }
	async look(name) {
		const k = name.toLowerCase();
		if (this.looks.has(k)) return this.looks.get(k);
		const o = { image: null, cull: true, alpha: 0, spec: .12, gloss: 18 }, sh = await this.shader(k);
		if (sh) {
			if (/\bcull\s+(none|disable|twosided)/i.test(sh)) o.cull = false;
			const stages = (sh.match(/\{[^{}]*\}/g) || []).map(s => {
				const map = /\b(?:clampmap|map|oneshotanimmap|animmap\s+[\d.]+)\s+(\S+)/i.exec(s), bl = /\bblendfunc\s+(\S+)(?:[ \t]+(\S+))?/i.exec(s), al = /\balphafunc\s+(\S+)/i.exec(s);
				return { map: map && map[1], blend: bl && (bl[1] + ' ' + (bl[2] || '')).trim().toLowerCase(), alpha: al && al[1], env: /tcgen\s+environment/i.test(s), spec: /specularmap|specmap|rmomap|mosrmap/i.test(s), depth: /\bdepthwrite\b/i.test(s) };
			});
			const good = stages.filter(s => s.map && s.map[0] !== '$' && !s.env && Game.image(s.map));
			const first = good.find(s => !s.blend || s.blend === 'gl_one gl_zero' || s.blend.startsWith('blend') || s.blend.startsWith('gl_src_alpha gl_one_minus')) || good[0];
			if (first) {
				o.image = Game.image(first.map);
				if (first.alpha) o.alpha = 1; else if (first.blend && first.blend !== 'gl_one gl_zero') { o.alpha = /^(add|gl_one gl_one|gl_src_alpha gl_one)$/.test(first.blend) ? 3 : 2; o.depth = first.depth; }
			} else if (stages.length || /surfaceparm\s+nodraw/i.test(sh)) o.image = null;
			if (!first && /surfaceparm\s+nodraw/i.test(sh)) o.skip = true;
		}
		if (!o.image && !o.skip) o.image = Game.image(k);
		this.looks.set(k, o);
		return o;
	},
	async skeleton(path) {
		path = path.toLowerCase().replace(/\.gla$/, '');
		if (this.skels[path]) return this.skels[path];
		if (!this.has(path + '.gla')) { if (path === 'models/players/_humanoid/_humanoid' || !this.has('models/players/_humanoid/_humanoid.gla')) throw new Error('The skeleton ' + path + '.gla is missing.'); return this.skeleton('models/players/_humanoid/_humanoid'); }
		const head = new DataView(await this.bytes(path + '.gla', 100)), ofsFrames = head.getInt32(80, true);
		const n = head.getInt32(84, true), d = new DataView(await this.bytes(path + '.gla', ofsFrames)), sk = { path, bones: [], index: {} };
		for (let i = 0; i < n; i++) {
			const o = 100 + d.getInt32(100 + i * 4, true), f = k => d.getFloat32(o + 72 + k * 4, true), b = { name: cstr(d, o, 64).toLowerCase(), parent: d.getInt32(o + 68, true), base: [], inverse: [] };
			for (let k = 0; k < 12; k++) { b.base.push(f(k)); b.inverse.push(f(12 + k)); }
			sk.index[b.name] = i; sk.bones.push(b);
		}
		const order = [], seen = new Set(), visit = i => { if (seen.has(i)) return; if (sk.bones[i].parent >= 0) visit(sk.bones[i].parent); seen.add(i); order.push(i); };
		for (let i = 0; i < n; i++) visit(i);
		sk.order = order;
		return this.skels[path] = sk;
	},
	async skin(model, skin) { // surface -> shader
		const dir = 'models/players/' + model + '/', map = {};
		let names = ['model_default.skin'];
		if (skin && skin.toLowerCase() !== 'default') names = skin.includes('|') ? skin.split('|').filter(Boolean).map(s => s + '.skin') : ['model_' + skin + '.skin'];
		if (!names.every(n => this.has(dir + n))) names = names.filter(n => this.has(dir + n));
		if (!names.length) names = ['model_default.skin'].filter(n => this.has(dir + n));
		if (!names.length) for (const p of ['head_a1.skin', 'torso_a1.skin', 'lower_a1.skin']) if (this.has(dir + p)) names.push(p);
		for (const n of names) for (const l of (await this.text(dir + n)).split(/[\r\n]+/)) { const c = l.indexOf(','); if (c > 0) map[l.slice(0, c).trim().toLowerCase()] = l.slice(c + 1).trim(); }
		return map;
	}
};
const cstr = (d, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = d.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
// NPC files without a name for the player
const CALLED = { olee: 'Olee Starstone', fangzar: 'Fang Zar', roan_kenobi: 'Roan Shryne', roan_kenobi_robe: 'Roan Shryne (robe)', roan_kenobi_hood: 'Roan Shryne (hood)', palpatine_bf2: 'Emperor Palpatine (BF2)' };
function niceName(n) {
	let t = (n.fullname || '').replace(/\^\d/g, '').trim();
	if (!t || /^@/.test(t)) t = CALLED[n.name.toLowerCase()] || n.name.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
	return t;
}

// ---- pictures ---------------------------------------------------------------------------------------------------------------
function tga(buf) {
	const d = new Uint8Array(buf), type = d[2], w = d[12] | d[13] << 8, h = d[14] | d[15] << 8, bpp = d[16] >> 3, out = new Uint8ClampedArray(w * h * 4);
	let p = 18 + d[0]; const pal = []; const palN = d[5] | d[6] << 8, palB = d[7] >> 3;
	for (let i = 0; i < (d[1] ? palN : 0); i++, p += palB) pal.push([d[p + 2], d[p + 1], d[p], palB > 3 ? d[p + 3] : 255]);
	const px = q => bpp === 1 ? (pal.length ? pal[d[q]] : [d[q], d[q], d[q], 255]) : bpp === 2 ? (v => [(v >> 10 & 31) * 8, (v >> 5 & 31) * 8, (v & 31) * 8, 255])(d[q] | d[q + 1] << 8) : [d[q + 2], d[q + 1], d[q], bpp > 3 ? d[q + 3] : 255];
	const top = d[17] & 32; let i = 0; const n = w * h;
	const put = c => { const y = top ? i / w | 0 : h - 1 - (i / w | 0), o = (y * w + i % w) * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = c[3]; i++; };
	if (type < 9) for (; i < n; p += bpp) put(px(p));
	else while (i < n && p < d.length) { const c = d[p++], k = (c & 127) + 1; if (c & 128) { const v = px(p); p += bpp; for (let j = 0; j < k && i < n; j++) put(v); } else for (let j = 0; j < k && i < n; j++, p += bpp) put(px(p)); }
	return new ImageData(out, w, h);
}
async function picture(file) {
	const b = await Game.bytes(file);
	const magic = new Uint8Array(b, 0, 4);
	if (magic[0] === 0xff && magic[1] === 0xd8 || magic[0] === 0x89 && magic[1] === 0x50) return createImageBitmap(new Blob([b]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
	return tga(b);
}

// ---- the body -----------------------------------------------------------------------------------------------------------------
async function loadCharacter(who) {
	const dir = 'models/players/' + who.model + '/', d = new DataView(await Game.bytes(dir + 'model.glm'));
	if (cstr(d, 0, 4) !== '2LGM') throw new Error(who.model + '/model.glm is no Ghoul2 model.');
	const nSurf = d.getInt32(152, true), ofsLOD = d.getInt32(148, true), sk = await Game.skeleton(cstr(d, 72, 64)), skin = await Game.skin(who.model, who.skin);
	const hier = [];
	for (let i = 0; i < nSurf; i++) { const o = 164 + d.getInt32(164 + i * 4, true); hier.push({ name: cstr(d, o, 64).toLowerCase(), flags: d.getUint32(o + 64, true), shader: cstr(d, o + 68, 64), parent: d.getInt32(o + 136, true) }); }
	const off = who.off.toLowerCase().split(/[\s,+]+/).filter(Boolean), on = who.on.toLowerCase().split(/[\s,+]+/).filter(Boolean);
	const hidden = i => { for (let k = i; k >= 0; k = hier[k].parent) if (off.includes(hier[k].name)) return true; return false; };
	const parts = [], nBones = sk.bones.length;
	for (let i = 0; i < nSurf; i++) {
		const o = ofsLOD + 4 + d.getInt32(ofsLOD + 4 + i * 4, true), g = k => d.getInt32(o + k * 4, true), h = hier[g(1)], nv = g(3), oV = o + g(4), nt = g(5), oT = o + g(6), oB = o + g(8);
		if (!nv || !nt || h.name[0] === '*' || h.flags & 1 || (h.flags & 2 && !on.includes(h.name)) || hidden(g(1))) continue;
		const sh = skin[h.name] || h.shader;
		if (!sh || /^\*?off$/i.test(sh) || sh[0] === '[') continue;
		const look = await Game.look(sh);
		if (look.skip) continue;
		const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), bi = new Uint8Array(nv * 4), bw = new Float32Array(nv * 4), ref = [];
		for (let k = 0; k < g(7); k++) ref.push(d.getInt32(oB + k * 4, true));
		for (let v = 0; v < nv; v++) {
			const q = oV + v * 32;
			for (let k = 0; k < 3; k++) { nor[v * 3 + k] = d.getFloat32(q + k * 4, true); pos[v * 3 + k] = d.getFloat32(q + 12 + k * 4, true); }
			const ui = d.getUint32(q + 24, true), n = (ui >>> 30) + 1; let left = 1;
			for (let k = 0; k < n; k++) { const w = k === n - 1 ? left : (d.getUint8(q + 28 + k) | (ui >>> (12 + 2 * k)) & 0x300) / 1023; left -= w; bi[v * 4 + k] = ref[(ui >>> (5 * k)) & 31] || 0; bw[v * 4 + k] = w; }
			uv[v * 2] = d.getFloat32(oV + nv * 32 + v * 8, true); uv[v * 2 + 1] = d.getFloat32(oV + nv * 32 + v * 8 + 4, true);
		}
		const tri = new Uint16Array(nt * 3); for (let k = 0; k < nt * 3; k++) tri[k] = d.getInt32(oT + k * 4, true);
		parts.push({ name: h.name, shader: sh, look, pos, nor, uv, bi, bw, tri });
	}
	// the face
	const has = n => n in sk.index;
	const own = await Game.defOf(who.model), normal = ['jaw', 'leye', 'ceyebrow', 'ltlip2'].every(has), def = own || (normal ? await Game.defOf('_humanoid') : null);
	const o = { who, sk, parts, def, own: !!own, eyeballs: has('eyeball_l') && has('eyeball_r'), profile: Game.profileOf(who.model), has: def ? def.bones.map(b => has(b.name.toLowerCase())) : [] };
	const at = n => { const b = sk.bones[sk.index[n]]; return b ? [b.base[3], b.base[7], b.base[11]] : null; };
	o.eye = at('eyeball_l') && at('eyeball_r') ? at('eyeball_l').map((v, i) => (v + at('eyeball_r')[i]) / 2) : null;
	// where the head is and how big: from the vertices that hang on the skull and the face
	const face = new Set(def ? def.bones.map(b => sk.index[b.name.toLowerCase()]) : []); for (const n of ['cranium', 'ceyebrow', 'jaw', 'leye', 'reye']) if (has(n)) face.add(sk.index[n]);
	const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], L = [[], [], []];
	for (const p of parts) for (let v = 0; v < p.pos.length / 3; v++) { let w = 0; for (let k = 0; k < 4; k++) if (face.has(p.bi[v * 4 + k])) w += p.bw[v * 4 + k]; if (w > .8) for (let k = 0; k < 3; k++) L[k].push(p.pos[v * 3 + k]); }
	for (let k = 0; k < 3; k++) { L[k].sort((a, b) => a - b); if (L[k].length) { lo[k] = L[k][L[k].length * .01 | 0]; hi[k] = L[k][Math.min(L[k].length - 1, L[k].length * .99 | 0)]; } }
	const cr = at('cranium') || at('head') || [0, 0, 60];
	if (L[0].length < 30) for (let k = 0; k < 3; k++) { lo[k] = cr[k] - 4; hi[k] = cr[k] + 4; }
	const mids = ['leye', 'reye', 'jaw', 'ltlip2', 'rblip2'].map(at).filter(Boolean);
	const mid = mids.length > 3 ? mids.reduce((a, b) => a.map((v, i) => v + b[i] / mids.length), [0, 0, 0]) : lo.map((v, i) => (v + hi[i]) / 2);
	o.centre = [mid[0], mid[1] * .5, L[0].length < 30 ? mid[2] + .3 : (mid[2] + .3) * .45 + (lo[2] + hi[2]) / 2 * .55]; o.size = Math.max(6.5, Math.min(26, Math.max(hi[2] - lo[2], (hi[0] - lo[0]) * 1.1) * .9));
	if (o.eye) o.centre[2] = Math.min(o.centre[2], o.eye[2] - .7); // (a hood is no part of the face)
	if (o.who.model.includes('jabba')) { o.centre = lo.map((v, i) => (v + hi[i]) / 2); o.size = Math.max(...hi.map((v, i) => v - lo[i])); }
	return o;
}
const I34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
// all bones of him, for an actor's face and head: twelve numbers each, a matrix on top of the pose the model was made in
function poseBones(ch, actor, out) {
	const { sk } = ch, over = actor ? actor.bones() : {}, m = F9.mul;
	if (actor) {
		const neck = sk.bones[sk.index.cervical] || sk.bones[sk.index.cranium], h = actor.st.headNow;
		if (neck && (h[0] || h[1] || h[2])) over[neck.name] = F9.angleMatrix(h, neck.base, neck.inverse);
		if (ch.eyeballs && actor.eyeballTurn) ['eyeball_l', 'eyeball_r'].forEach((n, i) => { const b = sk.bones[sk.index[n]]; over[n] = F9.angleMatrix(actor.eyeballTurn[i], b.base, b.inverse); });
	}
	if (ch.arms) for (const [n, s] of [['lhumerus', 1], ['rhumerus', -1]]) if (sk.index[n] !== undefined) { // the arms hang down
		const p = [sk.bones[sk.index[n]].base[3], sk.bones[sk.index[n]].base[7], sk.bones[sk.index[n]].base[11]], a = s * 1.05, c = Math.cos(a), q = Math.sin(a);
		over[n] = [c, 0, q, p[0] - c * p[0] - q * p[2], 0, 1, 0, 0, -q, 0, c, p[2] + q * p[0] - c * p[2]];
	}
	const all = new Array(sk.bones.length);
	for (const i of sk.order) {
		const b = sk.bones[i], up = b.parent >= 0 ? all[b.parent] : I34;
		all[i] = over[b.name] ? m(up, over[b.name]) : up;
		out.set(all[i], i * 12);
	}
	return all;
}

// ---- WebGL --------------------------------------------------------------------------------------------------------------------
const VS = `#version 300 es
in vec3 p; in vec3 n; in vec2 t; in uvec4 bi; in vec4 bw; uniform highp sampler2D bones; uniform mat4 vp; out vec3 N; out vec2 T; out vec3 W;
mat4x3 B(uint i){int x=int(i)*3;vec4 a=texelFetch(bones,ivec2(x,0),0),b=texelFetch(bones,ivec2(x+1,0),0),c=texelFetch(bones,ivec2(x+2,0),0);return mat4x3(a.x,b.x,c.x,a.y,b.y,c.y,a.z,b.z,c.z,a.w,b.w,c.w);}
void main(){mat4x3 m=B(bi.x)*bw.x+B(bi.y)*bw.y+B(bi.z)*bw.z+B(bi.w)*bw.w;W=m*vec4(p,1.);N=mat3(m)*n;T=t;gl_Position=vp*vec4(W,1.);}`;
const FS = `#version 300 es
precision highp float; in vec3 N; in vec2 T; in vec3 W; uniform sampler2D tex; uniform vec3 eye; uniform vec3 key; uniform vec3 fill; uniform vec3 side; uniform int alpha; uniform float two; out vec4 o;
void main(){vec4 c=texture(tex,T);if(alpha==1&&c.a<.5)discard;if(alpha==2&&c.a<.02)discard;vec3 n=normalize(N),v=normalize(eye-W);if(two>.5&&dot(n,v)<0.)n=-n;
vec3 a=pow(c.rgb,vec3(2.2));float k=max(0.,(dot(n,key)+.25)/1.25);k*=k;float f=max(0.,(dot(n,fill)+.5)/1.5);float r=pow(1.-max(dot(n,v),0.),3.)*max(0.,dot(n,side)+.25);
vec3 l=vec3(1.95,1.82,1.66)*k+vec3(.30,.36,.46)*f+vec3(.16,.17,.19);vec3 h=normalize(key+v);float s=pow(max(dot(n,h),0.),26.)*.10*step(0.,dot(n,key));
vec3 q=a*l+vec3(s)+vec3(.55,.65,.8)*r*.35*(a*.7+.06);q=q/(1.+q*.22);o=vec4(pow(q,vec3(1./2.2)),alpha==2||alpha==3?c.a:1.);}`;
class Stage {
	constructor(canvas) {
		this.canvas = canvas; const gl = this.gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
		if (!gl) throw new Error('This browser has no WebGL 2.');
		const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
		const p = this.prog = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
		if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
		this.u = {}; for (const n of ['bones', 'vp', 'tex', 'eye', 'key', 'fill', 'side', 'alpha', 'two']) this.u[n] = gl.getUniformLocation(p, n);
		this.a = {}; for (const n of ['p', 'n', 't', 'bi', 'bw']) this.a[n] = gl.getAttribLocation(p, n);
		this.bonesTex = gl.createTexture(); this.white = this.texture(new ImageData(new Uint8ClampedArray([150, 150, 150, 255]), 1, 1)); this.textures = new Map();
		this.cam = { yaw: 18, pitch: 2, dist: 1, pan: [0, 0] };
	}
	texture(img) {
		const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
		return t;
	}
	async show(ch) { // to the graphics card
		const gl = this.gl, parts = [];
		const files = [...new Set(ch.parts.map(p => p.look.image).filter(Boolean))].filter(f => !this.textures.has(f));
		if (this.textures.size > 60) { for (const t of this.old || []) gl.deleteTexture(t); this.old = [...this.textures.values()]; this.textures.clear(); /* (the one on screen still wears them) */ files.push(...new Set(ch.parts.map(p => p.look.image).filter(Boolean))); }
		await Promise.all([...new Set(files)].map(async f => { try { this.textures.set(f, this.texture(await picture(f))); } catch (e) { console.warn(f, e); } }));
		for (const p of ch.parts) {
			const vao = gl.createVertexArray(), bufs = []; gl.bindVertexArray(vao);
			const buf = (loc, data, n, type, int) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); if (int) gl.vertexAttribIPointer(loc, n, type, 0, 0); else gl.vertexAttribPointer(loc, n, type, false, 0, 0); };
			buf(this.a.p, p.pos, 3, gl.FLOAT); buf(this.a.n, p.nor, 3, gl.FLOAT); buf(this.a.t, p.uv, 2, gl.FLOAT); buf(this.a.bi, p.bi, 4, gl.UNSIGNED_BYTE, true); buf(this.a.bw, p.bw, 4, gl.FLOAT);
			const ib = gl.createBuffer(); bufs.push(ib); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.tri, gl.STATIC_DRAW); gl.bindVertexArray(null);
			parts.push({ vao, bufs, n: p.tri.length, look: p.look, tex: this.textures.get(p.look.image) || this.white });
		}
		parts.sort((a, b) => (a.look.alpha > 1) - (b.look.alpha > 1));
		if (this.parts) for (const p of this.parts) { gl.deleteVertexArray(p.vao); p.bufs.forEach(b => gl.deleteBuffer(b)); }
		this.parts = parts; this.ch = ch; this.bones = new Float32Array(ch.sk.bones.length * 12);
	}
	view(w, h, cam) { // the camera around the head. The model looks along -y, z is up
		const c = this.ch.centre, r = Math.PI / 180, fov = 24 * r, dist = this.ch.size * cam.dist * 1.02 / Math.tan(fov / 2) * Math.max(1, .82 * h / w), y = cam.yaw * r, p = cam.pitch * r;
		const dir = [Math.sin(y) * Math.cos(p), -Math.cos(y) * Math.cos(p), Math.sin(p)], right = [Math.cos(y), Math.sin(y), 0], up = [-Math.sin(p) * Math.sin(y), Math.sin(p) * Math.cos(y), Math.cos(p)];
		const at = c.map((v, i) => v + (right[i] * cam.pan[0] + up[i] * cam.pan[1]) * this.ch.size), eye = at.map((v, i) => v + dir[i] * dist), f = 1 / Math.tan(fov / 2), near = Math.max(.5, dist * .1), far = dist + 200, d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
		const V = [right[0], up[0], dir[0], 0, right[1], up[1], dir[1], 0, right[2], up[2], dir[2], 0, -d(right, eye), -d(up, eye), -d(dir, eye), 1], P = [f * h / w, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0], M = new Float32Array(16);
		for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + j] * V[i * 4 + k]; M[i * 4 + j] = s; }
		return { M, eye, right, up, dir };
	}
	draw(actor, opt = {}) {
		const gl = this.gl, cv = this.canvas, w = opt.w || cv.width, h = opt.h || cv.height; if (!this.ch) return;
		gl.viewport(0, 0, w, h); if (opt.w) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, w, h); }
		gl.clearColor(...(opt.back || [0, 0, 0, 0])); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
		const all = poseBones(this.ch, actor, this.bones); this.lastBones = all;
		gl.useProgram(this.prog); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.bonesTex);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.bones.length / 4, 1, 0, gl.RGBA, gl.FLOAT, this.bones); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		const cam = opt.cam || this.cam, v = this.view(w, h, cam); this.lastView = { ...v, w, h };
		gl.uniform1i(this.u.bones, 1); gl.uniform1i(this.u.tex, 0); gl.uniformMatrix4fv(this.u.vp, false, v.M); gl.uniform3fv(this.u.eye, v.eye);
		const nrm = a => { const l = Math.hypot(...a); return a.map(x => x / l); }, mix = (a, b, c) => nrm(v.right.map((x, i) => x * a + v.up[i] * b + v.dir[i] * c));
		gl.uniform3fv(this.u.key, mix(-.55, .6, .8)); gl.uniform3fv(this.u.fill, mix(.8, .1, .6)); gl.uniform3fv(this.u.side, mix(.8, .5, -.6));
		gl.activeTexture(gl.TEXTURE0); gl.frontFace(gl.CW);
		for (const p of this.parts) {
			if (p.look.cull) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else gl.disable(gl.CULL_FACE);
			gl.uniform1f(this.u.two, p.look.cull ? 0 : 1); gl.uniform1i(this.u.alpha, p.look.alpha);
			if (p.look.alpha > 1) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, p.look.alpha === 3 ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(!!p.look.depth); } else { gl.disable(gl.BLEND); gl.depthMask(true); }
			gl.bindTexture(gl.TEXTURE_2D, p.tex); gl.bindVertexArray(p.vao); gl.drawElements(gl.TRIANGLES, p.n, gl.UNSIGNED_SHORT, 0);
		}
		gl.depthMask(true); gl.bindVertexArray(null); gl.disable(gl.SCISSOR_TEST);
	}
	// a small picture of a pose, as ImageData
	snap(actor, size, cam) {
		const gl = this.gl;
		if (!this.fb || this.fb.size !== size) {
			const f = gl.createFramebuffer(), c = gl.createRenderbuffer(), z = gl.createRenderbuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
			gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA8, size, size); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
			gl.bindRenderbuffer(gl.RENDERBUFFER, z); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.DEPTH_COMPONENT24, size, size); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z);
			const f2 = gl.createFramebuffer(), t = gl.createRenderbuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f2); gl.bindRenderbuffer(gl.RENDERBUFFER, t); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t);
			this.fb = { size, f, f2 };
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb.f); this.draw(actor, { w: size, h: size, cam: cam || { yaw: 14, pitch: 1, dist: .62, pan: [0, 0] }, back: [.118, .125, .137, 1] });
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fb.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fb.f2); gl.blitFramebuffer(0, 0, size, size, 0, 0, size, size, gl.COLOR_BUFFER_BIT, gl.NEAREST);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb.f2); const px = new Uint8Array(size * size * 4); gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		const out = new Uint8ClampedArray(px.length), row = size * 4; for (let y = 0; y < size; y++) out.set(px.subarray((size - 1 - y) * row, (size - y) * row), y * row);
		return new ImageData(out, size, size);
	}
}
