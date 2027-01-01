# Face9

Facial animation for Movie Duels (single player, Update 9): lipsync, expressions, blinks, eye and head life,
directed cutscene lines (`cineaudio`), and console control (`faceexpr`, `facelook`, …).

This repo holds the Face9 code from the current custom Update 9 build (source of 24 Dec 2026, merged on upstream
[MovieDuels-SJE-SP-MP-master](https://github.com/Jacesolaris/MovieDuels-SJE-SP-MP-master) `1f49843`), cut free from the
rest of that build (Cinematic Studio, Modern mode, Film Duels and RendMD are not in it).

| Folder | What |
| --- | --- |
| [runtime/cg_face.cpp](runtime/cg_face.cpp) | The whole runtime: `.face` / `.lip` / `.dir` loading, viseme and jaw springs, expressions, idle moods, blinks, saccades, head life, `cineaudio`, `faceexpr`, `faceidle`, `facelip`, `facelook`, `faceinfo` |
| [integration/](integration/) | `face9_hooks.patch`: the hooks in the game source (voice sounds, console commands, bone updates, eased head looks) |
| [skeleton/](skeleton/) | The facial-bone skeletons (`pal_f9`, `plag_face9`) as a spec, plus [tools/make_face9_gla.py](tools/make_face9_gla.py) to build them from any `_humanoid.gla` |
| [tools/](tools/) | `face9direct.py` (voice line + directed script → `.lip` + `.dir`), `performance.py` (lip compiler), `facelife.py` (Python mirror of the runtime for offline previews) |
| [data/ext_data/faces/profiles.txt](data/ext_data/faces/profiles.txt) | Character profiles (idle moods, blink rate, head life, jaw/lip springs) as installed |
| [docs/](docs/) | [Commands](docs/Commands.md), [file formats](docs/Formats.md), [directing a line](docs/Direction.md) |
| [animator/](animator/) | Face9 Animator: makes `.lip` and `.dir` from a voice line, with preview and timeline |
| [examples/](examples/) | A directed cineaudio line (`yes_sidious`) and in-game test configs |

## Put it into a Movie Duels source tree

From the root of an Update 9 source checkout (the folder with `code/`, `shared/`, `CMakeLists.txt`):

```
git apply --3way path/to/Face9/integration/face9_hooks.patch
copy path\to\Face9\runtime\cg_face.cpp code\cgame\cg_face.cpp
```

Then build the SP game module (`MovieDuels-gamex86_64`) as usual. See [integration/README.md](integration/README.md) for what each
hook does and how to merge it by hand if upstream has moved.

Checked on 25 Dec 2026:
- The patch applies cleanly to upstream `1f49843` (`git apply --check`).
- The five touched files and `cg_face.cpp` compile with gcc, and every Face9 symbol the hooks call is defined in `cg_face.cpp`.
- The whole module was not linked here: unrelated upstream code (a `goto` in `bg_pmove.cpp`) doesn't build with gcc.
- Nothing from this repo was built with Visual Studio. The same code runs in the installed custom build.

## What a character needs

1. A model on a skeleton with face bones. The stock `_humanoid` face bones (jaw, lips, `ceyebrow`, `leye`/`reye`) work; the Face9
   skeletons add gaze, brows, mouth corners, cheeks, lower lids, tongue tip, nostrils, forehead and ears ([skeleton/](skeleton/)).
2. `ext_data/faces/<model folder>.face`: the face bones and the named poses (visemes A–H/X, expressions, `blink`, layers).
3. Optionally a profile in `ext_data/faces/profiles.txt` (otherwise `default`).
4. For speech: `<sound>.lip` next to the voice sound (and `<sound>.dir` for directed lines). Without a `.lip` file the mouth follows
   the voice volume.

Any voice sound started on a character (all `CHAN_VOICE*` channels: NPC chatter, taunts, scripts, `cineaudio`) picks up its `.lip`/`.dir`.

## cineaudio in one minute

```
npc spawn kyle sidious
cineaudio play yes_sidious.wav player      // bare names are looked up in sound/cine/
faceinfo player                            // check: face file loaded, lipsync playing
```

To make a directed line: write the words with stage directions in () or [] and compile them with the recording:

```
python tools/face9direct.py yes_sidious.wav yes_sidious.txt sound/cine/yes_sidious --face plagueis_hooddefault.face
```

That writes `yes_sidious.lip` and `yes_sidious.dir`; put them next to the sound in a pk3. Details in [docs/Direction.md](docs/Direction.md).

## License

GPL v2, like OpenJK and Movie Duels ([LICENSE](LICENSE)).
