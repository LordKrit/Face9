# Face9   /   Opera direction   /   Pass 27

The performance uses two synchronized voices. Palpatine's file carries the entire soundtrack. Anakin's silent MP3 supplies a second clock for his own lip and direction tracks. Start them on the same frame. Time zero is the start of the source recording. The two review movies begin 181 seconds later.

## Quick test

In a fresh single-player developer map, stand somewhere clear and run `exec face9_opera_duo.cfg`. This changes the player to F9_Anakin, switches to third person and spawns Chancellor Palpatine as f9palp. The configuration tests facial animation. It does not build the cinema camera or arrange seats. The preview uses a separate camera script.

Run `faceinfo player` and `faceinfo f9palp` to check playback. For individual pose tests outside the performance, use the console commands below.

```
faceexpr f9palp knowing_smirk 0.82 1.5 550
faceexpr player searching 0.68 2 480
faceexpr f9palp none
facelook player f9palp
facelook player off
```

The three numbers after a pose are strength, hold time in seconds and blend time in milliseconds. Zero hold time keeps the pose active until changed. Clear manual look targets before testing authored gaze.

## Reading the tracks

| File | Cue | Direction |
|---|---|---|
| .dir | g 200.05 0.5 8 185 | Shift eyes first. Values after time are pitch, yaw and transition milliseconds. |
| .dir | h 200.23 1 65 -1 835 | Turn the head next. Use pitch, yaw, roll and settling time. |
| .dir | b 198.710 | Request a blink. Use sparingly near a change of thought. |
| .dir | l 201.410 eye_brow_l 0.36 460 | Blend a secondary pose over speech. |
| .dir | l 238 none 0 1000 | Release the secondary layer. |
| .dir | g 238 off 450 | Release the gaze target. Reset head rotation separately. |
| .lip | e 200.25 knowing_smirk 0.91 670 | Change the primary expression without changing phonemes. |
| .lip | e 201.61 none 0 920 | Let the expression fall away. |
| .lip | 183.59 A | Close the lips for a bilabial consonant. |
| .lip | 189.86 X | Rest the mouth during the other speaker's line. |

Use seconds for cue times. Keep events chronological within each layer. In this framing positive yaw turns toward screen right and positive pitch lowers the chin. For a reaction, lead with the eyes by about 0.12–0.20 seconds. Let a thought register before moving the mouth. Use one main expression and a lighter brow or eyelid layer.

## Performance vocabulary

| Pose | Acting direction |
|---|---|
| `close_smile` | Keep the lips together and lift both corners lightly. |
| `warm_smile` | Soften the lids and raise both cheeks in reassurance. |
| `private_smile` | Let amusement appear before turning to the other speaker. |
| `knowing_smirk` | Lift one corner while checking whether the listener noticed. |
| `dry_irony` | Narrow the eyes slightly as the corners rise. |
| `restrained_grin` | Let both cheeks rise on the silent beat before the punchline. |
| `polite_mask` | Hold a slight smile while studying the listener. |
| `smile_fade` | Keep a trace of amusement as attention shifts. |
| `false_sympathy` | Mix worried brows with a controlled smile. |
| `temptation` | Invite curiosity with one corner and a brow lift. |
| `disbelief` | Question a claim without opening the mouth. |
| `guarded` | Narrow the eyes without committing to anger. |
| `listen_soft` | Relax the lids and receive the line. |
| `listen_hard` | Concentrate on the other speaker. |
| `searching` | Look for an answer with raised, worried brows. |
| `uneasy` | Let the upper lids sink under the worried brow. |
| `conceal` | Lower the eyelids while withholding an answer. |
| `resolve_quiet` | Hold a firm gaze before speaking. |
| `suspicion` | Combine doubt with a narrower stare. |
| `realization` | Open the eyes as the implication registers. |
| `cold_warning` | Keep the gaze steady as the brow tightens. |
| `bait` | Raise one brow to invite a response. |
| `check_reaction` | Watch the listener after a revealing phrase. |
| `quiet_loss` | Let the eyes soften around an uncomfortable memory. |
| `held_breath` | Hold the gaze open before the response. |
| `avert` | Lower the lids. Pair this with a separate gaze cue away from the speaker. |

## Camera and performance marks

| Source seconds | Preview seconds | Shot |
|---|---|---|
| 181.000 | 0.000 | Palpatine turns back toward the performance. |
| 190.406 | 9.406 | Anakin reacts and turns toward Palpatine. |
| 193.367 | 12.367 | Shared profile. Palpatine sits left, Anakin right. Watch the unanswered glance around 200–202 seconds. |
| 216.098 | 35.098 | Palpatine lets the smile appear before speaking. |
| 226.692 | 45.692 | Anakin considers the offer and looks across. |
| 233.157 | 52.157 | Palpatine holds eye contact for the answer. |
| 238.120 | 57.120 | Cut to black. |

## Pass 27 controls

Each actor now has separate left and right forehead and ear bones. Use these controls sparingly. The named expressions already recruit them and extra layers add together.

| Pose | Starting strength | Direction |
|---|---|---|
| forehead_lift | 0.35 | Raise the skin just above the brows on a question. |
| forehead_knit | 0.45 | Pull the forehead slightly down and inward for concern. |
| ear_tension | 0.30 | Draw the ear rims up and back slightly. The movement is easiest to see on Palpatine in profile. |
| smile_breath | 0.65 | Part the lips during a smile. Release before a closed-lip consonant. |
| cheek_release | 0.50 | Hold a little cheek tension as a smile fades. |

The new controls are bone deformations. They do not generate skin wrinkles. Anakin's hair covers most of his ears.

## Review notes

At 3m13.5s through 3m17s, Anakin holds his attention on Palpatine. His eyes move first as he looks away. At 3m36s, Palpatine sustains a parted smile. Watch the mouth corners and lower lids as it relaxes before the next phrase.

The comparison uses a shared audio track. It starts at source time 181 seconds. The two images use the same camera and shot changes. Pass 26 is on the left.

The speech pass uses separate jaw and lip response rates, with faster lip contacts for consonants. The expression pass separates lip corner pull from cheek lift and release. These are artistic choices informed by [JALI](https://dgp.toronto.edu/~elf/JALISIG16.pdf) and [Dynamics of facial actions for assessing smile genuineness](https://pmc.ncbi.nlm.nih.gov/articles/PMC7785114/).

## Complete pose index

`A`, `B`, `C`, `D`, `E`, `F`, `G`, `H`, `X`, `accent`, `afraid`, `afraid2`, `amused`, `angry`, `avert`, `bait`, `blink`, `brow_in`, `brow_up`, `browraise_l`, `browraise_r`, `check_reaction`, `cheek_release`, `close_smile`, `cocky`, `cold_smile`, `cold_warning`, `conceal`, `contempt`, `curious`, `determined`, `disbelief`, `disdain`, `disgust`, `disgusted`, `displeased`, `doublethefall`, `dread`, `dry_irony`, `ear_tension`, `emphasis`, `evilgrin`, `eye_anger`, `eye_brow_l`, `eye_brow_r`, `eye_doubt`, `eye_heavy`, `eye_intent`, `eye_narrow`, `eye_raise`, `eye_smug`, `eye_sneer`, `eye_sneer_l`, `eye_sneer_r`, `eye_wide`, `eye_worry`, `eyesclosed`, `faintsmirk`, `false_sympathy`, `fear`, `focus`, `focused`, `forehead_knit`, `forehead_lift`, `frown`, `fury`, `glance_l`, `glance_r`, `grief`, `grimace`, `guarded`, `held_breath`, `knowing_smirk`, `lid_soft`, `listen_hard`, `listen_soft`, `look_down`, `look_left`, `look_right`, `look_up`, `menace`, `mocking`, `narrow`, `nasal_breath`, `pain`, `pained`, `plag_scowl`, `polite_mask`, `private_smile`, `quiet_loss`, `quiet_rage`, `realization`, `resolve`, `resolve_quiet`, `restrained_grin`, `sad`, `satisfied`, `scheming`, `scrutiny`, `searching`, `shock`, `shout`, `side_l`, `side_r`, `smile`, `smile2`, `smile3`, `smile_breath`, `smile_fade`, `smirk`, `sneer`, `squint`, `superiority`, `surprise`, `suspicion`, `suspicious`, `suspicious2`, `temptation`, `thoughtful`, `triumph`, `uneasy`, `warm_smile`, `wince`, `worried`