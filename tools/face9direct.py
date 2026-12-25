"""Face9 Direct: a voice line + a directed script -> <line>.lip (lipsync + expression cues) and <line>.dir
(eye / brow layer, head direction, gaze, look-at), for Movie Duels' Face9 runtime.

Script: the spoken words with stage directions in [] or () where they should happen, e.g.

    (head lowers down) Yes Sidious... (eyes look up) (face sidious.npc) (raise head) (smirk) We will do that.

A direction fires as the next word starts. Eyes lead (130 ms early), the head follows them (60 ms early),
expressions land with the word. Directions:
  head   down / up / left / right / tilt left / tilt right / level      [degrees] [ms]
  nod [deg], shake [deg]: a quick gesture that eases out and back to where the head was
         "head lowers down", "lower head", "raise head" work as well
  eyes   up / down / left / right / ahead                              [degrees]
  look   <who> / off        "face sidious.npc" = look sidious: head turns ~65 %, eyes do the rest
  eye/brow layer (subtle, never touches the mouth):
         anger, wide ("eyes open"), narrow, heavy, raise ("brow up"), intent, worry, smug,
         sneer, sneer left, sneer right, calm (layer off)                [weight 0-1] [ms]
  any expression pose of the face (smirk, evilgrin, sneer, contempt, ...) [weight] [seconds]; "neutral" ends it
  @1.25 at the start of a direction pins it to that time (seconds) instead of the next word
Without directions the eye layer follows the tone of each phrase (pitch and loudness against the
speaker's own range): forceful + low = anger, quiet + low = heavy lids, raised + bright = wide/raised brows,
a rising phrase end raises the brows.

Usage: python face9direct.py line.wav script.txt out_base [--face plagueis_hooddefault.face] [--plagueis]
Word timing: each word is spoken by espeak-ng and matched to the recording (MFCC DTW), so it needs
espeak-ng and rhubarb on the PATH (or --espeak / --rhubarb)."""
import re,sys,json,math,shutil,argparse,subprocess,tempfile
from pathlib import Path
import numpy as np

LAYER={'anger':'eye_anger','angry':'eye_anger','wide':'eye_wide','open':'eye_wide','narrow':'eye_narrow',
       'squint':'eye_narrow','heavy':'eye_heavy','raise':'eye_raise','intent':'eye_intent','focus':'eye_intent',
       'worry':'eye_worry','worried':'eye_worry','smug':'eye_smug','doubt':'eye_doubt','skeptical':'eye_doubt','sneer':'eye_sneer'}
HEAD={'down':(10,0,0),'up':(-5,0,0),'level':(0,0,0),'center':(0,0,0),'left':(0,14,0),'right':(0,-14,0)}
EYES={'up':(-12,0),'down':(10,0),'left':(0,15),'right':(0,-15),'ahead':(0,0),'center':(0,0)}
EYE_LEAD,HEAD_LEAD=.13,.06
TONES=[]
DEBUG=False

def tokens(script):
    """-> words [(word)], directions [(word_index, text, pinned_time|None)]"""
    words=[];dirs=[]
    for m in re.finditer(r'[\[(]([^\])]*)[\])]|([^\s\[\]()]+)',script):
        if m.group(1) is not None:
            t=m.group(1).strip();pin=None
            p=re.match(r'@\s*([\d.]+)\s*(.*)',t)
            if p:pin=float(p.group(1));t=p.group(2)
            dirs.append((len(words),t,pin))
        else:
            w=re.sub(r"[^\w']",'',m.group(2))
            if w:words.append(w)
            if words and re.search(r'[.,;:!?…]$',m.group(2)):PAUSE.add(len(words)-1)
    return words,dirs
PAUSE=set()

def parse_direction(t,poses):
    """one direction -> list of (kind, args, lead seconds). kind: l h g k e"""
    s=t.lower().replace('.npc','').strip();nums=[float(x) for x in re.findall(r'-?(?:\d+(?:\.\d+)?|\.\d+)',s)]
    s=re.sub(r'-?(?:\d+(?:\.\d+)?|\.\d+)','',s).strip();w=s.split()
    if not w:return []
    if w[0] in ('face','look') and len(w)>1 and w[1] not in LAYER and w[1] not in poses:
        return [('k',[w[1]],HEAD_LEAD)] if w[1]!='off' else [('k',['off'],HEAD_LEAD)]
    if w[0] in ('nod','nods'):return [('nod',[nums[0] if nums else 5.0],HEAD_LEAD)]
    if w[0] in ('shake','shakes'):return [('shake',[nums[0] if nums else 4.0],HEAD_LEAD)]
    if w[0] in ('tilt','tilts') and 'head' not in w:w=['head']+w
    if 'head' in w or 'lower' in w or 'raise' in w and 'brow' not in s:
        if 'tilt' in w:r=(0,0,8 if 'left' in w else -8)
        elif 'down' in w or 'lower' in w or 'lowers' in w:r=HEAD['down']
        elif 'raise' in w or 'raises' in w or 'up' in w:r=HEAD['level'] if 'raise' in s and 'up' not in w else HEAD['up']
        else:r=next((HEAD[k] for k in ('left','right','level','center') if k in w),HEAD['level'])
        if nums:r=tuple(x/abs(x or 1)*nums[0] if x else 0 for x in r) if any(r) else r
        return [('h',[*r,nums[1] if len(nums)>1 else 650],HEAD_LEAD)]
    if w[0] in ('eyes','eye','gaze') and not any(k in w for k in LAYER):
        if 'off' in w or 'ahead' in w:return [('g',['off',180],EYE_LEAD)]
        r=next((EYES[k] for k in EYES if k in w),(0,0))
        if nums:r=tuple(x/abs(x or 1)*nums[0] if x else 0 for x in r)
        return [('g',[*r,120],EYE_LEAD)]
    if 'calm' in w or ('layer' in w and 'off' in w):return [('l',['none',0,500],EYE_LEAD)]
    if ('brow' in s and ('up' in w or 'raise' in s)):return [('l',['eye_raise',nums[0] if nums else .6,350],EYE_LEAD)]
    if 'lids' in w and 'heavy' in w:return [('l',['eye_heavy',nums[0] if nums else .6,450],EYE_LEAD)]
    if 'sneer' in w and ('left' in w or 'right' in w) and 'eye_sneer_l' in poses:
        return [('l',['eye_sneer_l' if 'left' in w else 'eye_sneer_r',nums[0] if nums else .7,350],0)]
    for k,p in LAYER.items():
        if k in w and p in poses and (k!='sneer' or 'face' not in w):
            return [('l',[p,nums[0] if nums else .6,400],EYE_LEAD)]
    name=w[-1]
    if name in ('neutral','none'):return [('e',['none',1,400],0)]
    if name in poses:return [('e',[name,nums[0] if nums else .8,350,nums[1] if len(nums)>1 else 0],0)]
    print('face9direct: no direction or pose for',repr(t));return []

def word_times(wav,words,espeak='espeak-ng',voice='en-us'):
    """start/end of every word in the recording: synthesise each word, DTW the MFCCs."""
    import librosa
    sr=16000;y,_=librosa.load(wav,sr=sr)
    tmp=Path(tempfile.mkdtemp());parts=[];bounds=[];t=0
    for i,w in enumerate(words):
        f=tmp/f'{i}.wav';subprocess.run([espeak,'-v',voice,'-s','150','-w',str(f),w],check=True,capture_output=True)
        a,_=librosa.load(f,sr=sr);a,_=librosa.effects.trim(a,top_db=35)
        parts.append(a);bounds.append((t,t+len(a)));t+=len(a)
        # punctuation: the speaker probably pauses here, so give the model a pause too
        gap=np.zeros(int((.35 if i in PAUSE else .05)*sr),'f');parts.append(gap);t+=len(gap)
    lead=np.zeros(int(.3*sr),'f');parts.insert(0,lead);bounds=[(a+len(lead),b+len(lead)) for a,b in bounds]
    s=np.concatenate(parts);hop=160
    def feat(x):
        m=librosa.feature.mfcc(y=x,sr=sr,n_mfcc=13,hop_length=hop)[1:]
        return (m-m.mean(1,keepdims=True))/(m.std(1,keepdims=True)+1e-6)
    A,B=feat(s),feat(y)
    _,wp=librosa.sequence.dtw(X=A,Y=B,metric='cosine',subseq=False)
    wp=wp[::-1];m={}
    for i,j in wp:m.setdefault(i,j)
    def to_real(sample):
        f=min(A.shape[1]-1,sample//hop);return m.get(f,0)*hop/sr
    shutil.rmtree(tmp,ignore_errors=True)
    # snap: a word starts where speech starts, never inside a silence
    rms=librosa.feature.rms(y=y,frame_length=512,hop_length=hop)[0];on=rms>max(rms.max()*.06,1e-4)
    def snap(t):
        f=int(t*sr/hop)
        while f<len(on)-1 and not on[f]:f+=1
        return f*hop/sr
    out=[]
    for a,b in bounds:
        ra=snap(to_real(a));rb=max(ra+.05,to_real(b))
        out.append((ra,rb))
    return out,y,sr

def voice_stats(y,sr):
    import librosa
    f0=librosa.yin(y,fmin=55,fmax=400,sr=sr,frame_length=1024,hop_length=256)
    rms=librosa.feature.rms(y=y,frame_length=1024,hop_length=256)[0]
    n=min(len(f0),len(rms));f0,rms=f0[:n],rms[:n];db=20*np.log10(rms+1e-5)
    vf=(db>db.max()-28)&(f0<395)&(f0>56)
    lf=np.log2(np.where(vf,f0,np.nan))
    return lf,db,np.arange(len(rms))*256/sr

def speaker_baseline(wavs):
    """the speaker's own pitch / loudness range over many lines (so one line can be judged against it)"""
    import librosa
    L=[];D=[]
    for w in wavs:
        y,sr=librosa.load(str(w),sr=16000);lf,db,_=voice_stats(y,sr);v=db>db.max()-30
        L.append(lf[v]);D.append(db[v])
    L=np.concatenate(L);D=np.concatenate(D)
    mad=lambda x:1.4826*np.nanmedian(np.abs(x-np.nanmedian(x)))+1e-6     # robust: pitch trackers jump octaves
    return dict(pm=float(np.nanmedian(L)),ps=float(mad(L)),em=float(np.median(D)),es=float(mad(D)))

def tone_layers(y,sr,times,words,poses,baseline=None):
    """phrase tone -> automatic eye/brow layer cues (only where the script gave none)"""
    if not times:return []
    lf,rms,tt=voice_stats(y,sr)
    if baseline:pm,ps,em,es=baseline['pm'],baseline['ps'],baseline['em'],baseline['es']
    else:
        v=rms>rms.max()-30;mad=lambda x:1.4826*np.nanmedian(np.abs(x-np.nanmedian(x)))+1e-6
        pm,ps=np.nanmedian(lf[v]),mad(lf[v]);em,es=np.median(rms[v]),mad(rms[v])
    # phrases: words split by gaps over 300 ms
    ph=[[0]]
    for i in range(1,len(times)):
        (ph.append([i]) if times[i][0]-times[i-1][1]>.3 else ph[-1].append(i))
    out=[];rise_prev=False
    for p in ph:
        a,b=times[p[0]][0],times[p[-1]][1];sel=(tt>=a)&(tt<=b)
        if sel.sum()<3:continue
        pz=(np.nanmedian(lf[sel])-pm)/ps if np.isfinite(lf[sel]).any() else 0;ez=(np.median(rms[sel][rms[sel]>rms[sel].max()-30])-em)/es
        if DEBUG:print(f'phrase {a:.2f}-{b:.2f} pitch z {pz:+.2f} loud z {ez:+.2f}')
        tail=lf[sel][-max(3,sel.sum()//4):];head_=lf[sel][:max(3,sel.sum()//4)]
        rise=np.nanmean(tail)-np.nanmean(head_) if np.isfinite(tail).any() and np.isfinite(head_).any() else 0
        if ez>.6 and pz>.6:pose,w='eye_anger',min(.65,.35+.15*ez)          # shouting
        elif ez>.4:pose,w='eye_anger',min(.5,.25+.15*ez)                   # forceful
        elif ez<-.5 and pz<.3:pose,w='eye_heavy',.45                       # quiet, low: menace
        elif pz>.7:pose,w='eye_wide',min(.5,.2+.2*pz)                      # raised, bright
        elif pz>.35:pose,w='eye_raise',.35
        elif pz<-1.2 and ez>-.3:pose,w='eye_anger',.35                     # dropped, growled
        elif pz<-.7:pose,w='eye_narrow',.35                                # low and cold
        else:pose,w='eye_intent',float(np.clip(.25+.12*ez,.15,.4))
        TONES.append(pose)
        # the layer carries through the pauses and only changes when the tone does (no flicker)
        if pose in poses and (not out or out[-1][2][0]!=pose or abs(out[-1][2][1]-w)>.12 or rise_prev):
            out.append((a-EYE_LEAD,'l',[pose,round(float(w),2),600]))
        rise_prev=False
        if rise>.25 and 'eye_raise' in poses:out.append((times[p[-1]][0]-.05,'l',['eye_raise',.45,250]));rise_prev=True
    if out:out.append((times[-1][1]+.35,'l',['none',0,900]))
    return out

BEATS=dict(
 think=dict(eyes=(8,13),head=(2.5,3.5)),        # look down and away, as if weighing it
 narrow=dict(layer=('eye_narrow',.45)),          # hold the stare, lids tighten
 listener=dict(),                                # eyes to the listener and back
 scan=dict(),                                    # two small eye moves (reading the other's face)
 doubt=dict(layer=('eye_doubt',.55)),            # one brow up, the other eye tightens
)
ACCENT={'eye_anger':['quiet_rage','menace','menace','fury'],'eye_heavy':['scheming','cold_smile','menace','disdain'],
        'eye_narrow':['scheming','menace','disdain','cold_smile'],'eye_intent':['mocking','curious','cold_smile','resolve'],
        'eye_raise':['satisfied','amused','mocking','triumph'],'eye_wide':['amused','triumph','satisfied']}
def auto_beats(times,tones,listener=None,seed=23,poses=None,accent=.45):
    """Cinematic eye beats in the pauses between phrases: the eyes move first (with a blink on the big
    moves), the head follows a little, and both are back on the listener a beat before the next phrase."""
    rng=np.random.default_rng(seed);out=[];last=''
    lyaw=listener[0] if listener else 18.0
    for i in range(len(times)-1):
        e,s=times[i][1],times[i+1][0];gap=s-e
        if gap<.4 or rng.random()>(.85 if gap>.7 else .45):continue
        tone=tones[i] if i<len(tones) else ''
        if tone=='eye_anger':pick=rng.choice(['narrow','listener','scan'],p=[.5,.3,.2])
        elif tone in ('eye_heavy','eye_narrow'):pick=rng.choice(['think','narrow','doubt'],p=[.5,.25,.25])
        else:pick=rng.choice(['think','listener','scan','doubt','narrow'],p=[.35,.2,.2,.15,.1])
        if pick==last and rng.random()<.7:pick='think' if pick!='think' else 'scan'
        if pick=='think' and gap<.7:pick='scan'          # no time to look away and come back
        last=pick;t0=e+.12;back=max(t0+.25,s-.3)
        # a full-face accent rides on some beats: the thought behind the words, gone before he speaks again
        if poses is not None and gap>.6 and rng.random()<accent:
            opts=[p for p in ACCENT.get(tone,ACCENT['eye_intent']) if p in poses]
            if pick=='doubt':opts=[p for p in ('suspicious2','curious','mocking') if p in poses]
            if opts:out.append((t0+.05,'x',[str(rng.choice(opts)),round(float(rng.uniform(.55,.85)),2),350,round(back-.05,3)]))
        if pick=='think':
            side=rng.choice([-1,1]);ey=float(rng.uniform(*BEATS['think']['eyes']))*side;ep=float(rng.uniform(5,9))
            out+=[(t0,'b',[]),(t0,'g',[round(ep,1),round(ey,1),110]),(t0+.08,'h',[round(float(rng.uniform(1.5,3)),1),round(ey*.22,1),round(-side*1.2,1),700])]
            if gap>1.6:out.append((t0+gap*.45,'g',[round(ep*.6,1),round(ey*.8,1),180]))   # a second, smaller settle
            out+=[(back-.08,'g',['off',140]),(back,'h',[0,0,0,550])]
            if rng.random()<.4:out.append((back-.08,'b',[]))
        elif pick=='narrow':
            out+=[(t0,'l',['eye_narrow',round(float(rng.uniform(.35,.55)),2),450]),(t0+.1,'h',[round(float(rng.uniform(1.5,3)),1),0,0,800]),
                  (back,'h',[0,0,0,500])]
        elif pick=='listener':
            out+=[(t0,'g',[-1.5,round(lyaw*.9,1),120]),(t0+.05,'h',[0,round(lyaw*.25,1),0,600])]
            if gap>1.2:out.append((t0+min(.7,gap*.4),'b',[]))
            out+=[(back-.06,'g',['off',150]),(back,'h',[0,0,0,500])]
        elif pick=='scan':
            a=float(rng.uniform(4,6));mv=[(t0,'g',[0,round(a,1),70]),(t0+min(.35,gap*.35),'g',[.5,round(-a,1),70])]
            if gap>.9:mv.append((t0+min(.7,gap*.65),'g',[0,round(a*.5,1),70]))
            out+=[c for c in mv if c[0]<back-.12]+[(back-.05,'g',['off',100])]   # every move lands before the return
        elif pick=='doubt':
            out+=[(t0,'l',['eye_doubt',round(float(rng.uniform(.45,.65)),2),400]),(t0+.1,'h',[0,0,round(float(rng.choice([-1,1])*rng.uniform(2,3.5)),1),700]),
                  (back,'h',[0,0,0,500])]
    return out

def compile_direction(wav,script,out,face_text,plagueis=False,rhubarb='rhubarb',espeak='espeak-ng',tone=True,baseline=None,beats=False,listener=None,tsv=None):
    sys.path.insert(0,str(Path(__file__).parent))
    import performance as perf
    from performance import parse
    bones,poses=parse(face_text)
    words,dirs=tokens(script);TONES.clear()
    wav=str(wav);tmp=Path(tempfile.mkdtemp())
    (tmp/'d.txt').write_text(' '.join(words))
    if tsv:shutil.copy(tsv,tmp/'r.tsv')
    else:subprocess.run([rhubarb,'-q','-f','tsv','--extendedShapes','GHX','-d',str(tmp/'d.txt'),'-o',str(tmp/'r.tsv'),wav],check=True)
    lip=perf.performance(wav,(tmp/'r.tsv').read_text(),plagueis=plagueis)
    if words:times,y,sr=word_times(wav,words,espeak)
    else:
        # no script: speech stretches from the loudness stand in for words, so the tone layer still works
        import librosa,itertools
        sr=16000;y,_=librosa.load(wav,sr=sr);r=librosa.feature.rms(y=y,frame_length=512,hop_length=160)[0];on=r>r.max()*.06
        times=[];f=0
        for k,g in itertools.groupby(on):
            n=len(list(g))
            if k and n>6:times.append((f*.01,(f+n)*.01))
            f+=n
    cues=[];cur=[0.,0.,0.]
    for wi,text,pin in dirs:
        at=pin if pin is not None else (times[wi][0] if wi<len(times) else (times[-1][1]+.2 if times else 0))
        for kind,args,lead in parse_direction(text,poses):
            t=max(0.,at-lead)
            if kind=='h':cur=[float(x) for x in args[:3]]
            if kind=='k':cur=[0.,0.,0.]
            if kind=='nod':
                # a nod: down and back, eased both ways, around wherever the head is
                cues.append((t,'h',[cur[0]+args[0],cur[1],cur[2],220]));cues.append((t+.24,'h',[*cur,380]));continue
            if kind=='shake':
                cues.append((t,'h',[cur[0],cur[1]+args[0],cur[2],180]));cues.append((t+.2,'h',[cur[0],cur[1]-args[0],cur[2],260]))
                cues.append((t+.46,'h',[*cur,320]));continue
            cues.append((t,kind,args))
    if tone:
        have=[c for c in cues if c[1]=='l']
        for c in tone_layers(y,sr,times,words,poses,baseline):
            if not any(abs(c[0]-h[0])<1.5 for h in have):cues.append(c)
    if beats:
        if not tone:tone_layers(y,sr,times,words,poses,baseline)   # only to know each phrase's tone
        ph=[]                                                     # phrase spans, as tone_layers splits them
        for i,(a,b) in enumerate(times):
            if ph and a-ph[-1][1]<=.3:ph[-1]=(ph[-1][0],b)
            else:ph.append((a,b))
        cues+= [c for c in auto_beats(ph,TONES,listener,poses=poses) if c[1]!='l' or c[2][0] in poses]
    # explicit expressions: the compiler's own acting cues step aside for them
    ex=[c for c in cues if c[1]=='e']
    L=lip.splitlines()
    if ex:
        keep=[];auto=[]
        for l in L:
            if l.startswith('e '):auto.append(l)
            else:keep.append(l)
        L=keep
        for t,_,a in sorted(ex,key=lambda c:c[0]):
            L.append(f'e {t:.3f} {a[0]} {a[1]} {int(a[2])}')
            if a[0]!='none' and len(a)>3 and a[3]:L.append(f'e {t+float(a[3]):.3f} none 1 500')
    if beats:
        # the beats own the eyes now: drop the compiler's random glances (and the 'none' that ends each)
        G=[];skip=False
        for l in L:
            if l.startswith('e ') and l.split()[2].startswith('glance'):skip=True;continue
            if skip and l.startswith('e ') and l.split()[2]=='none':skip=False;continue
            G.append(l)
        L=G
    for t,_,a in sorted([c for c in cues if c[1]=='x'],key=lambda c:c[0]):
        end=float(a[3])
        L=[l for l in L if not (l.startswith('e ') and t-.02<=float(l.split()[1])<=end+.05)]
        L+=[f'e {t:.3f} {a[0]} {a[1]} {int(a[2])}',f'e {end:.3f} none 1 450']
    head=[l for l in L if not l.startswith('e ')];ecs=sorted([l for l in L if l.startswith('e ')],key=lambda l:float(l.split()[1]))
    Path(out).with_suffix('.lip').write_text('\n'.join(head+ecs)+'\n')
    d=['# Face9 Direct: l t pose w ms | h t pitch yaw roll ms | g t pitch yaw ms | g t off ms | k t who|off [ms] | b t (blink)']
    for t,k,a in sorted([c for c in cues if c[1] not in 'ex'],key=lambda c:c[0]):
        d.append(f'{k} {t:.3f} '+' '.join(str(round(x,3)) if isinstance(x,float) else str(x) for x in a))
    Path(out).with_suffix('.dir').write_text('\n'.join(d)+'\n')
    shutil.rmtree(tmp,ignore_errors=True)
    return dict(words=list(zip(words,[tuple(round(x,2) for x in t) for t in times])),cues=len(cues))

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('wav');ap.add_argument('script');ap.add_argument('out')
    ap.add_argument('--face',required=True);ap.add_argument('--plagueis',action='store_true')
    ap.add_argument('--baseline',help='speaker range json from --make-baseline');ap.add_argument('--make-baseline',nargs='*',help='wavs of this speaker')
    ap.add_argument('--beats',action='store_true',help='cinematic eye / head beats in the pauses');ap.add_argument('--listener',help='yaw,pitch of the listener for beats, e.g. 25,-3')
    ap.add_argument('--tsv',help='use this Rhubarb TSV instead of running Rhubarb')
    ap.add_argument('--rhubarb',default='rhubarb');ap.add_argument('--espeak',default='espeak-ng');ap.add_argument('--no-tone',action='store_true')
    a=ap.parse_args()
    if a.make_baseline:
        Path(a.baseline).write_text(json.dumps(speaker_baseline(a.make_baseline),indent=1));print('baseline',a.baseline)
    b=json.loads(Path(a.baseline).read_text()) if a.baseline and Path(a.baseline).exists() else None
    r=compile_direction(a.wav,Path(a.script).read_text(),a.out,Path(a.face).read_text(),a.plagueis,a.rhubarb,a.espeak,not a.no_tone,b,
                        a.beats,tuple(float(x) for x in a.listener.split(',')) if a.listener else None,a.tsv)
    print(json.dumps(r,indent=1))
