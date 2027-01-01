// From a recording to words, sounds and the voice's melody. The listening is done by the program behind the page (/api/asr, /api/align).
'use strict';
const Speech = (() => {
const VOW = new Set(['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW']);

// ---- names the dictionary of English doesn't have --------------------------------------------------------------------------
const NAMES = {
	'yoda': 'Y OW D AH', 'anakin': 'AE N AH K IH N', 'ani': 'AE N IY', 'skywalker': 'S K AY W AO K ER', 'obiwan': 'OW B IY W AA N', 'kenobi': 'K EH N OW B IY', 'quigon': 'K W AY G AA N', 'jinn': 'JH IH N', 'dooku': 'D UW K UW',
	'sidious': 'S IH D IY AH S', 'plagueis': 'P L EY G AH S', 'maul': 'M AO L', 'tyranus': 'T IH R AE N AH S', 'vader': 'V EY D ER', 'palpatine': 'P AE L P AH T IY N', 'sheev': 'SH IY V', 'padme': 'P AE D M EY', 'amidala': 'AE M IH D AA L AH', 'naboo': 'N AH B UW',
	'jedi': 'JH EH D AY', 'sith': 'S IH TH', 'padawan': 'P AE D AH W AA N', 'lightsaber': 'L AY T S EY B ER', 'lightsabers': 'L AY T S EY B ER Z', 'windu': 'W IH N D UW', 'mace': 'M EY S', 'coruscant': 'K AO R AH S AA N T', 'tatooine': 'T AE T UW IY N', 'mustafar': 'M UW S T AH F AA R',
	'grievous': 'G R IY V AH S', 'droid': 'D R OY D', 'droids': 'D R OY D Z', 'jarjar': 'JH AA R JH AA R', 'binks': 'B IH NG K S', 'gungan': 'G AH NG G AH N', 'gungans': 'G AH NG G AH N Z', 'gunray': 'G AH N R EY', 'viceroy': 'V AY S R OY', 'nute': 'N UW T', 'rune': 'R UW N', 'haako': 'HH AA K OW',
	'ruwee': 'R UW IY', 'jobal': 'JH OW B AA L', 'naberrie': 'N AH B EH R IY', 'roan': 'R OW N', 'shryne': 'SH R AY N', 'olee': 'OW L IY', 'starstone': 'S T AA R S T OW N', 'fang': 'F AE NG', 'zar': 'Z AA R', 'bail': 'B EY L', 'finis': 'F IH N IH S', 'theed': 'TH IY D', 'murkhana': 'M ER K AA N AH',
	'valorum': 'V AH L AO R AH M', 'veruna': 'V EH R UW N AH', 'jabba': 'JH AA B AH', 'hutt': 'HH AH T', 'hutts': 'HH AH T S', 'chewbacca': 'CH UW B AA K AH', 'chewie': 'CH UW IY', 'wookiee': 'W UH K IY', 'wookiees': 'W UH K IY Z', 'solo': 'S OW L OW', 'leia': 'L EY AH', 'organa': 'AO R G AA N AH', 'lando': 'L AE N D OW', 'calrissian': 'K AE L R IH S IY AH N',
	'ahsoka': 'AH S OW K AH', 'tano': 'T AA N OW', 'kyle': 'K AY L', 'katarn': 'K AH T AA R N', 'luke': 'L UW K', 'desann': 'D EH S AE N', 'tavion': 'T AE V IY AA N', 'jerec': 'JH EH R EH K', 'alderaan': 'AO L D ER AA N', 'dagobah': 'D AE G OW B AA', 'hoth': 'HH AO TH', 'endor': 'EH N D AO R', 'bespin': 'B EH S P IH N', 'kashyyyk': 'K AE SH IH K',
	'geonosis': 'JH IY OW N OW S IH S', 'kamino': 'K AH M IY N OW', 'utapau': 'UW T AH P AW', 'midichlorian': 'M IH D IY K L AO R IY AH N', 'midichlorians': 'M IH D IY K L AO R IY AH N Z', 'holocron': 'HH AA L AH K R AA N', 'separatist': 'S EH P R AH T IH S T', 'separatists': 'S EH P R AH T IH S T S', 'ewok': 'IY W AA K', 'ewoks': 'IY W AA K S', 'youngling': 'Y AH NG L IH NG', 'younglings': 'Y AH NG L IH NG Z',
	'fett': 'F EH T', 'boba': 'B OW B AH', 'jango': 'JH AE NG G OW', 'mandalorian': 'M AE N D AH L AO R IY AH N', 'mandalore': 'M AE N D AH L AO R', 'mandalorians': 'M AE N D AH L AO R IY AH N Z', 'mundi': 'M UW N D IY', 'adi': 'AA D IY', 'rey': 'R EY', 'kylo': 'K AY L OW', 'ren': 'R EH N', 'snoke': 'S N OW K', 'starkiller': 'S T AA R K IH L ER', 'galen': 'G EY L EH N', 'marek': 'M EH R EH K', 'kota': 'K OW T AH', 'revan': 'R EH V AH N', 'malak': 'M AE L AH K', 'bastila': 'B AH S T IH L AH', 'malgus': 'M AE L G AH S', 'bane': 'B EY N', 'thrawn': 'TH R AO N', 'tarkin': 'T AA R K IH N', 'krennic': 'K R EH N IH K', 'ventress': 'V EH N T R EH S', 'asajj': 'AH S AA ZH', 'savage': 'S AH V AA ZH', 'opress': 'OW P R EH S', 'korriban': 'K AO R IH B AA N', 'moraband': 'M AO R AH B AE N D', 'damask': 'D AE M AH S K', 'hego': 'HH EY G OW', 'muun': 'M UW N', 'sojourn': 'S OW JH ER N', 'exogol': 'EH K S AH G AO L', 'hmm': 'HH M', 'mm': 'M', 'mmm': 'M', 'ah': 'AA', 'aah': 'AA', 'uh': 'AH', 'um': 'AH M', 'haha': 'HH AA HH AA', 'ha': 'HH AA', 'ugh': 'AH G', 'argh': 'AA R G', 'aargh': 'AA R G', 'huh': 'HH AH', 'sy': 'S AY', 'snootles': 'S N UW T AH L Z', 'cato': 'K EY T OW', 'neimoidia': 'N AY M OY D IY AH', 'neimoidian': 'N AY M OY D IY AH N', 'dathomir': 'D AE TH OW M IH R', 'zabrak': 'Z AE B R AE K', 'twilek': 'T W IY L EH K', 'twileks': 'T W IY L EH K S', 'eriadu': 'EH R IY AA D UW', 'nightsister': 'N AY T S IH S T ER', 'nightsisters': 'N AY T S IH S T ER Z', 'sentry': 'S EH N T R IY', 'reptilian': 'R EH P T IH L IY AH N', 'garen': 'G AA R EH N', 'aks': 'AE K S', 'moe': 'M OW', 'pax': 'P AE K S', 'teem': 'T IY M', 'rancor': 'R AE NG K AO R', 'sarlacc': 'S AA R L AE K', 'kessel': 'K EH S AH L', 'starfighter': 'S T AA R F AY T ER', 'hyperspace': 'HH AY P ER S P EY S', 'hyperdrive': 'HH AY P ER D R AY V', 'blaster': 'B L AE S T ER', 'blasters': 'B L AE S T ER Z', 'stormtrooper': 'S T AO R M T R UW P ER', 'stormtroopers': 'S T AO R M T R UW P ER Z'
};
// what the ears write for them
const HEARD = [[/\b(o[bp]i[ -]?(one|wan|won|juan)|obian)\b/gi, 'Obi-Wan'], [/\b(yodo|yota|yodha|yoga|yuda|yudah|yodah)\b/gi, 'Yoda'], [/\b(an+[ai]k[aei]n?m?|anniken|annekin|ana ?kin|anakim|anican|annakin|an+icken|anakam)\b/gi, 'Anakin'], [/\b(s[ii]?idd?ious|cides|cidias|sidius|sydious|sidias|cidious|insidious(?= (is|has|will|and i)))\b/gi, 'Sidious'],
	[/\b(plagu?is|plagus|plagiis|plageius|play ?gus|plegas|plagueus|pelagius)\b/gi, 'Plagueis'], [/\blord (rader|vater|fader|vaider|waiter)\b/gi, 'Lord Vader'], [/\b(vater|vaider)\b/gi, 'Vader'], [/\bdarth (mall|mole|moll|ball|mul|maw)\b/gi, 'Darth Maul'], [/\b(dark|garth|darf|dart) (vader|maul|sidious|plagueis|tyranus)\b/gi, 'Darth $2'], [/\b(count|lord|master) (duco|do[ck]oo|dukoo?|duku|duker|doku|docu)\b/gi, '$1 Dooku'], [/\b(duku|do+koo|dooko)\b/gi, 'Dooku'], [/\blord (tanus|tyrannus|tiranus|tyrannis|tyrranus)\b/gi, 'Lord Tyranus'], [/\b(tyrannus|tiranus)\b/gi, 'Tyranus'],
	[/\b(roan|rowan|rone|roane) (shrine?|shryne?|shrein|shrines)\b/gi, 'Roan Shryne'], [/\b(oli|olie|ollie|oley|olay|holy|only) star ?stone\b/gi, 'Olee Starstone'], [/\bfang (czar|tsar|tzar|zarr?|sar)\b/gi, 'Fang Zar'], [/\b(bale|bail|bell|bill|veil) (organ|organa|organah|or ?ghana)\b/gi, 'Bail Organa'], [/\b(na ?berr?(y|i|ie)|naberrey|nabarr?(y|ie))\b/gi, 'Naberrie'], [/\b(ru ?wee|roo ?wee|ruwi|rooie|rue we) (?=Naberrie)/gi, 'Ruwee '], [/\b(jo ?ball?|joe ?ball?|jobell?|jo ?bal) (?=Naberrie)/gi, 'Jobal '],
	[/\bqu(ai|i|ite|y)[ -]?(gon|gone|gun|john)\b/gi, 'Qui-Gon'], [/\b(can|ken|kan|kin)[oa]b(i|ee|y|ie)\b/gi, 'Kenobi'], [/\bpad ?(m[ae]y?|mae|may|me|may)\b/gi, 'Padmé'], [/\b(jed ?eye|jed ?i|jetty|jeddi|jedai|jeda)\b/gi, 'Jedi'], [/\bthe (sif|seth|cis|syth|cyth)\b/gi, 'the Sith'], [/\b(sif|cith|syth)\b/gi, 'Sith'], [/\b(light|lights) ?(sa[bv]er|saviour|savior|sabre)(s?)\b/gi, 'lightsaber$3'], [/\b(pad(a|o)? ?(wan|one|won|juan)|patawan|padowan)\b/gi, 'padawan'], [/\b(palpa ?tine|palpitine|palpatin|palpatene|pulpatine)\b/gi, 'Palpatine'], [/\b(na ?boo|nabu|naboo)\b/gi, 'Naboo'], [/\b(corusc?ant|corascant|coruscan|chorus ?ant|correscent|coruscent)\b/gi, 'Coruscant'], [/\b(tatoo?ine|tattooine|tattoo ?een|tatouine)\b/gi, 'Tatooine'], [/\bgeneral (grievance|grievious|grevious|grievus|greevus)\b/gi, 'General Grievous'], [/\bjar ?jar\b/gi, 'Jar Jar'], [/\b(mase|mays) win(du|dew|do)\b/gi, 'Mace Windu'], [/\b(chew ?bacc?a|tubaca)\b/gi, 'Chewbacca'], [/\b(younglings|young ?lings)\b/gi, 'younglings'], [/\b(mandal[oa]re?ian)(s?)\b/gi, 'Mandalorian$2'], [/\bdeath ?star\b/gi, 'Death Star'], [/\b(jabb?ah?) the (hut|hutt|hud)\b/gi, 'Jabba the Hutt'], [/\b(ka ?tarn|catarn)\b/gi, 'Katarn'], [/\b(mustafa|moostafar)\b/gi, 'Mustafar'], [/\b(a ?soka|assoka)\b/gi, 'Ahsoka'], [/\bmidi ?chlor(ian|ean)s?\b/gi, 'midi-chlorians'], [/\bthe force\b/gi, 'the Force'], [/\bviceroy gun ?ray\b/gi, 'Viceroy Gunray'],
	[/\b(ern|en)[ai]kin\b/gi, 'Anakin'], [/\b(twi ?l[aei]c?k?|tw[iy]l[aei][ck]k?)\b/gi, 'Twi\'lek'], [/\b(ar(ia|ea|ya)du|eri ?adoo|aria ?do)\b/gi, 'Eriadu'], [/\b(colossant|connosat|corus[ck]on|corasant|chorusant)\b/gi, 'Coruscant'], [/\btyr+h?en+[iu]s\b/gi, 'Tyranus'], [/\bthe (seeth|seat|seed|sits?)(?= (have|has|had|were|was|are|will|order|lord|code))/gi, 'the Sith'], [/\bis not a (sit|seth|sif)\b/gi, 'is not a Sith'], [/\bnight sister(s?)\b/gi, 'Nightsister$1'], [/\bn[aei]m[oi]d(i|e)an(s?)\b/gi, 'Neimoidian$2'], [/\b(their|the) (at|t|r?ect)il+ian\b/gi, 'the reptilian'], [/\btatoen\b/gi, 'Tatooine'], [/\bblack sun\b/gi, 'Black Sun'], [/\bdarth (silius|cilius|sillius|sidney|cities)\b/gi, 'Darth Sidious'], [/\bdamask (hurdings|hoarding|holding)\b/gi, 'Damask Holdings'], [/\b(park|pax|packs) (steam|teem|team)\b/gi, 'Pax Teem'], [/\b(ax ?m[ou]w|ax ?moe?|acts ?moe)\b/gi, 'Aks Moe'], [/\bthe jedd?i\b/gi, 'the Jedi'], [/\bche[td]i\b/gi, 'Jedi'], [/\b(luplaga|luplagu[ei])'?s\b/gi, 'Plagueis\'s']];
const repair = t => HEARD.reduce((a, [r, w]) => a.replace(r, w), t).replace(/\s+([,.!?;:])/g, '$1').trim().replace(/^[a-z]/, c => c.toUpperCase());

// ---- how an unknown word is said: the small network of g2p-en (Kyubyong Park, Apache 2.0) -------------------------------------
let net = null;
async function loadNet() {
	const b = await (await fetch('g2p.bin')).arrayBuffer(); let p = 0; const o = {};
	for (const [k, r, c] of [['enc_emb', 29, 256], ['enc_w_ih', 768, 256], ['enc_w_hh', 768, 256], ['enc_b_ih', 768], ['enc_b_hh', 768], ['dec_emb', 74, 256], ['dec_w_ih', 768, 256], ['dec_w_hh', 768, 256], ['dec_b_ih', 768], ['dec_b_hh', 768], ['fc_w', 74, 256], ['fc_b', 74]]) {
		if (!c) { o[k] = new Float32Array(b.slice(p, p + r * 4)); p += r * 4; }
		else { const s = new Float32Array(b.slice(p, p + r * 4)), q = new Int8Array(b, p + r * 4, r * c), m = o[k] = []; for (let i = 0; i < r; i++) m.push(Float32Array.from(q.subarray(i * c, i * c + c), v => v * s[i])); p += r * 4 + r * c; }
		p = p + 3 & ~3;
	}
	net = o;
}
const PH = ['<pad>', '<unk>', '<s>', '</s>', 'AA0', 'AA1', 'AA2', 'AE0', 'AE1', 'AE2', 'AH0', 'AH1', 'AH2', 'AO0', 'AO1', 'AO2', 'AW0', 'AW1', 'AW2', 'AY0', 'AY1', 'AY2', 'B', 'CH', 'D', 'DH', 'EH0', 'EH1', 'EH2', 'ER0', 'ER1', 'ER2', 'EY0', 'EY1', 'EY2', 'F', 'G', 'HH', 'IH0', 'IH1', 'IH2', 'IY0', 'IY1', 'IY2', 'JH', 'K', 'L', 'M', 'N', 'NG', 'OW0', 'OW1', 'OW2', 'OY0', 'OY1', 'OY2', 'P', 'R', 'S', 'SH', 'T', 'TH', 'UH0', 'UH1', 'UH2', 'UW', 'UW0', 'UW1', 'UW2', 'V', 'W', 'Y', 'Z', 'ZH'];
async function guess(word) {
	if (!net) await loadNet();
	const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }, sg = x => 1 / (1 + Math.exp(-x)), n = 256;
	const cell = (x, h, e) => { const wi = net[e + '_w_ih'], wh = net[e + '_w_hh'], bi = net[e + '_b_ih'], bh = net[e + '_b_hh'], o = new Float32Array(n); for (let i = 0; i < n; i++) { const r = sg(dot(wi[i], x) + bi[i] + dot(wh[i], h) + bh[i]), z = sg(dot(wi[n + i], x) + bi[n + i] + dot(wh[n + i], h) + bh[n + i]), m = Math.tanh(dot(wi[2 * n + i], x) + bi[2 * n + i] + r * (dot(wh[2 * n + i], h) + bh[2 * n + i])); o[i] = (1 - z) * m + z * h[i]; } return o; };
	let h = new Float32Array(n);
	for (const c of [...word.toLowerCase().replace(/[^a-z]/g, ''), 0]) h = cell(net.enc_emb[c === 0 ? 2 : c.charCodeAt(0) - 94], h, 'enc');
	let x = net.dec_emb[2]; const out = [];
	for (let i = 0; i < 20; i++) { h = cell(x, h, 'dec'); let best = 0, bv = -1e9; for (let k = 0; k < 74; k++) { const v = dot(net.fc_w[k], h) + net.fc_b[k]; if (v > bv) { bv = v; best = k; } } if (best === 3) break; if (best > 3) out.push(PH[best].replace(/\d/, '')); x = net.dec_emb[best]; }
	return out.join(' ') || 'AH';
}

// ---- text ---------------------------------------------------------------------------------------------------------------------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function spell(n) { n = +n; if (!(n < 1e9)) return String(n).split('').map(d => ONES[d] || '').join(' '); if (n < 20) return ONES[n]; if (n < 100) return TENS[n / 10 | 0] + (n % 10 ? ' ' + ONES[n % 10] : ''); if (n < 1000) return ONES[n / 100 | 0] + ' hundred' + (n % 100 ? ' ' + spell(n % 100) : ''); if (n < 1e6) return spell(n / 1000 | 0) + ' thousand' + (n % 1000 ? ' ' + spell(n % 1000) : ''); return spell(n / 1e6 | 0) + ' million' + (n % 1e6 ? ' ' + spell(n % 1e6) : ''); }
const plain = w => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');
// "Yes, Sidious. (looks up) We will..." -> words with their punctuation, and the directions between them
function parseScript(text) {
	const words = [], dirs = [];
	for (const m of text.matchAll(/[\[(]([^\])]*)[\])]|([^\s\[\]()]+)/g)) {
		if (m[1] !== undefined) { const p = /^@\s*([\d.]+)\s*(.*)$/.exec(m[1].trim()); dirs.push({ at: words.length, text: p ? p[2] : m[1].trim(), pin: p ? +p[1] : null }); continue; }
		for (const piece of m[2].replace(/[\u2018\u2019]/g, "'").split(/(?<=[A-Za-z])[\u2014\u2013](?=[A-Za-z])|--/)) {
			if (/\d/.test(piece)) { const say = spell(piece.replace(/[^\d]/g, '').slice(0, 9)).split(' '), end = /[.,;:!?…]+$/.exec(piece); say.forEach((s, i) => words.push({ w: s, key: s, end: i === say.length - 1 && end ? end[0] : '' })); continue; }
			const key = plain(piece); if (!key) { if (words.length && /[.!?,;:…-]/.test(piece)) words[words.length - 1].end += piece; continue; }
			const e = /[.,;:!?…\u2014-]+["'\u201d]*$/.exec(piece); words.push({ w: piece.replace(/^["'\u201c]+|[.,;:!?…"\u201d\u2014-]+$/g, ''), key, end: e ? e[0] : '' });
		}
	}
	return { words, dirs };
}

// ---- the recording ---------------------------------------------------------------------------------------------------------------
function resample(x, from, to) { // windowed sinc
	if (from === to) return x;
	const n = Math.floor(x.length * to / from), o = new Float32Array(n), k = from / to, cut = Math.min(1, to / from) * .94, half = Math.ceil(16 / cut), N = 512, tab = new Float32Array(half * N + 2);
	for (let i = 0; i < tab.length; i++) { const d = i / N, a = Math.PI * d * cut, w = d >= half ? 0 : .5 + .5 * Math.cos(Math.PI * d / half); tab[i] = (i ? Math.sin(a) / a : 1) * w * cut; }
	for (let i = 0; i < n; i++) { const c = i * k, a = Math.max(0, Math.ceil(c - half)), b = Math.min(x.length - 1, Math.floor(c + half)); let s = 0; for (let j = a; j <= b; j++) s += x[j] * tab[Math.abs(j - c) * N + .5 | 0]; o[i] = s; }
	return o;
}
const pcm16 = x => { const o = new Int16Array(x.length); for (let i = 0; i < x.length; i++) o[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))); return o; };
// every 10 ms: loudness, melody, and where somebody speaks. x: 16 kHz
function analyse(x) {
	const hop = 160, n = Math.ceil(x.length / hop), rms = new Float32Array(n), db = new Float32Array(n), f0 = new Float32Array(n);
	for (let i = 0; i < n; i++) { let s = 0; const a = Math.max(0, i * hop - 120), b = Math.min(x.length, i * hop + 280); for (let j = a; j < b; j++) s += x[j] * x[j]; rms[i] = Math.sqrt(s / Math.max(1, b - a)); db[i] = 20 * Math.log10(rms[i] + 1e-6); }
	const sorted = [...db].sort((a, b) => a - b), q = p => sorted[Math.min(n - 1, Math.floor(p * n))] ?? -60, floor = q(.08), top = q(.97), gate = Math.max(floor + Math.min(12, (top - floor) * .35), top - 38);
	const on = new Uint8Array(n); for (let i = 0; i < n; i++) on[i] = db[i] > gate ? 1 : 0;
	const fill = (v, len) => { for (let i = 0; i < n;) { if (on[i] === v) { i++; continue; } let j = i; while (j < n && on[j] !== v) j++; if (j - i < len && i > 0 && j < n) on.fill(v, i, j); i = j; } };
	fill(1, 8); fill(0, 5);
	// melody: autocorrelation at 8 kHz
	const y = resample(x, 16000, 8000), W = 320;
	for (let i = 0; i < n; i += 2) {
		if (!on[i]) continue;
		const c = i * 80; if (c + W * 2 >= y.length) break;
		let e0 = 1e-9; for (let j = 0; j < W; j++) e0 += y[c + j] ** 2;
		let best = 0, lag = 0; const r = [];
		for (let L = 20; L <= 145; L++) { let s = 0, e = 1e-9; for (let j = 0; j < W; j += 2) { s += y[c + j] * y[c + j + L]; e += y[c + j + L] ** 2; } const v = 2 * s / Math.sqrt(e0 * e * 2); r[L] = v; if (v > best) { best = v; lag = L; } }
		if (lag) for (const d of [2, 3]) { const l = Math.round(lag / d); if (l >= 20 && r[l] > best * .92) { lag = l; break; } }
		if (best > .8) { f0[i] = 8000 / lag; if (i + 1 < n) f0[i + 1] = f0[i]; }
	}
	const voiced = [...f0].filter(v => v > 0).map(Math.log2).sort((a, b) => a - b), med = voiced[voiced.length >> 1] || 7, spread = Math.max(.12, 1.48 * (voiced.map(v => Math.abs(v - med)).sort((a, b) => a - b)[voiced.length >> 1] || .15));
	const loud = [...db].filter((_, i) => on[i]).sort((a, b) => a - b), lm = loud[loud.length >> 1] ?? -30, ls = Math.max(3, ((loud[loud.length * .84 | 0] ?? lm) - (loud[loud.length * .16 | 0] ?? lm)) / 2);
	return views({ hop: .01, n, rms, db, f0, on, gate, top, med, spread, lm, ls, dur: x.length / 16000 });
}
const views = o => { const { n, db, f0, on, med, spread, lm, ls } = o; return Object.assign(o, {
		quiet(a, b) { let c = 0, t = 0; for (let i = Math.max(0, a / .01 | 0); i < Math.min(n, b / .01); i++) { c += 1 - on[i]; t++; } return t ? c / t : 1; },
		level(a, b) { let m = -99; for (let i = Math.max(0, a / .01 | 0); i < Math.min(n, Math.max(b, a + .01) / .01); i++) m = Math.max(m, db[i]); return (m - lm) / ls; }, // against the usual loudness of the speaker
		pitch(a, b) { const v = []; for (let i = Math.max(0, a / .01 | 0); i < Math.min(n, b / .01); i++) if (f0[i]) v.push(Math.log2(f0[i])); if (!v.length) return null; v.sort((p, r) => p - r); return (v[v.length >> 1] - med) / spread; },
		pauses(least = .2) { const o = []; for (let i = 0; i < n;) { if (on[i]) { i++; continue; } let j = i; while (j < n && !on[j]) j++; if ((j - i) * .01 >= least || i === 0 || j === n) o.push([i * .01, j * .01]); i = j; } return o; } }); };
// the same recording as if only these parts were his: loudness and melody against his own voice, not against the other one's
function only(an, parts) {
	const on = new Uint8Array(an.n); for (const [a, b] of parts) for (let i = Math.max(0, a / .01 | 0); i < Math.min(an.n, b / .01); i++) on[i] = an.on[i]; const mid = (v, q = .5) => v[Math.min(v.length - 1, v.length * q | 0)], f = [], d = []; for (let i = 0; i < an.n; i++) if (on[i]) { d.push(an.db[i]); if (an.f0[i]) f.push(Math.log2(an.f0[i])); }
	if (d.length < 30) return an; d.sort((a, b) => a - b); f.sort((a, b) => a - b); const med = f.length ? mid(f) : an.med, spread = f.length > 9 ? Math.max(.12, 1.48 * mid(f.map(v => Math.abs(v - med)).sort((a, b) => a - b))) : an.spread;
	return views({ ...an, on, med, spread, lm: mid(d), ls: Math.max(3, (mid(d, .84) - mid(d, .16)) / 2) });
}

// ---- words ---------------------------------------------------------------------------------------------------------------------
async function hear(x, an, tell) { // -> { text, words: [{key, t}] }
	const cuts = [0], ps = an.pauses(.18).map(p => [(p[0] + p[1]) / 2, Math.min(3, p[1] - p[0])]);
	while (an.dur - cuts[cuts.length - 1] > 30) { const a = cuts[cuts.length - 1], c = ps.filter(p => p[0] > a + 9 && p[0] < a + 29).sort((p, q) => q[1] + q[0] * .02 - p[1] - p[0] * .02); cuts.push(c.length ? c[0][0] : a + 26); } // (at the longest pause)
	cuts.push(an.dur);
	let text = ''; const words = [];
	for (let i = 0; i + 1 < cuts.length; i++) {
		tell && tell('Listening', i / (cuts.length - 1));
		const part = x.subarray(cuts[i] * 16000 | 0, cuts[i + 1] * 16000 | 0), r = await (await api('asr', { body: pcm16(part) })).json();
		let w = null;
		for (const [tok, t] of r.tokens) { const s = tok.replace('▁', ' '); if (s[0] === ' ' || !w) words.push(w = { raw: '', t: cuts[i] + t }); w.raw += s.trim(); }
		text += ' ' + r.text.trim();
	}
	return { text: repair(text.trim()), words: words.filter(w => plain(w.raw)).map(w => ({ key: plain(w.raw), t: w.t })) };
}
function near(a, b) { // 0 the same word, 1 another one
	if (a === b) return 0; const n = a.length, m = b.length; let p = Array.from({ length: m + 1 }, (_, i) => i);
	for (let i = 1; i <= n; i++) { const c = [i]; for (let j = 1; j <= m; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c; } return p[m] / Math.max(n, m);
}
function match(words, heard) { // gives every word of the script the time it was heard at, as far as it was
	const n = words.length, m = heard.length, D = Array.from({ length: n + 1 }, () => new Float32Array(m + 1)), B = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
	for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { if (!i && !j) continue; let b = 1e9, k = 0; if (i && j) { b = D[i - 1][j - 1] + near(words[i - 1].key, heard[j - 1].key) * 1.7; k = 0; } if (i && D[i - 1][j] + .8 < b) { b = D[i - 1][j] + .8; k = 1; } if (j && D[i][j - 1] + .8 < b) { b = D[i][j - 1] + .8; k = 2; } D[i][j] = b; B[i][j] = k; }
	const t = new Array(n).fill(null); let i = n, j = m;
	while (i || j) { const k = B[i][j]; if (k === 0) { i--; j--; const d = near(words[i].key, heard[j].key); if (d < .7) t[i] = { t: heard[j].t, sure: d < .34 }; } else if (k === 1) i--; else j--; }
	return t;
}
async function pronounce(words, extra = {}) {
	const say = {}, ask = [];
	for (const w of words) { const k = w.key; if (k in say) continue; const own = extra[k] || NAMES[k] || (/'s$/.test(k) && NAMES[k.slice(0, -2)] ? NAMES[k.slice(0, -2)] + ' Z' : null); say[k] = own; if (!own) ask.push(k); }
	if (ask.length) {
		const known = {}; for (let i = 0; i < ask.length; i += 150) Object.assign(known, await (await api('say?w=' + E8(ask.slice(i, i + 150).join(' ')))).json());
		for (const k of ask) { if (known[k]) { say[k] = known[k]; delete words.__; } else say[k] = await guess(k); }
		for (const k of ask) if (known[k]) say[k] = null; // the program knows it
	}
	return say; // null: from the big dictionary
}
// the sounds of every word, to the hundredth of a second
async function align(x, an, words, heard, extra, tell) {
	if (!words.length) return [];
	const say = await pronounce(words, extra), at = match(words, heard), n = words.length;
	// times for the words that weren't heard: between their neighbours
	const pauses = an.pauses(.16), on = an.on, first = Math.max(0, on.indexOf(1) * .01), last = (on.lastIndexOf(1) + 1) * .01 || an.dur, t = at.map(a => a ? a.t : null);
	for (let i = 0; i < n; i++) if (t[i] === null) { let a = i - 1, b = i; while (b < n && t[b] === null) b++; const ta = a >= 0 ? t[a] : first, tb = b < n ? t[b] : last, k = b - a; for (let j = i; j < b; j++) t[j] = ta + (tb - ta) * (j - a) / k; }
	for (let i = 1; i < n; i++) t[i] = Math.max(t[i], t[i - 1] + .02);
	// cut where somebody holds his breath and the words agree
	const cuts = [[0, 0]]; // [word, second]
	for (const [a, b] of pauses) {
		if (a <= first || b >= last || b - a < .2) continue;
		let i = t.findIndex(v => v > (a + b) / 2 - .02); if (i <= 0) continue; // (the words are heard a little after they begin)
		if (t[i] < b - .12 || t[i - 1] > a + .12) continue;
		if (i > cuts[cuts.length - 1][0]) cuts.push([i, (a + b) / 2]);
	}
	const parts = [];
	for (let k = 0; k < cuts.length; k++) { const e = cuts[k + 1] || [n, an.dur]; parts.push([cuts[k][0], e[0], cuts[k][1], e[1]]); }
	const out = new Array(n); let done = 0;
	const even = (i0, i1, a, b) => { // no model helps: by the number of sounds, where it is loud
		let s = a, e = b; for (const p of pauses) { if (p[0] <= s + .01 && p[1] > s && p[1] < e) s = p[1]; if (p[1] >= e - .01 && p[0] < e && p[0] > s) e = p[0]; }
		const ph = []; for (let i = i0; i < i1; i++) ph.push((say[words[i].key] || NAMES[words[i].key] || 'AH').split(' ')); const all = ph.reduce((q, p) => q + p.length, 0) || 1; let c = s;
		for (let i = i0; i < i1; i++) { const d = (e - s) * ph[i - i0].length / all; out[i] = { s: c, e: c + d, ph: ph[i - i0].map((p, k, q) => ({ p, s: c + d * k / q.length, e: c + d * (k + 1) / q.length })), rough: true }; c += d; }
	};
	const run = async (i0, i1, a, b, depth) => {
		if (i1 <= i0) return;
		const ws = words.slice(i0, i1), own = [...new Set(ws.map(w => w.key))].filter(k => say[k]).map(k => k + ':' + say[k]).join('|');
		const pad = .12, sig = x.subarray(a * 16000 | 0, b * 16000 | 0); let r = null, y = sig;
		if (b - a > .1) { // (a little silence on both sides helps the model)
			y = new Float32Array(sig.length + pad * 32000); for (let k = 0; k < y.length; k++) y[k] = (Math.random() - .5) * 2e-4; for (let k = 0; k < sig.length; k++) y[k + pad * 16000] += sig[k];
			try { r = await (await api('align?text=' + E8(ws.map(w => w.key).join(' ')) + '&say=' + E8(own), { body: pcm16(y) })).json(); } catch (e) { if (e.status !== 422) throw e; }
		}
		const got = r ? r.filter(w => !/^(<|\+|\[)/.test(w.w)) : [];
		if (got.length === ws.length) {
			const o = a - pad, res = got.map(w => ({ s: o + w.s / 100, e: o + (w.s + w.d) / 100, ph: w.p.map(p => ({ p: p[0], s: o + p[1] / 100, e: o + (p[1] + p[2]) / 100 })) }));
			const off = res.reduce((m, w, k) => at[i0 + k] && at[i0 + k].sure ? Math.max(m, Math.abs(at[i0 + k].t - w.s - .1)) : m, 0);
			if (off < .75 || depth > 3 || ws.length < 2) { res.forEach((w, k) => out[i0 + k] = w); done += ws.length; tell && tell('Fitting the sounds', done / n); return; }
		} else if (ws.length < 2 || depth > 5) { even(i0, i1, a, b); done += ws.length; return; }
		// it slipped: in two, at the widest gap the ears heard
		let best = i0 + (ws.length >> 1), bv = -1; for (let i = i0 + 1; i < i1; i++) { const g = t[i] - t[i - 1] - .06 * words[i - 1].key.length - Math.abs(i - (i0 + i1) / 2) * .01; if (g > bv) { bv = g; best = i; } }
		const c = Math.min(b - .05, Math.max(a + .05, t[best] - .09)); await run(i0, best, a, c, depth + 1); await run(best, i1, c, b, depth + 1);
	};
	for (const p of parts) await run(...p, 0);
	return words.map((w, i) => ({ ...w, ...out[i] }));
}
return { VOW, NAMES, repair, guess, plain, parseScript, resample, pcm16, analyse, only, hear, align, near };
})();
