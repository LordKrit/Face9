# Facial-bone skeletons

Face9 rigs use the stock `_humanoid` skeleton with extra bones appended after bone 52. Body bones, their order and every
animation frame are unchanged, so these skeletons play every Movie Duels animation.

| Skeleton (`models/players/_humanoid/…`) | Bones | Added bones | Used by |
| --- | --- | --- | --- |
| `pal_f9.gla` | 70 | gaze_l/r, arch_l/r, corner_l/r, cheek_l/r, malar_l/r, tongue_tip, alar_l/r, frontal_l/r, auricle_l/r | Palpatine (Chancellor, Senator, Sidious), F9_Anakin, dooku_tpm, veruna_hd |
| `plag_face9.gla` | 65 | the first 11 above + robe_cuff | the Plagueis Face9 pack, kyle |

Stock face bones that Face9 also drives: `jaw`, `ltlip2` `rtlip2` `lblip2` `rblip2`, `ceyebrow`, `leye` `reye`, `face`.

How the added bones are built ([face9_skeleton.json](face9_skeleton.json)):

- facial bones are children of `cranium`, with the cranium's bind pose, and rest (identity relative to the cranium) in every
  frame. They only move through the face runtime, so they follow every head turn.
- `robe_cuff` (Plagueis' sleeve cuff) is a child of `rradius` with `rradiusX`'s bind pose and copies `rradiusX`'s frames.

A model is weighted to these bones like to any other; the `.face` file then poses them.

## Rebuild after Movie Duels adds animations

A model's skeleton must have the same frames as `animation.cfg`, so rebuild the Face9 skeletons from the new `_humanoid.gla`:

```
python tools/make_face9_gla.py _humanoid.gla pal_f9.gla --skeleton pal_f9
python tools/make_face9_gla.py _humanoid.gla plag_face9.gla --skeleton plag_face9
```

Pack them as `models/players/_humanoid/pal_f9.gla` / `plag_face9.gla` in a pack that loads after the one with the new `_humanoid.gla`.
Only the standard library is needed. `--check a.gla b.gla` compares two skeletons bone by bone and frame by frame.

Checked on 25 Dec 2026 against the installed skeletons (222,352 frames):

- `pal_f9` comes out the same in every bone and frame. The bytes differ only in how the compressed-bone pool is indexed.
- `plag_face9` is the same, except for `robe_cuff` in 205 frames past frame 195,000. In those frames the installed file does not
  follow `rradiusX` exactly. They are clips added later.

The .gla files themselves are not in the repo (about 110 MB each, and they change whenever animations are added).
