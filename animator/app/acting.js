// From words, sounds and melody to what the face does: mouth shapes, expressions, brows and eyes, head, gaze, blinks.
'use strict';
const Acting = (() => {
const VOW = Speech.VOW, clamp = F9.clamp, r3 = v => Math.round(v * 1000) / 1000;
const mix = (a, b, t) => a + (b - a) * t;

// ---- the mouth ----------------------------------------------------------------------------------------------------------------
// Which shape a sound wants, how open the jaw is for it (0 to 3 rungs of B C D) and whether the lips round. After JALI (Edwards et al. 2016):
// the jaw follows how strongly a vowel is spoken, the lips follow the sound; lips that must meet always meet; rounding starts early.
const VOWEL = { AA: ['D', 3], AE: ['C', 2.6], AH: ['C', 1.6], AO: ['E', 2.4], AW: ['D', 2.9, 'F'], AY: ['D', 2.8, 'B'], EH: ['C', 2], ER: ['E', 1.4], EY: ['C', 1.9, 'B'], IH: ['B', 1.1], IY: ['B', .9], OW: ['E', 2, 'F'], OY: ['E', 2.2, 'B'], UH: ['F', 1.2], UW: ['F', .8] };
const ROUND = new Set(['UW', 'OW', 'UH', 'AO', 'OY', 'W', 'ER', 'R', 'SH', 'CH', 'JH', 'ZH']);
function vowelShape(p, open, first) { // open: 0 whispered .. 1 usual .. 1.6 shouted
	const v = VOWEL[p], [base, amount] = v, h = amount * open;
	if (base === 'F') return h > 1.9 ? 'E' : 'F';
	if (p === 'ER') return h < 1.2 ? 'B' : 'E';
	if (base === 'E') return h < 1.15 ? 'F' : h > 3.6 ? 'D' : 'E';
	return h > 2.35 ? 'D' : h > 1.25 ? 'C' : 'B';
}
// the time a shape's spring takes: Face9 moves the jaw and the lips on springs, so a key has to come that much ahead of the sound
function lagOf(pr) {
	const [j, c, l, d] = pr.visDynamics, W = 6.2831853;
	if (!(j > 0)) return { jaw: .045, contact: .045, lips: .045 };
	const q = c > 0 ? c / j : 1, lh = l > 0 ? l : j, ld = d > 0 ? d : 1;
	return { jaw: 2 / (W * j), contact: 2 / (W * j * q), lips: 2 * Math.min(1, ld) / (W * lh) };
}
function mouth(words, an, pr, style) {
	const lag = lagOf(pr), ph = [];
	words.forEach((w, wi) => w.ph && w.ph.forEach((p, k) => { if (p.p !== 'SIL') ph.push({ ...p, w: wi, first: k === 0, last: k === w.ph.length - 1 }); }));
	if (!ph.length) return [{ t: 0, shape: 'X' }];
	const out = [], put = (t, shape, kind) => out.push({ t, shape, kind }), jawAmount = style.jaw ?? 1, crisp = style.crisp ?? 1, end = ph[ph.length - 1].e;
	for (let i = 0; i < ph.length; i++) {
		const p = ph[i], a = ph[i - 1], b = ph[i + 1], d = p.e - p.s, gapA = a ? p.s - a.e : 9, gapB = b ? b.s - p.e : 9, lv = clamp(an.level(p.s, p.e), -2.5, 2.2);
		if (gapA > .16) { // speech begins: the mouth opens with the breath before the first sound
			if (gapA > .55 && !'MBPFV'.includes(p.p[0])) put(p.s - .24, 'B', 'breath');
		}
		const nextV = () => { for (let k = i + 1; k < ph.length && ph[k].s - ph[k - 1].e < .1; k++) if (VOW.has(ph[k].p)) return ph[k]; return null; };
		if (VOW.has(p.p)) {
			const open = clamp(1 + lv * .22, .5, 1.55) * jawAmount * (d < .055 ? .72 : d < .08 ? .88 : 1), s = vowelShape(p.p, open), off = VOWEL[p.p][2];
			put(p.s - lag.jaw - .02, s, 'vowel');
			if (off && d > .1) put(p.s + d * (p.p === 'AW' || p.p === 'OW' ? .48 : .58) - lag.lips, off === 'B' && open > 1.35 && d > .2 ? 'C' : off, 'glide');
			else if (d > .3) { // a long one goes on moving with the voice
				let t = p.s + .14; const down = { D: 'C', C: 'B', E: 'F' }[s];
				while (down && t < p.e - .12) { const v = an.level(t, t + .05), n = an.level(t + .08, t + .13); if (v - n > .55) { put(t + .02, down, 'hold'); let u = t + .1; while (u < p.e - .1 && an.level(u + .05, u + .1) <= an.level(u, u + .05)) u += .05; if (u < p.e - .1) put(u, s, 'hold'); t = u + .16; } else t += .05; }
			}
		} else switch (p.p) {
		case 'M': case 'B': case 'P': put(p.s - lag.contact - .032, 'A', 'contact'); break;
		case 'F': case 'V': put(p.s - lag.contact - .022, 'G', 'contact'); break;
		case 'W': put(p.s - lag.lips - .03, 'F', 'round'); break;
		case 'L': { const v = nextV(); put(p.s - lag.jaw - .015, d > .055 && lv > -1.6 ? 'H' : 'B', 'tongue'); break; }
		case 'TH': case 'DH': put(p.s - lag.jaw - .01, d > .07 && crisp > .8 ? 'H' : 'B', 'tongue'); break;
		case 'R': { const v = nextV(); const coda = a && VOW.has(a.p) && gapA < .03 && !(b && VOW.has(b.p) && gapB < .03); if (coda) { if (d > .06) put(p.s - lag.jaw, ['AO', 'OW', 'UW', 'UH'].includes(a.p) ? 'F' : 'B', 'near'); } else put(p.s - lag.lips - .01, p.first || (v && ROUND.has(v.p) && v.p !== 'ER') ? 'F' : lv > -.3 ? 'E' : 'B', p.first ? 'round' : 'near'); break; }
		case 'SH': case 'CH': case 'JH': case 'ZH': put(p.s - lag.lips - .01, crisp > .6 ? 'F' : 'B', 'round'); break;
		case 'Y': put(p.s - lag.jaw, 'B', 'near'); break;
		case 'HH': { const v = nextV(); if (v) put(p.s - lag.jaw, vowelShape(v.p, .75 * jawAmount), 'breath'); break; }
		default: { // t d n s z k g ng: teeth nearly together; before a rounded vowel the lips are round already
			const v = nextV(); const round = v && ['UW', 'OW', 'UH', 'AO', 'OY'].includes(v.p) && v.s - p.s < .16, open = a && b && VOW.has(a.p) && VOW.has(b.p) && gapA < .03 && gapB < .03;
			if (round && !'SZ'.includes(p.p)) put(p.s - lag.lips - .01, 'F', 'near'); else put(p.s - lag.jaw - .005, 'B', open && d < .075 ? 'brief' : 'near');
		} }
		if (gapB > .16) { // it ends: relaxed first, then shut
			const rest = p.p === 'M' || p.p === 'B' || p.p === 'P'; if (!rest) put(p.e + .015, 'B', 'end'); put(p.e + (rest ? .1 : Math.min(gapB * .6, .19)), 'X', 'rest');
		}
	}
	out.sort((a, b) => a.t - b.t);
	// what the lips have to do comes first: a contact has its time to shut, what is shorter gives way
	const need = { contact: .072, round: .055, tongue: .05, vowel: .06, glide: .06, near: .045, brief: .03, hold: .06, breath: .08, end: .06, rest: .08 }, rank = { contact: 9, vowel: 6, round: 6, rest: 5, glide: 4, tongue: 4, near: 3, end: 3, breath: 2, hold: 2, brief: 1 };
	let k = out.map(o => ({ ...o, t: Math.max(0, o.t) }));
	// the jaw hardly shuts for a quick t, d, n between two open vowels
	k = k.filter((o, i) => { if (o.kind !== 'brief' || !i || i + 1 >= k.length) return true; const a = k[i - 1].shape, b = k[i + 1].shape; if ('CDEHF'.includes(a) && 'CDEHF'.includes(b) && k[i + 1].t - o.t < .1) { if ('DE'.includes(a) && 'DE'.includes(b)) { o.shape = 'C'; return true; } return false; } return true; });
	for (let pass = 0; pass < 4; pass++) for (let i = 0; i + 1 < k.length; i++) {
		const len = k[i + 1].t - k[i].t; if (len >= need[k[i].kind] - 1e-6) continue;
		if (k[i].kind === 'contact') { const lack = need.contact - len, back = Math.min(lack * .45, i ? Math.max(0, k[i].t - k[i - 1].t - .035) : k[i].t); k[i].t -= back; k[i + 1].t += lack - back; if (i + 2 < k.length && k[i + 1].t > k[i + 2].t - .03) { if (rank[k[i + 1].kind] < rank[k[i + 2].kind]) k.splice(i + 1, 1); else k[i + 2].t = k[i + 1].t + .045; } }
		else if (rank[k[i].kind] < rank[k[i + 1].kind] || len < .028) { if (rank[k[i].kind] > rank[k[i + 1].kind] && k[i + 1].kind !== 'contact') { k[i + 1].t = k[i].t + need[k[i].kind]; } else k.splice(i--, 1); }
	}
	k.sort((a, b) => a.t - b.t);
	const res = []; for (const o of k) { const l = res[res.length - 1]; if (l && l.shape === o.shape) continue; if (l && o.t - l.t < .02) { l.shape = o.shape; continue; } res.push({ t: r3(o.t), shape: o.shape }); }
	if (!res.length || res[0].t > 0) res.unshift({ t: 0, shape: 'X' }); if (res[res.length - 1].shape !== 'X') res.push({ t: r3(end + .2), shape: 'X' });
	return res.filter((o, i) => !i || o.shape !== res[i - 1].shape);
}
// nobody's words are known: by loudness and brightness alone
function mouthByLoudness(an, style) {
	const o = [{ t: 0, shape: 'X' }], row = ['C', 'B', 'E', 'D', 'B', 'C', 'F', 'D', 'A', 'C']; let k = 0, last = -1;
	for (let i = 1; i < an.n - 1; i++) { const t = i * .01; if (!an.on[i]) { if (an.on[i - 1]) o.push({ t: r3(t), shape: 'X' }); continue; } const peak = an.db[i] >= an.db[i - 1] && an.db[i] > an.db[i + 1] && an.level(t, t) > -.8; if (peak && t - last > .12) { let s = row[k++ % row.length]; const l = an.level(t, t) * (style.jaw ?? 1); if (s === 'D' && l < .4) s = 'C'; o.push({ t: r3(Math.max(0, t - .07)), shape: s }, { t: r3(t + .06), shape: 'B' }); last = t; } }
	return o.sort((a, b) => a.t - b.t).filter((x, i, q) => !i || x.shape !== q[i - 1].shape);
}

// ---- what he feels: the words ------------------------------------------------------------------------------------------------------
const FEEL = {
	anger: 'hate:3 hatred:3 damn:2 fool:2 fools:2 traitor:3 traitors:3 liar:3 betrayed:2.5 betray:2 betrayal:2 enough:1.5 silence:2.5 how_dare:3 revenge:2.5 vengeance:2.5 enemy:.8 enemies:.8 destroy:1.5 kill:1.5 crush:2 rage:3 fury:3 anger:2 angry:2.5 coward:2.5 filth:2.5 scum:2.5 shut_up:3 get_out:2.5 you_will_pay:3 pay_for:1.5 blame:1.5 fault:1 stop:.8 never:.6 disgrace:2 insolent:2.5 insolence:2.5 imbecile:3 idiot:2.5 stupid:2 war:.5 attack:1 strike:1 fight:.8 impudent:2.5 outrage:2.5 outrageous:2.5 treason:2.5 i_want:.4 you_were:.5 failed:1 failure:1.2',
	menace: 'dark_side:2 darkness:1.5 sith:1 destiny:.8 power:1 unlimited_power:3 powerful:.8 kneel:2.5 submit:2 surrender:1.5 obey:2 die:2 death:1.2 dead:1 suffer:2.5 pain:1 wipe_them_out:3 all_of_them:1 no_mercy:3 mercy:1 last_time:1.5 end:.4 doom:2 perish:2.5 finally:.8 at_last:1.5 soon:.8 inevitable:1.5 apprentice:.7 master:.3 my_lord:.4 execute_order:3 order_sixty:3 weak:1.2 weakness:1.2 pathetic:2 kill_him:2 eliminate:1.8 eliminated:1.8 dispose:1.8 conquer:1.5 empire:.7 rule:.7 crushed:1.8 beg:1.8 afraid:.4 fear:.7 threat:.9 warn:1.5 warning:1.5 consequences:1.5 executed:1.5 slaughter:2 slaughtered:2 blood:1 bleed:1.8 feed:.8 consume:1.2 interfered:1.5 meddling:1.5 deal_with:1.2',
	contempt: 'pathetic:2 fool:1.5 foolish:2 arrogant:2 arrogance:2 weak:1 useless:2 worthless:2.5 petty:2 simple:.7 boy:.8 old_man:1.2 slave:1 inferior:2.5 naive:2 insignificant:2.5 peasant:2 disappointing:2 disappointed:1.5 disappoint:1.5 childish:2 absurd:2 ridiculous:2 unworthy:2.5 beneath:1.5 mere:1 so_called:1.5 incompetent:2.5 incompetence:2.5 little:.4 spare_me:2 clumsy:1.5 random:1 uncivilized:2 lack:.8',
	sad: 'sorry:1.8 lost:1.4 loss:1.6 alone:1.5 died:1.8 death:.6 dead:.8 gone:1.5 grief:2.5 tears:2 cry:2 crying:2 miss:1.2 missed:1 goodbye:2 farewell:2 forgive:1.8 regret:2 failed:1.5 failure:1.2 mourn:2.5 mother:.7 father:.5 brother:.6 loved:1.5 heartbroken:3 breaking_my_heart:3 heart:.7 no_more:1 too_late:1.8 could_not_save:2.5 save_her:1.5 save_him:1.2 nothing_left:2 empty:1.2 tragedy:1.8 ironic:.4 sorrow:2.5 sad:2.2 sadly:2 unfortunately:1.5 remember:.5 once:.3 used_to:.6 buried:1.5 last_words:1.5 wish:.8',
	fear: 'afraid:2.2 fear:1.3 scared:2.5 terrified:3 help:1.8 help_me:2.8 please:1 run:1.5 danger:1.6 dangerous:1.2 hurry:1.6 no_no:2 dont_kill:3 trap:1.6 coming_for:1.8 theyre_here:2.2 escape:1 nightmare:2 nightmares:2 dream:.5 dreams:.7 worse:1 worried:2 worry:1.6 careful:1.4 bad_feeling:2.5 beware:1.8 doomed:2 panic:2.5 monster:1.5 what_is_that:2 get_away:2 impossible:1.2 cant_breathe:3 protect:.7 threat:.8 lose_you:1.8 losing:1.2',
	joy: 'happy:2.2 glad:2 wonderful:2.5 great:.9 excellent:1.3 good:.7 love:1.8 beautiful:2 thank:1.4 thanks:1.4 welcome:1.6 friend:1.2 friends:1.2 congratulations:2.5 yes:.4 laugh:2 fun:1.8 joy:2.5 proud:1.8 victory:1.4 won:1.2 win:.8 celebrate:2.2 marvelous:2.5 splendid:2.2 delighted:2.3 pleasure:1.8 pleased:1.6 hope:1 smile:1.8 amazing:2.2 fantastic:2.3 brilliant:1.6 lovely:2 hello:1.4 hey:.6 hi:1.2 haha:3 ha:2 perfect:1.4 free:.6 home:.5 peace:.7 magnificent:2 incredible:1.5',
	irony: 'ironic:3 irony:3 of_course:1 naturally:1.4 surely:.8 perhaps:.5 interesting:1.2 clever:1.5 amusing:2.5 surprise:1 my_dear:1.4 my_friend:1 dear:.8 i_assure_you:1.5 so_be_it:1.8 good_good:3 everything_is:1 as_planned:2 proceeding:1.5 foreseen:2 exactly_as:1.5 i_love_democracy:3 democracy:1 trust_me:1.6 believe_me:1 not_from_a_jedi:3 tragedy_of:2.5 story:1 have_you_heard:2.5 did_you_ever_hear:2.8 little:.4 trick:1.4 secret:1.2 legend:.8 unnatural:2 curious:1 young:.6 a_pathway_to:2.5 quite:.6 indeed:1.2 beginning:.9 just_the_beginning:2.4 treason_then:3 inevitable:.8 finest:.8 well_well:2.5 how_nice:2',
	doubt: 'maybe:1.4 perhaps:1.5 why:1.4 what:.9 how:.8 who:.8 when:.4 where:.6 strange:1.6 odd:1.6 confused:2 dont_understand:2 understand:.4 not_sure:2 sure:.5 question:1 think:.7 wonder:1.6 suppose:1.2 guess:1.2 seems:.8 seem:.8 sense:.7 feel:.5 disturbance:1.5 suspect:1.6 something:.8 unusual:1.4 hmm:2 clouded:1.6 unclear:1.6 hidden:1 mystery:1.5 really:.8 mean:.4 doubt:1.2',
	resolve: 'must:1.2 will:.35 promise:1.6 duty:1.8 honor:1.6 swear:1.8 fight:.9 protect:1.3 defend:1.4 stand:1 together:.8 believe:1 trust:1 hope:.8 force:.4 jedi:.4 peace:.6 justice:1.6 freedom:1.5 republic:.6 no:.5 not:.3 shall:.8 ready:1.2 now:.4 go:.4 order:.9 orders:.9 command:1 commander:.7 proceed:1.2 begin:.8 prepare:1.2 ensure:1 listen:.9 focus:1 concentrate:1.2 patience:1 train:.8 training:.8 decided:1 contest:.8 knowledge:.7 skills:.8 obvious:.9 important:1 necessary:1.1',
	surprise: 'what:.8 impossible:2 how_can:1.2 cant_be:2.2 unbelievable:2 incredible:1.6 wait:1 you:0 suddenly:1.2 surprise:1.4 no_way:2 oh:1.2 wow:2.5 look:.8 alive:1.4 unexpected:2 shocked:2.5 really:.9 blast_them:.5 i_dont_believe:1.6 its_you:2 anakin:.1',
	disgust: 'disgusting:3 filthy:2.5 vile:2.5 revolting:3 smell:1.8 stench:2.5 ugly:2 horrible:1.8 rotten:2 sick:1.6 sand:1.4 coarse:2 rough:1 irritating:2 gross:2.5 repulsive:3 abomination:2.5 creature:.8 slimy:2 nasty:2',
	pain: 'argh:3 aargh:3 ugh:2.5 hurts:2.5 hurt:1.6 burning:1.8 agony:3 wound:1.5 wounded:1.6 dying:2 cant_breathe:2.5 pain:1.4 suffering:1.6',
	tender: 'love:2 my_love:2.5 darling:2.4 dear:1 gentle:1.6 child:1 daughter:1.4 son:1.2 mother:1 soft:1.4 warm:1.2 safe:1.2 care:1.3 together:1 rest:.8 dream:.6 peace:.8 thank_you:1.4 forgive:1 sleep:.9 calm:1.2 everything_will_be:2 all_right:1 its_okay:2 trust:.7 patience:.8 hillside:1.2 beautiful:1.4',
	lure: 'join:2 join_me:3 imagine:1.8 power:.9 i_can:.7 i_can_teach:2.5 teach:1.2 learn:.9 only_through_me:3 save:.8 help_you:1.6 let_me:.9 come:.7 come_with:1.6 together_we:2.5 offer:1.6 give_you:1.4 secret:1 greatness:2 potential:1.8 destiny:1 fulfill:1.4 trust:.8 ability:.9 abilities:.9 stronger:1 wise:.8 reward:1.5 prize:1.3 gift:1.2 sensation:1.6 feelings:.8 search_your_feelings:2 within_you:1.6'
};
const LEX = new Map(); let LONG = 1;
for (const f in FEEL) for (const e of FEEL[f].split(' ')) { const [w, v] = e.split(':'), k = w.replace(/_/g, ' '); LONG = Math.max(LONG, k.split(' ').length); if (!LEX.has(k)) LEX.set(k, []); LEX.get(k).push([f, +v]); }
const FEELS = Object.keys(FEEL);
const NOT = new Set(['not', 'no', 'never', 'dont', 'wont', 'cannot', 'cant', 'isnt', 'arent', 'didnt', 'doesnt', 'without', 'nothing', 'nor', 'neither', 'wasnt', 'couldnt', 'wouldnt', 'shouldnt', 'aint']);
const FLIP = { joy: 'sad', tender: 'resolve', fear: 'resolve', sad: 'resolve', anger: 'resolve' };

function phrases(words, an) { // what is said in one breath or one thought
	const o = []; let c = null;
	words.forEach((w, i) => {
		const a = words[i - 1], gap = a ? w.s - a.e : 9, stop = a && /[.!?…;]/.test(a.end), comma = a && /[,:\u2014-]/.test(a.end);
		if (!c || (a && (a.voice !== w.voice || !!a.off !== !!w.off)) || gap > .3 || (stop && gap > .02) || (comma && gap > .1 && c.words.length > 2) || c.words.length > 16) o.push(c = { words: [], i: i });
		c.words.push(w);
	});
	o.forEach((p, i) => {
		p.voice = p.words[0].voice || 0; p.off = !!p.words[0].off; p.s = p.words[0].s; p.e = p.words[p.words.length - 1].e; p.text = p.words.map(w => w.w + w.end).join(' '); p.end = p.words[p.words.length - 1].end;
		p.before = i ? p.s - o[i - 1].e : p.s; p.after = i + 1 < o.length ? 0 : an.dur - p.e; if (i) o[i - 1].after = p.before;
		const n = p.words.reduce((s, w) => s + (w.ph ? w.ph.filter(q => VOW.has(q.p)).length : 1), 0), d = Math.max(.1, p.e - p.s);
		p.pitch = an.pitch(p.s, p.e) ?? 0; p.loud = (() => { const v = []; for (let k = p.s / .01 | 0; k < p.e / .01 && k < an.n; k++) if (an.on[k]) v.push(an.db[k]); v.sort((a, b) => a - b); return v.length ? (v[v.length * .7 | 0] - an.lm) / an.ls : 0; })();
		const tail = an.pitch(p.e - Math.min(.35, d * .35), p.e), head = an.pitch(p.s, p.s + d * .5); p.rise = tail !== null && head !== null ? tail - head : 0; p.speed = n / d; // syllables a second
		// the word that carries it: long, loud, high, and no small word
		const small = /^(the|a|an|of|to|in|on|at|is|are|was|were|be|and|or|but|for|with|it|its|that|this|i|we|he|she|they|as|by|his|her|my|our|your|will|have|has|had|from|so|do|does|been|than|then|there)$/;
		let best = -9; p.words.forEach((w, k) => { const v = (small.test(w.key) ? -1.2 : 0) + an.level(w.s, w.e) * .5 + (an.pitch(w.s, w.e) ?? 0) * .35 + Math.min(1.2, (w.e - w.s) * 2) + (LEX.has(w.key) ? .8 : 0) + (k === p.words.length - 1 ? .25 : 0); w.weight = v; if (v > best) { best = v; p.key = k; } });
	});
	return o;
}
function feel(ps, style) {
	let last = {};
	const speeds = ps.map(p => p.speed).sort((a, b) => a - b), usual = speeds[speeds.length >> 1] || 4;
	// a sentence is one thought, also when he breathes in it
	let sent = 0; ps.forEach((p, i) => { if (i && (p.voice !== ps[i - 1].voice || /[.!?…]/.test(ps[i - 1].end) || p.before > 2.5)) sent++; p.sentence = sent; });
	const said = ps.map(p => { const s = {}; for (const f of FEELS) s[f] = 0; const ks = p.words.map(w => w.key.replace(/'/g, '')); p.hits = [];
		for (let i = 0; i < ks.length; i++) for (let n = Math.min(LONG, ks.length - i); n > 0; n--) {
			const hit = LEX.get(ks.slice(i, i + n).join(' ')); if (!hit) continue;
			const no = n === 1 && [1, 2, 3].some(d => NOT.has(ks[i - d]));
			for (const [f, v] of hit) { if (no && FLIP[f]) { s[FLIP[f]] += v * .5; s[f] += v * .15; } else s[f] += v; }
			p.hits.push(i + n - 1); if (n > 1) break;
		}
		const len = Math.sqrt(Math.max(1, ks.length / 5)); for (const f of FEELS) s[f] /= len;
		if (p.mind) for (const f of FEELS) s[f] = s[f] * .22 + p.mind[f] * 3.6; // (what the whole sentence means counts more than single words)
		return s; });
	ps.forEach((p, pi) => {
		const s = { ...said[pi] }; ps.forEach((q, k) => { if (k !== pi && q.sentence === p.sentence) for (const f of FEELS) s[f] += said[k][f] * (p.mind ? .12 : .55); });
		if (/\?/.test(p.end)) { s.doubt += p.mind ? .35 : 1.5; s.surprise += p.pitch > .6 ? .6 : 0; }
		if (/!/.test(p.end)) { s.anger += .6; s.surprise += .3; s.joy *= 1.25; }
		if (/…|\.\.\./.test(p.end)) { s.doubt += .4; s.menace += .3; s.sad += .3; }
		// the voice
		const L = p.loud, H = p.pitch, S = p.speed / usual;
		if (L > .5 && H > .4) { s.anger += (L + H) * .45; s.fear *= 1.3; s.surprise += .25; s.menace *= .8; } else if (L > .5) { s.anger += L * .55; s.resolve += .4; }
		if (L < -.5 && H < .2) { s.menace += .45; s.sad += .35; s.tender += .2; s.anger *= .7; }
		if (H > .7 && L < .5) { s.joy += .2; s.irony += .25; s.doubt += .2; }
		if (S < .72) { s.menace += .35; s.sad += .25; } else if (S > 1.35) { s.fear += .3; s.anger += .2; }
		if (p.rise > .8) s.doubt += .4;
		for (const f of FEELS) { s[f] = s[f] * (1 + (style.bias[f] ?? 0)) + Math.max(0, style.bias[f] ?? 0) * .55; s[f] += (last[f] || 0) * .3 * (p.before > 1.5 ? .4 : 1); }
		if (p.mind && (style.bias.menace || 0) >= .4) { s.menace += s.resolve * .5; s.resolve *= .7; } // (and when he is resolved, it is a threat)
		if (p.mind && (style.bias.menace || 0) >= .4) for (const f of ['fear', 'sad', 'tender', 'pain', 'joy']) if (!(style.bias[f] > 0)) s[f] *= .45; // (a Sith speaks of fear, he does not show it)
		s.calm = (p.mind ? .25 + p.mind.calm * 2.6 : .5) + (style.still ?? .4) * .35;
		const order = Object.entries(s).sort((a, b) => b[1] - a[1]); p.feel = order[0][0]; p.second = order[1][1] > order[0][1] * .55 && order[1][1] > .6 ? order[1][0] : null;
		p.amount = p.feel === 'calm' ? .35 : clamp(.3 + order[0][1] * .17 + Math.max(0, L) * .1, .35, 1); if (p.mind && p.feel !== 'calm') p.amount = Math.max(.3, p.amount * clamp(.62 + Math.max(...FEELS.map(f => p.mind[f])) * .6, .68, 1)); p.scores = s; if (p.voice === (ps.he ?? p.voice)) last = s;
	});
	return ps;
}

// ---- how each feeling looks: brows and eyes while he speaks, the whole face in the pauses, the head, the eyes ------------------------------
const LOOK = {
	calm: { brow: ['eye_intent', 'listen_soft', 'lid_soft'], w: .22, face: ['private_smile', 'listen_soft', 'thoughtful', 'polite_mask', 'neutral', 'neutral'], head: [0, 0, 0], eyes: 'hold' },
	anger: { brow: ['eye_anger', 'eye_sneer', 'eye_anger'], w: .55, face: ['quiet_rage', 'angry', 'cold_warning', 'fury', 'sneer'], big: ['fury', 'shout', 'rage', 'quiet_rage', 'angry'], head: [3.5, 0, 0], eyes: 'hold' },
	menace: { brow: ['eye_narrow', 'eye_heavy', 'eye_intent', 'eye_anger'], w: .5, face: ['menace', 'cold_smile', 'scheming', 'cold_warning', 'plag_scowl'], big: ['menace', 'evilgrin', 'cold_warning'], head: [4.5, 0, 1.5], eyes: 'hold' },
	contempt: { brow: ['eye_sneer_l', 'eye_sneer_r', 'eye_heavy', 'eye_doubt'], w: .5, face: ['disdain', 'contempt', 'superiority', 'dry_irony', 'sneer'], big: ['contempt', 'sneer', 'disdain'], head: [-3.5, 3, 2], eyes: 'down' },
	sad: { brow: ['eye_worry', 'eye_heavy', 'quiet_loss'], w: .5, face: ['quiet_loss', 'sad', 'grief', 'avert', 'conceal'], big: ['grief', 'sad', 'quiet_loss'], head: [6, 0, 2], eyes: 'away' },
	fear: { brow: ['eye_worry', 'eye_wide', 'eye_worry'], w: .55, face: ['uneasy', 'worried', 'afraid', 'dread', 'searching'], big: ['afraid', 'dread', 'fear', 'shock'], head: [-1.5, 0, 0], eyes: 'dart' },
	joy: { brow: ['eye_raise', 'eye_smug', 'cheek_release'], w: .4, face: ['warm_smile', 'close_smile', 'amused', 'smile'], big: ['smile', 'triumph', 'restrained_grin', 'warm_smile'], head: [-2, 0, 2.5], eyes: 'hold' },
	irony: { brow: ['eye_smug', 'eye_doubt', 'eye_brow_l', 'eye_brow_r'], w: .45, face: ['knowing_smirk', 'dry_irony', 'private_smile', 'faintsmirk', 'mocking', 'smirk'], big: ['knowing_smirk', 'evilgrin', 'mocking', 'smirk'], head: [0, 3, 3], eyes: 'aside' },
	doubt: { brow: ['eye_doubt', 'eye_raise', 'eye_brow_l', 'eye_brow_r'], w: .45, face: ['curious', 'suspicious2', 'searching', 'suspicion', 'disbelief', 'thoughtful'], big: ['disbelief', 'curious', 'suspicious'], head: [0, 0, 4], eyes: 'think' },
	resolve: { brow: ['eye_intent', 'eye_anger', 'eye_narrow'], w: .4, face: ['resolve_quiet', 'resolve', 'determined', 'focused', 'listen_hard'], big: ['determined', 'resolve'], head: [2, 0, 0], eyes: 'hold' },
	surprise: { brow: ['eye_wide', 'eye_raise'], w: .55, face: ['realization', 'surprise', 'held_breath', 'disbelief'], big: ['surprise', 'shock', 'realization'], head: [-3, 0, 0], eyes: 'hold' },
	disgust: { brow: ['eye_sneer', 'eye_sneer_l', 'eye_sneer_r'], w: .55, face: ['disgusted', 'sneer', 'disdain', 'displeased'], big: ['disgust', 'disgusted', 'sneer'], head: [-2.5, 5, 2], eyes: 'aside' },
	pain: { brow: ['eye_worry', 'eye_anger'], w: .6, face: ['pained', 'wince', 'grimace', 'pain'], big: ['pain', 'grimace', 'pained'], head: [5, 0, 4], eyes: 'shut' },
	tender: { brow: ['listen_soft', 'eye_raise', 'eye_worry'], w: .35, face: ['warm_smile', 'private_smile', 'listen_soft', 'close_smile'], big: ['warm_smile', 'smile'], head: [1.5, 0, 4], eyes: 'soft' },
	lure: { brow: ['eye_raise', 'eye_brow_l', 'eye_smug', 'eye_brow_r'], w: .42, face: ['temptation', 'bait', 'private_smile', 'false_sympathy', 'knowing_smirk'], big: ['temptation', 'evilgrin', 'knowing_smirk'], head: [2.5, 3, 3.5], eyes: 'hold' }
};
const SAID = { calm: 'calm', anger: 'anger', menace: 'menace', contempt: 'contempt', sad: 'sadness', fear: 'fear', joy: 'joy', irony: 'irony', doubt: 'doubt', resolve: 'resolve', surprise: 'surprise', disgust: 'disgust', pain: 'pain', tender: 'warmth', lure: 'temptation' };
const rngOf = seed => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };

// What each pose of this face does, measured on the .face file: how far it opens or presses the mouth against the widest vowel, how much it moves the brows
const measured = new WeakMap();
function measure(def) {
	if (measured.has(def)) return measured.get(def);
	const size = (pose, mouthOnly) => { let s = 0; for (const k of def.poses[pose] || []) { const b = def.bones[k.bone], m = b.mouth || b.lip; if (m !== mouthOnly) continue; s += (Math.hypot(k.v[0], k.v[1], k.v[2]) * (/jaw/i.test(b.name) ? 3.2 : 1.2)) ** 2 + Math.hypot(k.v[3], k.v[4], k.v[5]) ** 2; } return Math.sqrt(s); };
	const ref = size('D', true) || 1, o = {}; for (const p in def.poses) o[p] = { mouth: size(p, true) / ref, upper: size(p, false) }; measured.set(def, o); return o;
}
const has = (def, p) => p === 'neutral' || p in def.poses;
const speechWeight = (def, pose, w) => { const m = measure(def)[pose]; return m ? Math.min(w, .22 / Math.max(.22, m.mouth) * .95 + .03) : w; }; // so much that the lips still meet

// ---- all of it ----------------------------------------------------------------------------------------------------------------------------
// plan: what a language model (or the user) said about each phrase: [{feel, amount, face, brows, head, eyes}]
function direct({ ps, def, style, an, seed = 1, plan = null, listener = true, strength = 1 }) {
	const rnd = rngOf(seed * 7919 + 13), R = (a, b) => a + (b - a) * rnd(), pick = l => l[Math.floor(rnd() * l.length)], can = l => l.filter(p => has(def, p));
	const layer = [], expr = [], head = [], eyes = [], blink = [], eyesMove = ['look_left', 'gaze'].some(p => p in def.poses) || def.eyeballs, K = clamp((style.intensity ?? 1) * strength, 0, 1.8), still = style.still ?? .4;
	let lastBrow = '', lastFace = '', side = rnd() < .5 ? -1 : 1, hx = 0;
	const base = [style.chin || 0, 0, style.tilt || 0]; let now = [...base];
	const headTo = (t, a, ms) => { const v = a.map((x, i) => r3(clamp(x, [-25, -45, -20][i], [25, 45, 20][i]))); head.push({ t: r3(Math.max(0, t)), p: v[0], y: v[1], r: v[2], ms: Math.round(ms) }); now = a; };
	// the other one speaks: he listens. What he hears shows a little, the eyes stay on the speaker, and now and then he nods, or doesn't
	const HEARS = { anger: ['guarded', 'listen_hard', 'cold_warning'], menace: ['uneasy', 'guarded', 'listen_hard'], contempt: ['guarded', 'cold_warning', 'dry_irony'], sad: ['listen_soft', 'quiet_loss', 'worried'], fear: ['listen_hard', 'worried', 'scrutiny'], joy: ['listen_soft', 'private_smile', 'polite_mask'], irony: ['dry_irony', 'private_smile', 'suspicion'], doubt: ['listen_hard', 'thoughtful', 'curious'], resolve: ['listen_hard', 'resolve_quiet', 'guarded'], surprise: ['realization', 'curious', 'listen_hard'], disgust: ['guarded', 'listen_hard'], pain: ['worried', 'listen_hard'], tender: ['listen_soft', 'quiet_loss', 'private_smile'], lure: ['suspicion', 'temptation', 'listen_hard'], calm: ['listen_soft', 'listen_hard', 'thoughtful'] };
	let heard = '', lastNod = -9;
	const listens = (p, i) => {
		p.shown = p.feel; p.shownAmount = p.amount; const a = ps[i - 1], b = ps[i + 1], d = p.e - p.s, first = his(a) || !a, l = can([...(style.poses && style.poses.listen || []), ...(HEARS[p.feel] || HEARS.calm)]).filter(x => x !== 'neutral'), K2 = clamp(K, .5, 1.3);
		if (first) { headTo(p.s + R(.05, .25), [base[0] * .7 + R(-.5, 1), R(-1.5, 1.5), base[2] + side * R(.5, 2.2) * (1.1 - still)], R(800, 1200)); if (rnd() < .6) blink.push({ t: r3(p.s + R(.1, .4)) }); }
		if (l.length && d > .5) { let f = l[Math.floor(rnd() * Math.min(l.length, 2))]; if (f === heard && l.length > 1 && rnd() < .5) f = l.find(x => x !== f); const o = expr[expr.length - 1], w = r3(clamp((.16 + p.amount * .30) * K2, .1, .55)), t = p.s + Math.min(.6, d * .35); if (o && o.pose === f && t - o.end < 1.2) { o.end = b ? Math.max(p.e, b.s - .2) : p.e + .5; } else expr.push({ t, end: b ? Math.max(p.e, b.s - .2) : p.e + .5, pose: f, w, in: .5, out: .6 }); heard = f; }
		if (/[.!?]/.test(p.end) && d > .6 && p.e - lastNod > 3 && rnd() < .42 * (1.2 - still) + (/\?/.test(p.end) ? .1 : 0)) { const h = [...now], n = R(1.6, 3) * (1.15 - still * .5); headTo(p.e - .05, [h[0] + n, h[1], h[2]], 260); headTo(p.e + .25, h, 480); lastNod = p.e; }
		if (/\?/.test(p.end) && can(['eye_raise', 'eye_doubt']).length) layer.push({ t: p.e - .1, end: p.e + .8, pose: pick(can(['eye_raise', 'eye_doubt'])), w: r3(.28 * K2), in: .25, out: .5 });
		if (d > 2.5 && rnd() < .5 && (style.blink ?? 1) > .35) blink.push({ t: r3(p.s + d * R(.4, .8)) });
	};
	const own = (f, l) => { const s = style.poses && style.poses[f]; const o = s ? can(s) : []; return o.length ? o : can(l); };
	const his = p => p && !p.off && p.voice === (ps.he ?? p.voice);
	ps.forEach((p, i) => {
		if (!his(p)) { if (!p.off) listens(p, i); return; }
		const q = { ...(plan && plan[i] || {}) }; for (const k of ['face', 'brows']) if (!q[k] || !has(def, q[k])) delete q[k]; // (a model can invent names)
		const f = LOOK[q.feel] ? q.feel : p.feel, L = LOOK[f], amount = clamp(q.amount ?? p.amount, 0, 1) * K, next = his(ps[i + 1]) ? ps[i + 1] : null; p.shown = f; p.shownAmount = clamp(q.amount ?? p.amount, 0, 1);
		const start = Math.max(0, p.s - .14), stop = next ? Math.max(p.e + .05, next.s - .16) : p.e + .5;
		// brows and eyelids: held through the phrase, another pose only when the feeling is another
		let brows = q.brows && has(def, q.brows) ? [q.brows] : own(f + '_brow', L.brow); if (!brows.length) brows = can(['narrow', 'brow_in', 'brow_up']);
		if (brows.length) {
			let b = brows[0]; if (brows.length > 1 && (b === lastBrow && rnd() < .55 || rnd() < .3)) b = pick(brows.filter(x => x !== lastBrow)); if (f === lastFace && rnd() < .5 && brows.includes(lastBrow)) b = lastBrow;
			const w = clamp(L.w * (.55 + amount * .75) * (.9 + rnd() * .2), .08, .85), l = layer[layer.length - 1];
			if (l && l.pose === b && start - l.end < .5 && Math.abs(l.w - w) < .12) l.end = stop; else { if (l && l.end > start) l.end = start; layer.push({ t: start, end: stop, pose: b, w: r3(w), in: R(.24, .42), out: .5 }); }
			lastBrow = b;
			// the word that matters lifts or tightens them for a moment, then they go back
			const kw = p.words[p.key], hard = ['anger', 'menace', 'contempt', 'disgust', 'resolve', 'pain'].includes(f), ac = can(hard ? ['eye_narrow', 'eye_anger', 'eye_sneer'] : ['eye_raise', 'eye_brow_l', 'eye_brow_r', 'eye_wide']).filter(x => x !== b), l3 = layer[layer.length - 1];
			if (ac.length && kw.weight > .3 && kw.s - l3.t > .45 && stop - kw.e > .35 && rnd() < 1.05 - still * .7) { const t = kw.s - .13, e = Math.min(stop - .2, kw.e + R(.12, .3)); l3.end = t; layer.push({ t, end: e, pose: ac[Math.floor(rnd() * Math.min(ac.length, hard ? 2 : 3))], w: r3(clamp(w * 1.15 + .08, .15, .85)), in: .15, out: .3 }, { t: e, end: stop, pose: b, w: r3(w * .92), in: .35, out: .5 }); }
			// a question lifts the brows at its end
			if ((/\?/.test(p.end) || p.rise > 1) && p.e - p.s > .6 && has(def, 'eye_raise') && f !== 'anger') { const l2 = layer[layer.length - 1], t = Math.max(p.words[p.words.length - 1].s - .06, l2.t + .25); if (t < stop - .2) { l2.end = t; layer.push({ t, end: stop, pose: 'eye_raise', w: r3(clamp(.35 + amount * .3, .2, .7)), in: .22, out: .45 }); lastBrow = 'eye_raise'; } }
		}
		// the whole face: a little of it colours the words, as much as the lips allow; all of it shows on the word that carries the phrase and in the pause after
		let faces = q.face && has(def, q.face) ? [q.face] : amount > .72 ? own(f, [...(L.big || []), ...L.face]) : own(f, L.face); if (!q.face && faces.length > 1) faces = faces.filter(x => x !== lastFace); faces = faces.filter(x => x !== 'neutral' || f === 'calm');
		const key = p.words[p.key], face = faces.length ? q.face || pick(faces.slice(0, 3)) : null, gap = next ? p.after : ps[i + 1] ? Math.min(1.2, Math.max(.45, p.after)) : Math.min(1.6, Math.max(.7, p.after));
		if (face && face !== 'neutral' && (f !== 'calm' || rnd() < .5) && amount > .12) {
			const loadW = speechWeight(def, face, clamp(.2 + amount * .4, .1, .75)), t0 = f === 'surprise' ? start : Math.max(p.s + .05, key.s - .1), talk = { t: t0, end: p.e - .02, pose: face, w: r3(loadW), in: .26, out: .3 };
			if (p.e - t0 > .3) expr.push(talk);
			if (gap > .42) { const w = clamp(.38 + amount * .52, .2, .95), t = p.e + .04, end = next ? Math.max(t + .3, next.s - .2) : p.e + gap; if (expr.length && expr[expr.length - 1] === talk) talk.end = t; expr.push({ t, end, pose: gap > 1.3 && next && rnd() < .5 ? pick(faces) : face, w: r3(w), in: .24, out: next ? .22 : .55 }); }
			lastFace = face;
		}
		// the head: an attitude for the phrase, a small nod on its word, a shake for a no
		if (rnd() < .5) side = -side;
		const lively = (1.15 - still) * (.7 + amount * .5), hq = Array.isArray(q.head) ? q.head : null, a = hq ? [hq[0] + base[0], hq[1], hq[2] + base[2]] : [base[0] + L.head[0] * (.45 + amount * .65) + R(-1, 1) * lively, side * (Math.abs(L.head[1]) * amount + R(.4, 4.2) * lively), base[2] + (L.head[2] ? side * L.head[2] * (.4 + amount * .7) : R(-1.4, 1.4) * lively)];
		if (!i || p.before > .18 || rnd() < .6 || hq) headTo(p.s - R(.08, .2), a, R(520, 820) * (1 + still * .45));
		const no = p.words.findIndex(w => /^(no|never|not|cannot|nothing|don't|won't|can't|impossible)$/.test(w.key)), short = p.e - p.s < .5;
		if (no >= 0 && (p.words[no].weight > .5 || p.words.length < 4) && rnd() < .75 - still * .4 && !short) { const t = p.words[no].s - .05, d = R(2.4, 4) * (1 - still * .4) * Math.sign(side), h = [...now]; headTo(t, [h[0], h[1] + d, h[2]], 210); headTo(t + .2, [h[0], h[1] - d * .8, h[2]], 270); headTo(t + .47, h, 360); }
		else if (key.weight > .7 && p.words.length > 1 && rnd() < .85 - still * .35) { const h = [...now], d = R(1.8, 3.4) * (.6 + amount * .5) * (1 - still * .3) * (f === 'surprise' || f === 'doubt' ? -1 : 1); headTo(key.s - .09, [h[0] + d, h[1], h[2]], 230); headTo(key.s + .19, h, 420); }
		if (f === 'pain') blink.push({ t: r3(p.s + .1) });
		// the eyes: they hold while he means it and wander while he thinks. They go first, the head after them
		const way = q.eyes || L.eyes, back = next ? next.s - .16 : p.e + gap, room = back - p.e;
		if (eyesMove) {
			const goes = (t, end, pitch, yaw) => { if (end - t > .22) eyes.push({ t: r3(Math.max(0, t)), end: r3(end), p: r3(pitch), y: r3(yaw) }); };
			if (way === 'think' && (p.before > .45 || i === 0) && rnd() < .8) { const e = Math.min(p.s + (p.e - p.s) * .4, key.s - .05); goes(p.s - .22, Math.max(p.s + .25, e), R(-8, -3), side * R(7, 13)); blink.push({ t: r3(Math.max(0, p.s - .2)) }); }
			else if ((way === 'away' || way === 'down') && rnd() < .75) goes(p.s + R(.1, .3), Math.max(p.s + .5, p.e - .1), way === 'away' ? R(6, 10) : R(2, 4), side * R(4, 9));
			else if (way === 'aside' && room > .5) { goes(p.e + .08, back - .05, R(0, 3), side * R(9, 14)); if (rnd() < .5) blink.push({ t: r3(p.e + .08) }); }
			else if (way === 'dart') { let t = p.s + .05, n = 0; while (t < p.e - .35 && n++ < 5) { const d = R(.28, .6); goes(t, t + d, R(-4, 3), side * R(4, 9)); side = -side; t += d + R(.05, .5); } }
			else if (room > .85 && way !== 'soft' && rnd() < .8 - still * .35) { const t = p.e + R(.12, .25); goes(t, back - .05, R(2, 8), side * R(6, 12)); headTo(t + .1, [now[0] + R(.8, 2.2), now[1] + side * R(1, 3), now[2]], 700); if (rnd() < .6) blink.push({ t: r3(t) }); }
		}
		if (room > .3 && rnd() < .55 * (style.blink ?? 1)) blink.push({ t: r3(p.e + R(.06, .18)) });
	});
	if (ps.length) { const e = ps[ps.length - 1].e; headTo(e + .35, [base[0] * .5, 0, base[2] * .5], 1100); }
	// tidy up: one at a time in each row
	const tidy = l => { l.sort((a, b) => a.t - b.t); for (let i = 0; i + 1 < l.length; i++) if (l[i].end > l[i + 1].t) l[i].end = l[i + 1].t; return l.filter(o => o.end - o.t > .12).map(o => { const d = o.end - o.t; o.t = r3(Math.max(0, o.t)); o.end = r3(o.end); o.in = r3(Math.min(o.in || .3, Math.max(.08, d * .6))); o.out = r3(o.out || .3); return o; }); };
	const bl = []; blink.sort((a, b) => a.t - b.t); for (const b of blink) if (!bl.length || b.t - bl[bl.length - 1].t > .9 / Math.max(.3, style.blink ?? 1)) bl.push(b);
	head.sort((a, b) => a.t - b.t);
	return { layer: tidy(layer), expr: tidy(expr), head: head.filter((h, i) => !i || h.t - head[i - 1].t > .05), eyes: (() => { eyes.sort((a, b) => a.t - b.t); for (let i = 0; i + 1 < eyes.length; i++) if (eyes[i].end > eyes[i + 1].t) eyes[i].end = eyes[i + 1].t; return eyes.filter(o => o.end - o.t > .15); })(), blink: bl };
}

// ---- directions in the script: (smirk) (head down 8) (look away) ... as Face9 Direct has them ------------------------------------------------
const LAYERS = { anger: 'eye_anger', angry: 'eye_anger', wide: 'eye_wide', open: 'eye_wide', narrow: 'eye_narrow', squint: 'eye_narrow', heavy: 'eye_heavy', raise: 'eye_raise', intent: 'eye_intent', focus: 'eye_intent', worry: 'eye_worry', worried: 'eye_worry', smug: 'eye_smug', doubt: 'eye_doubt', sneer: 'eye_sneer' };
function direction(text, def) { // -> [{row, ...}] with t = 0 at the word
	const nums = (text.match(/-?(?:\d+(?:\.\d+)?|\.\d+)/g) || []).map(Number), s = text.toLowerCase().replace(/-?(?:\d+(?:\.\d+)?|\.\d+)/g, '').replace(/\.npc/, '').trim(), w = s.split(/[\s,]+/).filter(Boolean), one = (...l) => l.some(x => w.includes(x)); if (!w.length) return null;
	const sign = (r, v) => r.map(x => x ? Math.sign(x) * v : 0), poses = def.poses;
	if (poses[w.join('_')]) return [{ row: poses[w.join('_')] && w[0] === 'eye' ? 'layer' : 'expr', pose: w.join('_'), w: nums[0] ?? .75, len: nums[1] ?? 1.4 }];
	if (/^nods?$/.test(w[0])) return [{ row: 'head', nod: nums[0] ?? 5 }];
	if (/^shakes?$/.test(w[0])) return [{ row: 'head', shake: nums[0] ?? 4 }];
	if (/^blinks?$/.test(w[0])) return [{ row: 'blink' }];
	if (/^(face|look|looks)$/.test(w[0]) && w[1] && !/^(up|down|left|right|away|ahead|back)$/.test(w[1])) return w[1] === 'off' ? [{ row: 'eyes', off: true }] : [{ row: 'eyes', who: w[1] === 'at' ? w[2] || 'player' : w[1], len: nums[0] ?? 0 }];
	if (/^(tilts?|head|lowers?|raises?|turns?)$/.test(w[0]) && !one('brow', 'brows', 'eyebrow')) { let r = one('tilt', 'tilts') ? [0, 0, one('left') ? 8 : -8] : one('down') || /^lower/.test(w[0]) ? [9, 0, 0] : one('up') || /^raise/.test(w[0]) ? [-5, 0, 0] : one('left') ? [0, 14, 0] : one('right') ? [0, -14, 0] : [0, 0, 0]; if (nums.length) r = sign(r, nums[0]); return [{ row: 'head', set: r, ms: nums[1] ?? 650 }]; }
	if (/^(eyes?|gaze|looks?)$/.test(w[0]) && one('up', 'down', 'left', 'right', 'away', 'ahead', 'back')) { if (one('ahead', 'back')) return [{ row: 'eyes', off: true }]; let r = [one('up') ? -10 : one('down') ? 9 : one('away') ? 5 : 0, one('left') ? 13 : one('right') ? -13 : one('away') ? 12 : 0]; if (nums.length) r = sign(r, nums[0]); return [{ row: 'eyes', p: r[0], y: r[1], len: nums[1] ?? 1.2 }]; }
	for (const k in LAYERS) if (w.includes(k) && has(def, LAYERS[k]) && (one('eyes', 'eye', 'brow', 'brows') || !poses[k])) return [{ row: 'layer', pose: LAYERS[k], w: nums[0] ?? .6, len: nums[1] ?? 2.5 }];
	if (one('brow', 'brows', 'eyebrow', 'eyebrows')) return [{ row: 'layer', pose: 'eye_raise', w: nums[0] ?? .6, len: nums[1] ?? 1.5 }];
	const p = w.find(x => poses[x]); if (p) return [{ row: 'expr', pose: p, w: nums[0] ?? .75, len: nums[1] ?? 1.4 }];
	const near = { smiles: 'smile', smiling: 'smile', smirks: 'smirk', smirking: 'smirk', grins: 'evilgrin', grin: 'evilgrin', frowns: 'frown', scowl: 'plag_scowl', laughs: 'triumph', surprised: 'surprise', disgusted: 'disgust', cries: 'grief', sighs: 'conceal', sigh: 'conceal', furious: 'fury', scared: 'afraid', proud: 'superiority', sinister: 'menace', evil: 'evilgrin', shouts: 'shout', thinks: 'thoughtful', thinking: 'thoughtful' }, m = w.map(x => near[x]).find(x => x && poses[x]);
	return m ? [{ row: 'expr', pose: m, w: nums[0] ?? .75, len: nums[1] ?? 1.4 }] : null;
}
function applyDirections(track, words, dirs, def, dur) {
	const bad = [], same = {}; for (const d of dirs) if (d.pin === null) (same[d.at] = same[d.at] || []).push(d);
	for (const d of dirs) {
		const list = direction(d.text, def); if (!list) { bad.push(d.text); continue; }
		const all = same[d.at] || [], next = words[d.at], from = d.at && words[d.at - 1] ? words[d.at - 1].e + .12 : 0, k = all.indexOf(d);
		// several in a pause follow each other, the last one with the word
		const at = d.pin ?? (next && all.length > 1 && next.s - from > .35 ? from + (next.s - from) * Math.max(0, 1 - (all.length - 1 - k) * Math.min(1 / (all.length - 1), .6 / (next.s - from))) : null) ?? (words[d.at] ? words[d.at].s : words.length ? words[words.length - 1].e + .25 : 0);
		for (const c of list) {
			const t = Math.max(0, at - ({ head: .06, eyes: .13, layer: .13 }[c.row] || 0)), clear = (row, a, b) => { track[row] = track[row].flatMap(o => o.end <= a || o.t >= b ? [o] : [...(o.t < a - .15 ? [{ ...o, end: a }] : []), ...(o.end > b + .25 ? [{ ...o, t: b }] : [])]); };
			if (c.row === 'expr' || c.row === 'layer') { const e = t + c.len; clear(c.row, t, e); track[c.row].push({ t: r3(t), end: r3(e), pose: c.pose, w: c.w, in: .3, out: .45, hand: true }); }
			else if (c.row === 'blink') track.blink.push({ t: r3(t), hand: true });
			else if (c.row === 'eyes') { if (c.off) track.eyes = track.eyes.filter(o => o.t < t).map(o => ({ ...o, end: Math.min(o.end, t) })); else { const e = c.len ? t + c.len : dur; clear('eyes', t, e); track.eyes.push(c.who ? { t: r3(t), end: r3(e), who: c.who, hand: true } : { t: r3(t), end: r3(e), p: c.p, y: c.y, hand: true }); } }
			else if (c.row === 'head') {
				const was = track.head.filter(h => h.t < t).pop() || { p: 0, y: 0, r: 0 }, put = (t, p, y, r, ms) => track.head.push({ t: r3(t), p, y, r, ms, hand: true });
				if (c.nod) { track.head = track.head.filter(h => h.t < t || h.t > t + .6); put(t, was.p + c.nod, was.y, was.r, 220); put(t + .24, was.p, was.y, was.r, 380); }
				else if (c.shake) { track.head = track.head.filter(h => h.t < t || h.t > t + .8); put(t, was.p, was.y + c.shake, was.r, 180); put(t + .2, was.p, was.y - c.shake, was.r, 260); put(t + .46, was.p, was.y, was.r, 320); }
				else { track.head = track.head.filter(h => h.t < t || h.t > t + 1.2); put(t, ...c.set, c.ms); }
			}
		}
	}
	for (const k of ['expr', 'layer', 'eyes', 'head', 'blink']) track[k].sort((a, b) => a.t - b.t);
	return bad;
}

// ---- a language model as the director ------------------------------------------------------------------------------------------------------------
function prompt(ps, who, style, def, note) {
	const f = Object.keys(LOOK).map(k => k).join(', '), poses = Object.keys(def.poses).filter(p => !/^([A-HX]|blink|look_|lag_|side_|nasal|eye_|glance_|eyesclosed|wink_|accent|emphasis|narrow|lid_soft|brow|forehead|ear_|cheek_|smile_breath|dooku_purse)/.test(p));
	const brows = Object.keys(def.poses).filter(p => /^eye_(?!lid)/.test(p));
	return `You are directing the face of a film character while he speaks one voice line. You choose what he feels in each phrase and how it shows.

Character: ${who}. ${style.about || ''}
${note ? 'The scene: ' + note + '\n' : ''}The line, cut into phrases, with how it was spoken (pitch and loudness against his usual voice: 0 is usual, +1 clearly higher or louder, -1 lower or quieter) and the pause after it in seconds:
${ps.map((p, i) => `${i}. "${p.text}"  pitch ${p.pitch.toFixed(1)}, loudness ${p.loud.toFixed(1)}, pause ${Math.min(9, p.after).toFixed(1)}${p.off ? '  (talk between the takes, not part of the scene)' : p.voice !== (ps.he ?? p.voice) ? '  (the OTHER one says this, your character only listens: give calm, 0)' : ''}`).join('\n')}

Think about what he wants from the listener, what he hides, and where the thought turns. Good film acting is restrained: most phrases sit between .3 and .6, one or two moments go higher. The same expression twice in a row is dull. The face often says something other than the words.

Answer with JSON only, no other text: {"phrases":[ ... ]} with exactly ${ps.length} entries in order, each
{"i":number, "feel":one of [${f}], "amount":0 to 1, "face":one of [${poses.join(', ')}], "brows":one of [${brows.join(', ')}], "head":[down degrees -8..10, to his left -12..12, tilt -6..6], "eyes":one of [hold, away, aside, think, down, dart, soft]}`;
}
function readPlan(text, n) {
	const t = text.replace(/<think>[\s\S]*?<\/think>/g, ''), a = t.indexOf('{'), b = t.lastIndexOf('}'); let j;
	const l = t.indexOf('['); try { j = JSON.parse(l >= 0 && (l < a || a < 0) ? t.slice(l, t.lastIndexOf(']') + 1) : t.slice(a, b + 1)); } catch (e) { throw new Error('That answer is no JSON.'); }
	const p = Array.isArray(j) ? j : j.phrases; if (!Array.isArray(p) || !p.length) throw new Error('That answer has no phrases.');
	const o = new Array(n).fill(null); p.forEach((x, k) => { const i = Number.isInteger(x.i) ? x.i : k; if (i >= 0 && i < n) o[i] = { feel: x.feel, amount: typeof x.amount === 'number' ? x.amount : undefined, face: x.face, brows: x.brows, head: Array.isArray(x.head) && x.head.length === 3 && x.head.every(v => typeof v === 'number') ? x.head : undefined, eyes: x.eyes }; });
	return o;
}
return { mouth, mouthByLoudness, phrases, feel, direct, direction, applyDirections, prompt, readPlan, measure, speechWeight, LOOK, SAID, FEELS, lagOf };
})();
