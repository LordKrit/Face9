# File formats

All files are plain text and live in pk3s like any other Movie Duels data.

## ext_data/faces/&lt;model folder&gt;.face

One per model folder (`models/players/<folder>/model.glm` → `<folder>.face`).

```
face 1
bone <name> <12 floats: the bone's base pose, 3x4 row-major>
...
pose <name>
<bone> rx ry rz tx ty tz        local rotation (axis * angle, radians) and translation, in the bone's own frame
...
end
```

- The engine sums the active poses per bone (weights × rotation vector, weights × translation) and sets the result on the bone
  every frame (`base * L * base⁻¹`). Pure translations blend exactly; keep big rotations off bones whose pivot is far from the
  skin they move.
- Visemes (Rhubarb letters): `A` m/b/p, `B` most consonants, `C` e, `D` a, `E` o, `F` oo/w, `G` f/v, `H` l, `X` rest.
- `blink` closes both eyes; `look_left/right/up/down` drive gaze on rigs without eyeball bones; `side_l`/`side_r` lift one mouth
  corner (`mouthAsym`); `lag_*` poses are articulation helpers used by `e` cues.
- Everything else is an expression or a layer pose (`angry`, `smirk`, `menace`, `eye_anger`, `eye_heavy`, …), usable by
  `faceexpr`, profile moods, `.lip` `e` cues and `.dir` `l` cues.
- Bones may be any bones of the model's skeleton; the stock face bones work too (`jaw`, `ltlip2` `rtlip2` `lblip2` `rblip2`,
  `ceyebrow`, `leye` `reye`).

## &lt;sound&gt;.lip

Next to the voice sound, same name, `.lip` extension. Loaded when that sound starts on a character's voice channel.

```
0.000	X               seconds <tab> viseme letter (Rhubarb TSV)
0.503	F
e 1.20 smirk 0.8 300    expression cue: e <seconds> <pose|none> [weight 1] [blend ms 300]
# comment
```

Visemes are reached through springs (`visDynamics` in the profile): jaw, lips and contacts each have their own rate, so the
track can be a plain Rhubarb output; `tools/performance.py` shapes it further (eased openings, held vowels, phrase ends).

## &lt;sound&gt;.dir (Face9 Direct)

Optional, next to the `.lip`. Times in seconds from the start of the sound; the last number of a cue is its transition time in ms.

```
l <t> <pose|none> [weight .6] [ms]      eye / brow layer pose on top of speech (never touches the mouth)
h <t> <pitch> <yaw> <roll> [ms]         head attitude (degrees), critically damped
g <t> <pitch> <yaw> [ms] | g <t> off    eye gaze offset
k <t> <who|off> [ms]                    look at someone: the eyes jump there at once, the head follows ~65 %
b <t>                                   blink
```

About 1.2 s after the line ends everything eases back to neutral. `tools/face9direct.py` writes these from a script with stage
directions ([Direction.md](Direction.md)).

## ext_data/faces/profiles.txt

```
profile <model folder | default>
	mood <pose|neutral> <relative frequency>     idle moods (the list replaces default's)
	moodStrength <0..1>   moodHold <min s> <max s>
	blink <min s> <max s>   blinkLen <min ms> <max ms>   doubleBlink <chance>   halfBlink <chance>   pauseBlink <chance>
	saccade <min s> <max s> <degrees>   glance <chance> <degrees>   vergence <scale>
	micro <amount>   talkEmphasis <amount>   combat <pose> <max weight> [rise/s fall/s]
	headDrift <pitch> <yaw> <roll>   breath <degrees> <hz>   nod <degrees>   headTalk <x>   headFollow <share>
	headShift <yaw> <pitch> <roll>   shiftGap <min s> <max s>   shiftHz <hz>   headLead <s>   speechJitter <degrees>
	mouthAsym <weight>
	visDynamics <jaw hz> <contact hz> <lip hz> <lip damping>    (0 or missing: the old 45 ms blend)
end
```

- `blinkLen` (default `200 300`): length of a whole blink in ms, 35 % of it closing.
- `vergence` (default `1`): how far the two eyes turn in on a near look target. `0` keeps them parallel. If a rig's eyes turn
  outward on a near target, its `gaze_l` / `gaze_r` are swapped: use `-1`.
- `saccade` and `glance` give size and rhythm. Speed follows the size (25 ms + 2.4 ms per degree); right, left, up and down
  are twice as common as the diagonals.

Only one `profiles.txt` is read (the one from the pack that loads last), so keep all characters in one file.
[data/ext_data/faces/profiles.txt](../data/ext_data/faces/profiles.txt) is the installed one.

Pack load order: names are compared in upper case, so `_` sorts after letters; more `z` before the `_` loads earlier
(`zzzzz_x` < `zzzz_x` < `zzz_x` < `zzz_zz_x`). The pack that loads last wins.
