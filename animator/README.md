# Face9 Animator

Turns a voice line into `.lip` and `.dir` outside the game: it listens, writes down the words, fits the sounds and animates mouth, brows,
expression, head, eyes and blinks. A small local server (`src/server.cpp`) with a page in front of it (`app/`, plain JavaScript, no build step).
Nothing is sent to the internet.

## What does what

| File | What |
| --- | --- |
| `app/speech.js` | words, sounds, loudness and melody of a recording; Star Wars names |
| `app/brain.js` + `brain.bin` | what a sentence means (16 feelings), who speaks, repeated takes, talk between the takes |
| `app/acting.js` | feelings to brows, face, head and eyes; how he listens while another one speaks; the first draft of the mouth |
| `app/lips.js` | measures how far each mouth shape opens *this* character's lips and tunes the keys on his springs |
| `app/face.js` | `runtime/cg_face.cpp` in JavaScript, for the preview. Change both together |
| `app/model.js`, `profiles.js`, `app.js` | models from the game's packs, acting styles, the editor |

## Numbers (31 Dec 2026, four recordings, seven faces)

- Lips that really meet on m, b, p: 39-57 % before, 93-100 % now. Lip on teeth for f, v: 51-82 % before, 100 % now. Measured in the simulation of the
  runtime, "meet" = within 3 % of the widest opening.
- Voices told apart: 99.8 % of the time right on 54 mixed recordings of two speakers out of five.
- Feelings on 78 written lines that were not used for training: right 56-58 %, among the first two 77-82 %. The old word list: 37 % and 50 %.
  The lines are written by hand for this, so take it as a comparison, not as a grade.

## Build

`src/build.sh` needs cpp-httplib, miniz, minimp3, PocketSphinx and the header `c-api.h` of sherpa-onnx 1.13.6. Beside the program:
`bin/` (sherpa-onnx-c-api.dll, onnxruntime.dll) and `models/`:

- Parakeet TDT 0.6B v2 int8 from the sherpa-onnx releases (`encoder`, `decoder`, `joiner`, `tokens.txt`)
- `voices.onnx` = `wespeaker_en_voxceleb_CAM++.onnx` from the same releases
- `phones/` = the US English model of PocketSphinx, `english.dict` = CMUdict

`train/` holds what made `brain.bin`: Universal Sentence Encoder Lite, trained on GoEmotions, then on the lines in `dom.py`.

Licences: Parakeet CC BY 4.0; sherpa-onnx, WeSpeaker, Universal Sentence Encoder, GoEmotions and g2p-en Apache 2.0; PocketSphinx and CMUdict BSD; ONNX Runtime,
cpp-httplib and miniz MIT; minimp3 CC0.
