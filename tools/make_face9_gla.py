#!/usr/bin/env python3
"""Build a Face9 skeleton (.gla) from any Movie Duels / JKA _humanoid.gla.

The Face9 skeletons are the stock _humanoid skeleton with extra facial bones appended after bone 52.
Every body bone, its order and every animation frame stay exactly as they are, so the result keeps working
with all animations of the _humanoid.gla it was made from (rebuild it whenever MD adds frames).

Each extra bone is described in skeleton/face9_skeleton.json:
  - "copy_base": the bone whose bind pose (base matrix) it takes. Facial bones sit on the cranium.
  - "frames": "identity" (rest relative to the parent in every frame; the face runtime (cg_face.cpp) poses it)
              or the name of a bone whose frame data it copies (robe_cuff copies rradiusX).

usage:
  python make_face9_gla.py <_humanoid.gla> <out.gla> [--skeleton pal_f9|plag_face9] [--spec face9_skeleton.json]
  python make_face9_gla.py --check <built.gla> <reference.gla>     (compare two skeletons, frame by frame)

Only the Python standard library is needed.
"""
import argparse, json, os, struct, sys

HDR = struct.Struct('<4si64sf6i')        # ident, version, name, scale, numFrames, ofsFrames, numBones, ofsPool, ofsSkel, ofsEnd
IDENTITY = struct.pack('<7H', 49149, 32766, 32766, 32766, 32768, 32768, 32768)   # quat (1,0,0,0), translation 0


class Gla:
    def __init__(self, path):
        d = self.d = open(path, 'rb').read()
        (self.ident, self.version, name, self.scale, self.numFrames, self.ofsFrames, self.numBones,
         self.ofsPool, self.ofsSkel, self.ofsEnd) = HDR.unpack_from(d, 0)
        if self.ident != b'2LGA':
            raise SystemExit('%s: not a Ghoul2 .gla (ident %r)' % (path, self.ident))
        self.name = name.split(b'\0')[0].decode('latin-1')
        offs = struct.unpack_from('<%di' % self.numBones, d, HDR.size)
        self.bones = []
        for o in offs:
            p = HDR.size + o
            nm = d[p:p + 64].split(b'\0')[0].decode('latin-1')
            flags, parent = struct.unpack_from('<Ii', d, p + 64)
            mats = d[p + 72:p + 168]                       # base 3x4 + inverse 3x4 floats, kept as bytes
            nch = struct.unpack_from('<i', d, p + 168)[0]
            ch = list(struct.unpack_from('<%di' % nch, d, p + 172))
            self.bones.append(dict(name=nm, flags=flags, parent=parent, mats=mats, children=ch))
        self.index = {b['name'].lower(): i for i, b in enumerate(self.bones)}
        self.stride = self.numBones * 3
        self.pool_count = (self.ofsEnd - self.ofsPool) // 14

    def frame_row(self, f):
        o = self.ofsFrames + f * self.stride
        return self.d[o:o + self.stride]

    def comp_index(self, row, bone):
        return row[bone * 3] | (row[bone * 3 + 1] << 8) | (row[bone * 3 + 2] << 16)

    def comp(self, idx):
        o = self.ofsPool + idx * 14
        return self.d[o:o + 14]

    def bone(self, name):
        i = self.index.get(name.lower())
        if i is None:
            raise SystemExit('bone %r not found in %s' % (name, self.name))
        return i


def build(src, out_path, skel, gla_name):
    bones = [dict(b, children=list(b['children'])) for b in src.bones]
    copy_from = {}                                         # new bone index -> source bone index whose frames it copies
    for e in skel['bones']:
        if e['name'].lower() in src.index:
            raise SystemExit('%s already has a bone %r: build from the stock _humanoid.gla' % (src.name, e['name']))
        pi = src.bone(e['parent'])
        bi = src.bone(e.get('copy_base', e['parent']))
        i = len(bones)
        bones.append(dict(name=e['name'], flags=e.get('flags', 0), parent=pi, mats=src.bones[bi]['mats'], children=[]))
        bones[pi]['children'].append(i)
        fr = e.get('frames', 'identity')
        copy_from[i] = None if fr == 'identity' else src.bone(fr)
    nb = len(bones)

    # bone records
    recs = []
    for b in bones:
        r = struct.pack('<64sIi', b['name'].encode('latin-1'), b['flags'], b['parent']) + b['mats']
        r += struct.pack('<i', len(b['children'])) + struct.pack('<%di' % len(b['children']), *b['children'])
        recs.append(r)
    ofs_skel = HDR.size + 4 * nb
    offs, pos = [], ofs_skel
    for r in recs:
        offs.append(pos - HDR.size); pos += len(r)
    ofs_frames = (pos + 3) & ~3

    # comp pool: the source pool, plus an identity entry if it has none
    pool = bytearray(src.d[src.ofsPool:src.ofsEnd])
    ident_idx = None
    for k in range(src.pool_count):
        if pool[k * 14:k * 14 + 14] == IDENTITY:
            ident_idx = k; break
    if ident_idx is None:
        ident_idx = len(pool) // 14; pool += IDENTITY
    ident3 = bytes((ident_idx & 255, (ident_idx >> 8) & 255, ident_idx >> 16))

    # frames: the source row, then one 3-byte pool index per new bone
    extra_n = nb - src.numBones
    frames = bytearray(src.numFrames * nb * 3)
    copies = [(i - src.numBones, s) for i, s in copy_from.items() if s is not None]
    static_tail = bytearray(ident3 * extra_n)
    w = 0
    for f in range(src.numFrames):
        row = src.frame_row(f)
        frames[w:w + src.stride] = row
        tail = bytearray(static_tail)
        for k, s in copies:
            tail[k * 3:k * 3 + 3] = row[s * 3:s * 3 + 3]
        frames[w + src.stride:w + nb * 3] = tail
        w += nb * 3
    ofs_pool = ofs_frames + len(frames)
    ofs_end = ofs_pool + len(pool)

    name = gla_name.encode('latin-1')[:63]
    with open(out_path, 'wb') as fo:
        fo.write(HDR.pack(src.ident, src.version, name, src.scale, src.numFrames, ofs_frames, nb, ofs_pool, ofs_skel, ofs_end))
        fo.write(struct.pack('<%di' % nb, *offs))
        for r in recs: fo.write(r)
        fo.write(b'\0' * (ofs_frames - pos))
        fo.write(frames)
        fo.write(pool)
    print('wrote %s: %d bones (%d added), %d frames, %.1f MB' % (out_path, nb, extra_n, src.numFrames, ofs_end / 1e6))


def check(a_path, b_path):
    a, b = Gla(a_path), Gla(b_path)
    ok = True
    if (a.numBones, a.numFrames) != (b.numBones, b.numFrames):
        print('bones/frames differ: %d/%d vs %d/%d' % (a.numBones, a.numFrames, b.numBones, b.numFrames)); return False
    for i, (x, y) in enumerate(zip(a.bones, b.bones)):
        if (x['name'], x['flags'], x['parent'], x['mats'], x['children']) != (y['name'], y['flags'], y['parent'], y['mats'], y['children']):
            print('bone %d (%s) differs' % (i, x['name'])); ok = False
    bad = 0
    same_pool = a.d[a.ofsPool:a.ofsEnd] == b.d[b.ofsPool:b.ofsEnd]
    if same_pool and a.d[a.ofsFrames:a.ofsPool] == b.d[b.ofsFrames:b.ofsPool]:
        pass                                                  # identical frame data
    else:
        for f in range(a.numFrames):
            ra, rb = a.frame_row(f), b.frame_row(f)
            if same_pool and ra == rb:
                continue
            for k in range(a.numBones):
                if a.comp(a.comp_index(ra, k)) != b.comp(b.comp_index(rb, k)):
                    bad += 1
                    if bad <= 5: print('frame %d bone %s differs' % (f, a.bones[k]['name']))
    print('%s vs %s: %d bones, %d frames, skeleton %s, %d differing bone frames'
          % (os.path.basename(a_path), os.path.basename(b_path), a.numBones, a.numFrames, 'same' if ok else 'DIFFERENT', bad))
    return ok and bad == 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('paths', nargs=2)
    ap.add_argument('--skeleton', default='pal_f9', help='pal_f9 (17 facial bones, current rigs) or plag_face9 (Plagueis Face9 pack)')
    ap.add_argument('--spec', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'skeleton', 'face9_skeleton.json'))
    ap.add_argument('--name', help='GLA name field (default models/players/_humanoid/<skeleton>)')
    ap.add_argument('--check', action='store_true', help='compare two .gla files instead of building')
    a = ap.parse_args()
    if a.check:
        sys.exit(0 if check(*a.paths) else 1)
    spec = json.load(open(a.spec))
    if a.skeleton not in spec['skeletons']:
        raise SystemExit('unknown skeleton %r; the spec has %s' % (a.skeleton, ', '.join(spec['skeletons'])))
    build(Gla(a.paths[0]), a.paths[1], spec['skeletons'][a.skeleton], a.name or 'models/players/_humanoid/' + a.skeleton)


if __name__ == '__main__':
    main()
