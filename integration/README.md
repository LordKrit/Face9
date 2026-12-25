# Engine hooks

`face9_hooks.patch` is a unified diff against upstream Movie Duels (`Jacesolaris/MovieDuels-SJE-SP-MP-master`, `1f49843`).
It contains only Face9, cineaudio and the face console commands; the rest of the custom build (Cinematic Studio, Modern mode,
Film Duels) is left out. The runtime itself is [../runtime/cg_face.cpp](../runtime/cg_face.cpp) → `code/cgame/cg_face.cpp`.

```
git apply --3way face9_hooks.patch        (from the source root)
```

If upstream has moved and a hunk fails, add the hooks by hand:

| File | Hook |
| --- | --- |
| `code/game/CMakeLists.txt` | add `"${SPDir}/cgame/cg_face.cpp"` to the game module sources |
| `code/cgame/cg_syscalls.cpp` | `cgi_S_RegisterSound` remembers handle → path (`CG_FaceRememberSound`); `cgi_S_StartSound` on a `CHAN_VOICE*` channel calls `CG_FaceOnVoice(entityNum, sfx)`, which loads `<sound>.lip` / `.dir` |
| `code/cgame/cg_consolecmds.cpp` | registers `cineaudio`, `faceexpr`, `faceidle`, `faceinfo`, `facelip`, `facelook` (the table must stay alphabetical) |
| `code/cgame/cg_players.cpp` | `CG_G2EyeAngles` (eyeball bones follow the look target plus the runtime's idle gaze, aim at a running `.dir` look-at and turn in on near targets); `CG_FaceHeadOffset` added to the neck angles before the cranium/cervical bones are set; `CG_G2EyeAngles(cent); CG_FaceUpdate(cent);` at the end of the head/neck update; no Raven voice head bob for characters the runtime drives (`CG_FaceDrivesHead`); `cg_headSmooth` spring in `CG_UpdateLookAngles` |
| `code/cgame/cg_main.cpp`, `cg_local.h` | the `cg_headSmooth` cvar (default 1, archived) |

For `CG_G2EyeAngles`, `cg_face.cpp` exports `CG_FaceEyeOffset`, `CG_FaceLookPoint` and `CG_FaceVergence`.

`cg_face.cpp` also exports `CS_FaceHasRig`, `CS_FacePoses`, `CS_FaceExpr`, `CS_FaceIdle` and `CS_FaceEyes` for the Cinematic
Studio's face tracks. Nothing calls them without the studio; they cost nothing.

## Known gap

The vanilla head animations (`CG_G2SetHeadBlink`, `FACE_TALK*`/`FACE_DEAD` head anims) still run on Face9 characters. On rigs whose
eyelids or lips sit far from the stock `leye`/`reye`/lip pivots (stock-skeleton models such as the Plagueis outfits), the vanilla
38° eyelid yaw can tear the brow for a frame. A fix that skips the vanilla blink and face anims while the runtime drives a head was
written on 15 Dec 2026 (`CG_FaceOwnsHead`) but is not in this build.
