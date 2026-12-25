# Console commands

`<who>` is `player`, an entity number, or a `targetname` / `NPC_targetname` / `script_targetname`
(e.g. the name given in `npc spawn kyle sidious`).

## cineaudio

```
cineaudio play <file> [who]     play any sound as someone's voice line, with lipsync
cineaudio stop [who]            stop that person's lipsync (the sound itself plays out)
```

- `<file>`: a full path (`sound/chars/dooku/misc/taunt1.mp3`) or a bare name, looked up in `sound/cine/`.
- `[who]` defaults to `player`.
- The sound plays on `CHAN_VOICE_GLOBAL`, so the face runtime loads `<file without extension>.lip` and `.dir` from beside it.
- Lines that sync two characters: start one real track and a silent track for the second speaker on the same frame
  (see the opera example in [Direction.md](Direction.md)).

## faceexpr

```
faceexpr <who> <pose> [weight 1] [seconds 0] [blend ms 250]
faceexpr <who> none
```

Holds an expression pose from the character's `.face` (e.g. `angry`, `smirk`, `menace`, `cold_smile`, any `eye_*` layer pose).
`seconds 0` keeps it until changed; `none` lets it fall away. A new pose cross-fades from the previous one.

## faceidle

```
faceidle <who> on | off | <profile>
```

Idle life (moods, blinks, saccades, glances, head drift). `off` freezes it (useful for posing), `<profile>` switches to another
profile from `profiles.txt` for this character.

## facelip

```
facelip <who> <sound path>
```

Plays a sound on `CHAN_VOICE` of that character (lipsync from the `.lip` beside it). `cineaudio play` does the same with
`sound/cine/` lookup and a global channel.

## facelook

```
facelook <who> <who2|off>
```

Points the character's head and eyes at someone (`off` releases it).

## faceinfo

```
faceinfo [who]
```

Prints the model folder, whether its `.face` file loaded (bones and poses found), the current expression, whether lipsync is
playing, the voice volume and when the face last updated. First thing to check when a face doesn't move.

## Cvars

- `cg_headSmooth` (default 1, archived): eased head looks (a time-based critically damped spring) instead of Raven's
  snapshot-stepped lerp, and a gentler random voice head bob. `0` restores the original behaviour. Face9 characters get no
  Raven voice bob at all; their head motion comes from the runtime.
- `cg_developer 1` prints `face: voice <sound> on <n>, lipsync yes/no` when a voice line starts.

## Test configs

[examples/cfg](../examples/cfg): `face9_cutscene_test` (an NPC Kyle line with lipsync and eye beats), `face9_sidious_test`
(a directed Plagueis line), `face9_headjerk_test` (compare `cg_headSmooth 0/1`).
