"""Update 9 performance compiler. Operates on Movie Duels face definitions."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import numpy as np
import wave,sys,subprocess,tempfile,re
root=Path(__file__).resolve().parent
def performance(wav,tsv,*,plagueis=False):
 with wave.open(str(wav),'rb') as f:
  assert f.getsampwidth()==2 and f.getnchannels()==1
  rate=f.getframerate()
  signal=np.frombuffer(f.readframes(f.getnframes()),'<i2')
 duration=len(signal)/rate
 size=round(rate*.02)
 data=np.pad(signal,(0,(-len(signal))%size)).reshape(-1,size).astype('f')
 power=np.sqrt(np.mean(data*data,axis=1))
 power=np.minimum(1,power/max(1,np.percentile(power,94)))**.65
 levels=np.convolve(np.pad(power,(2,2)),[.09,.22,.38,.22,.09],'valid')
 keys=[(float(a),b) for a,b in (line.split() for line in tsv.splitlines() if line.strip()) if b in list('ABCDEFGHX')]
 if not keys:keys=[(0,'X')]
 events=[];prev='';nextlook=.38;gaze_due=1.65;direction=1;last=-1
 if plagueis:gaze_due=2.65
 times=np.array([t for t,k in keys])
 # Plan once per recognized sound. Avoid switching the jaw back and forth
 # as energy crosses the vowel threshold inside a sustained consonant.
 step=size/rate
 planned=[]
 for i,(start,c) in enumerate(keys):
  end=times[i+1] if i+1<len(times) else duration
  if end<=start:continue
  lead={'A':.061,'E':.054,'F':.059,'G':.041,'H':.044}.get(c,.032)
  if i and keys[i-1][1] in 'AGH':lead=min(.026,lead)
  onset=max(0,start-lead)
  planned.append((onset,c))
  if c=='B' and end-start>.18:
   lo,hi=round((start+.075)/step),round((end-.045)/step)
   peaks=np.flatnonzero(levels[lo:hi]>.73)
   if len(peaks)>=3:
    peak=lo+peaks[0]
    if np.mean(levels[peak:peak+3])>.69 and peak*step<end-.112:
     planned.append((peak*step,'C'))
 if not planned:planned=[(0,'X')]
 planned.sort()
 idx=0
 for i,v in enumerate(levels):
  t=i*step
  while idx+1<len(planned) and planned[idx+1][0]<=t:idx+=1
  c=planned[idx][1] if planned[idx][0]<=t else 'X'
  # Preserve low-energy labials and tongue contacts across brief dips.
  if c not in 'AGH' and v<.065 and max(levels[max(0,i-2):i+3])<.09:c='X'
  if c!=prev and (t-last>=.055 or c in 'AGH' and prev not in 'AGH'):
   events.append((t,c));prev=c;last=t
  if t<nextlook or t>duration-.45:continue
  slope=v-levels[max(0,i-6)]
  # One expression channel. Give a fixation enough time to settle before another cue.
  if plagueis and t>=gaze_due:
   # Favor an actual lull after speech. Avoid moving on each stressed vowel.
   recent=levels[max(0,i-26):i]
   if t>duration-2.3 or not len(recent) or max(recent)<.27:continue
   if v>.32 and t-gaze_due<1.85:continue
   if v>.52:continue
   mode='glance_l' if direction>0 else 'glance_r'
   prominence=float(np.mean(recent))
   strength=min(.79,.51+.36*prominence)
   hold=1.22+.74*prominence+.29*(direction>0)
   attack=round((550+230*float(v))/strength)
   decay=round((735+185*prominence)/strength)
   direction*=-1
   gaze_due=t+5.8+2.7*prominence
  elif t>=gaze_due and t<duration-1.05 and (v<.48 or t-gaze_due>.58):
   mode='glance_l' if direction>0 else 'glance_r'
   direction*=-1
   strength=.54+.12*float(v);hold=.68+.32*(1-float(v));attack=180;decay=290
   gaze_due=t+3.1+1.15*float(v)
  elif slope>.21 and v>.56 and t<gaze_due-.65:
   mode='emphasis';strength=min(.84,.34+.52*float(v));hold=.28;attack=145;decay=225
  elif v>.72 and t<gaze_due-.8:
   mode='narrow';strength=.28+.18*float(v);hold=.41;attack=195;decay=270
  else:continue
  release=min(duration-.05,t+hold)
  events.append((t,f'e {t:.3f} {mode} {strength:.3f} {attack}'))
  events.append((release,f'e {release:.3f} none 0 {decay}'))
  nextlook=release+decay/1000+.22
 if plagueis:
  # Preserve contact times. Approach large changes through an existing
  # intermediate mouth shape where there is sufficient time to release.
  speech=[(t,c) for t,c in events if not c.startswith('e ')]
  events=[e for e in events if e[1].startswith('e ')]
  for i,(t,c) in enumerate(speech):
   if i:
    before,old=speech[i-1]
    after=speech[i+1][0] if i+1<len(speech) else duration
    gap=t-before
    if c=='X' and after-t<.085 and i+1<len(speech) and speech[i+1][1]==old:continue
    bridge=None
    if gap>=.117 and old not in 'AGH':
     if (old=='D' and c in 'AXBG') or (c=='D' and old in 'XB'):bridge='C'
     elif old in 'CEF' and c in 'AXG' or (old,c) in [('C','F'),('F','C')]:bridge='B'
    # Pass 13: strokes() eases openings and closings with the same rungs.
    bridge=None
    if bridge:
     events.append((t-.037,bridge))
    elif c in 'CEF' and old not in 'AGH' and gap>.099:
     t-=.012
   # Give short bilabials time to seal, then release into the vowel.
   # Protect tongue and dental contacts on each side.
   if i and c=='A' and old not in 'AGH' and gap>=.085 and after-t<.10:
    t-=min(.019,.10-(after-t),gap-.062)
   elif i and old=='A' and c in 'CDEF' and gap<.095 and after-t>.082:
    t+=min(.014,.095-gap)
   events.append((t,c))
  strokes(events,duration,levels,step)
  follow_jaw(events,duration,levels,step)
 events.append((duration,'X'))
 return ''.join((k if k.startswith('e ') else f'{t:.3f}\t{k}')+'\n' for t,k in sorted(events))
QUIET_D=.40;POST_RISE=.03;RUNG=.02;MERGE_B=.17;MERGE_FROM='CDEHF';GLOBAL_LEAD=.045
JAW=dict(X=0.,A=0.,B=.06975,C=.24459,D=.53475,E=.31992,F=.11439,G=.01674,H=.20274)
# Intermediate shapes of the same family, low to high, used to ease jaw strokes.
RUNGS={'D':'BC','C':'B','H':'B','E':'F'}
def strokes(events,duration,levels,step):
 """Pass 13. The runtime blends visemes with a fast first-order step, so a
 large change pops open in ~2 frames, holds flat and pops shut. Reshape the
 speech cue stream so jaw strokes ease in and out, the open peak lands inside
 the vowel instead of on its first frame, long voiced holds keep moving and
 quiet syllables open less. Rhubarb contact times (lip seals, closures) are
 kept; shapes are only added, relabelled or (opening rungs) placed around them."""
 cues=sorted((t,c) for t,c in events if not c.startswith('e '))
 rest=[e for e in events if e[1].startswith('e ')]
 def level(a,b):
  seg=levels[max(0,round(a/step)):max(round(a/step)+1,round(b/step))]
  return seg if len(seg) else np.zeros(1)
 # Pass 14. In fluent speech the jaw barely closes for t/d/n/s/k between two vowels;
 # Rhubarb marks each as B, which made an open-close cycle per syllable (1.6 peaks/s against
 # 1.0 in the reference). Keep the vowel through a brief B; between two wide vowels half-close.
 merged=[]
 for i,(t,c) in enumerate(cues):
  if c=='B' and 0<i<len(cues)-1:
   prev,nxt=cues[i-1][1],cues[i+1][1];span=cues[i+1][0]-t
   if prev in MERGE_FROM and nxt in MERGE_FROM and span<MERGE_B:
    if prev in 'DE' and nxt in 'DE':merged.append((t,'C'))
    continue
  merged.append((t,c))
 cues=[x for k,x in enumerate(merged) if not k or x[1]!=merged[k-1][1]]
 out=[]
 for i,(t,c) in enumerate(cues):
  end=cues[i+1][0] if i+1<len(cues) else duration
  # A wide-open vowel on a quiet syllable reads as shouting. Open it less.
  if c=='D' and level(t,end).max()<QUIET_D:c='C'
  out.append([t,c])
 extra=[]
 for i,(t,c) in enumerate(out):
  end=out[i+1][0] if i+1<len(out) else duration
  old=out[i-1][1] if i else 'X';t0=out[i-1][0] if i else 0.
  nxt=out[i+1][1] if i+1<len(out) else 'X'
  dur=end-t;peak=t
  # Opening. Climb through the lower rungs so the blend accelerates.
  if c in RUNGS and JAW[c]-JAW[old]>=.17:
   rungs=[r for r in RUNGS[c] if JAW[old]+.03<JAW[r]<JAW[c]-.05]
   if rungs:
    silent=old=='X' and t-t0>=.35
    if old in 'AG' or t-t0<.07+RUNG*len(rungs):
     # Bilabial/labiodental release, or no room before: part the lips on
     # time on the first rung and reach the vowel's peak a little later.
     if dur>=.14:
      rise=min(POST_RISE,.18*dur);peak=t+rise
      extra.append([t,rungs[0]])
      for k,r in enumerate(rungs[1:],1):extra.append([t+rise*k/len(rungs),r])
      out[i][0]=peak
    else:
     lead=.10 if silent else RUNG
     for k,r in enumerate(rungs):
      a=t-(lead if k==0 and silent else RUNG*(len(rungs)-k))
      if a>=t0+.07:extra.append([a,r])
  # Long voiced hold: keep the mouth working on the syllable beats inside it.
  if c in 'BCDE' and end-peak>=.22:
   seg=level(peak,end);n=len(seg)
   if n>=9 and seg.max()>=.3:
    from scipy.signal import find_peaks
    sm=np.convolve(np.pad(seg,(2,2),mode='edge'),np.ones(5)/5,'valid');last=peak+.05
    if c=='B':
     # Clenched hold: open slightly on each syllable beat inside it.
     ks,_=find_peaks(sm,height=.3,prominence=.06,distance=6);shape='C'
    else:
     # Open hold: ease toward the closer neighbour in each dip between beats.
     ks,_=find_peaks(-sm,height=-.6,prominence=.1,distance=6);shape={'C':'B','D':'C','E':'F'}[c]
    for k in ks:
     a=peak+k*step-.045;b=a+.12
     if a>=last and b<=end-.1:extra+=[[a,shape],[b,c]];last=b+.06
  # Closing. Start down through the rungs before the next contact.
  if c in RUNGS and JAW[c]-JAW[nxt]>=.17 and i+1<len(out):
   rungs=[r for r in RUNGS[c][::-1] if JAW[nxt]+.03<JAW[r]<JAW[c]-.05]
   for k,r in enumerate(rungs):
    a=end-RUNG*(len(rungs)-k)
    if a>=peak+.08:extra.append([a,r])
 out=sorted(out+extra)
 # Phrase ends: relax through a slightly parted mouth before the lips meet.
 extra=[]
 for i in range(1,len(out)):
  (t0,old),(t,c)=out[i-1],out[i]
  after=out[i+1][0] if i+1<len(out) else duration
  if c!='X' or after-t<.34 or t-t0<.06:continue
  if JAW[old]>=.1:out[i][1]='B';extra.append([t+(.11 if JAW[old]<.3 else .15),'X'])
  elif old=='B':out[i][0]=t+.05
 out=sorted(out+extra)
 # the mouth leads the sound by about a frame in filmed speech (reference: +1 frame at 24 fps)
 out=[[max(0.,t-GLOBAL_LEAD),c] for t,c in out]
 clean=[]
 for t,c in out:
  if clean and c==clean[-1][1]:continue
  if clean and t-clean[-1][0]<.025:
   clean[-1]=(clean[-1][0],c)
   if len(clean)>1 and clean[-2][1]==c:clean.pop()
   continue
  clean.append((t,c))
 events[:]=rest+clean
def follow_jaw(events,duration,levels,step):
 # Estimate the moving hinge from the final cue stream, including short
 # transition poses. Reserve the expression channel for existing acting cues.
 opening=dict(X=0.,A=0.,B=.06975,C=.24459,D=.53475,E=.31992,F=.11439,G=.01674,H=.20274)
 speech=sorted((t,c) for t,c in events if c in opening)
 blocked=[]
 for t,c in sorted(events):
  if not c.startswith('e '):continue
  fields=c.split()
  if fields[2]!='none':blocked.append([t-.018,duration])
  elif blocked:blocked[-1][1]=t+int(fields[4])*.001+.018
 # Let a sustained vowel bloom once after the initial jaw stroke.
 # Fit the complete rise and release between acting cues.
 reservations=[]
 slot=0
 for (t,c),(end,_) in zip(speech,speech[1:]):
  span=end-t
  if c not in 'CDEF' or span<.17:continue
  while slot<len(blocked) and blocked[slot][1]<=t:slot+=1
  left=t+.036
  right=end-.008
  if slot<len(blocked):
   a,b=blocked[slot]
   if a<right:
    if a-left>=right-b:right=a
    else:
     left=max(left,b)
     if slot+1<len(blocked):right=min(right,blocked[slot+1][0])
  width=right-left
  if width<.115:continue
  energy=levels[round(left/step):round(right/step)]
  if not len(energy) or max(energy)<.095:continue
  peak=float(np.argmax(energy))/len(energy)
  amount=min(.98,.4+.35*float(np.mean(energy))+.57*min(span,.55))
  rise=min(.155,width*(.30+.18*peak))
  tail=min(.19,width*.47)
  release=right-tail
  mode={'C':'lag_spread','D':'lag_drop','E':'lag_round','F':'lag_round'}[c]
  events.append((left,f'e {left:.3f} {mode} {amount:.3f} {round(1000*rise/amount)}'))
  events.append((release,f'e {release:.3f} none 0 {round(1000*tail/amount)}'))
  reservations.append([left-.012,right+.012])
 blocked=sorted(blocked+reservations)
 # Carry vowel tension across the central consonant seal. Keep the
 # mouth margins coupled while the outer cheek finishes the previous sound.
 from bisect import bisect_right
 starts=[a for a,b in blocked]
 carry=[]
 free=0.
 for i,(t,c) in enumerate(speech):
  if c not in 'ABGH' or not i or i+1==len(speech):continue
  end,nxt=speech[i+1]
  if end-t<.052:continue
  prev=speech[i-1][1]
  if prev not in 'CDEF' and nxt not in 'CDEF':continue
  vowel=prev if prev in 'CDEF' else nxt
  mode={'C':'lag_wide','D':'lag_press','E':'lag_purse','F':'lag_purse'}[vowel]
  left=max(free,t-.026)
  right=min(duration-.015,end+.122,t+.27)
  j=bisect_right(starts,t)
  if j:left=max(left,blocked[j-1][1])
  if j<len(starts):right=min(right,starts[j])
  if right-left<.089 or left>t+.032:continue
  power=float(levels[min(len(levels)-1,round(t/step))])
  strength=(.68+.24*power)*(1 if c=='A' else .82)
  hold=min(.074,(right-left)*.42)
  events.append((left,f'e {left:.3f} {mode} {strength:.3f} {round(900*hold/strength)}'))
  events.append((left+hold,f'e {left+hold:.3f} none 0 {round(1000*(right-left-hold)/strength)}'))
  free=right+.015
  carry.append([left-.012,free])
 blocked=sorted(blocked+carry)
 jaw=last=free=0.;slot=0
 for i,(t,c) in enumerate(speech):
  if i:
   jaw+=(last-jaw)*(1-np.exp(-(t-speech[i-1][0])/.045))
  last=opening[c]
  if t<free:continue
  while slot<len(blocked) and blocked[slot][1]<=t:slot+=1
  limit=min(duration-.015,blocked[slot][0] if slot<len(blocked) else duration)
  end=speech[i+1][0] if i+1<len(speech) else duration
  goal=last
  if end-t<.052 and i+1<len(speech):
   # Treat a bridge and the following target as one continuous stroke.
   goal=.35*last+.65*opening[speech[i+1][1]]
   end=speech[i+2][0] if i+2<len(speech) else duration
  change=goal-jaw
  if abs(change)<.125 or min(limit,end)-t<.095:continue
  strength=min(.96,abs(change)*2.32)
  mode='lag_open' if change>0 else 'lag_close'
  hold=.061 if change>0 else .072
  release=min(t+hold,end-.045)
  decay=min(.155 if change<0 else .125,limit-release,end-release+.046)
  if decay<.045:continue
  # Runtime ramps by 1000/ms per second. Scale ramp times to cue strength.
  attack=round(43/strength)
  fade=round(1000*decay/strength)
  events.append((t,f'e {t:.3f} {mode} {strength:.3f} {attack}'))
  events.append((release,f'e {release:.3f} none 0 {fade}'))
  free=release+decay+.012

def parse(text):
 poses={};bone={};current=None
 for line in text.splitlines():
  a=line.split()
  if not a or a[0].startswith(('#','//')):continue
  if a[0]=='bone':bone[a[1]]=np.array(a[2:14],float).reshape(3,4)
  elif a[0]=='pose':current=poses.setdefault(a[1],{})
  elif a[0]=='end':current=None
  elif current is not None and a[0] in bone:current[a[0]]=np.array(a[1:7],float)
 return bone,poses
def encode(bones,poses):
 def fmt(x):return ' '.join(f'{v:.7g}' for v in x.ravel())
 lines=['face 1']+['bone '+n+' '+fmt(m) for n,m in bones.items()]
 for name,pose in poses.items():
  lines+=['pose '+name]+[n+' '+fmt(m) for n,m in pose.items()]+['end']
 return '\n'.join(lines)+'\n'
def adapt(text):
 bones,poses=parse(text)
 if not bones or not set('ABCDEFGHX').issubset(poses):raise ValueError('Needs a weighted face rig and A-H/X poses')
 def mix(*parts):
  out={}
  for key,w in parts:
   for n,d in poses.get(key,{}).items():out[n]=out.get(n,0)+w*d
  return out
 for name,parts in {'emphasis':[('brow_up',.73),],'narrow':[('lid_soft',.48),('brow_in',.62)],'glance_l':[('browraise_l',.39),('lid_soft',.23)],'glance_r':[('browraise_r',.39),('lid_soft',.23)]}.items():
  if name not in poses:poses[name]=mix(*parts) or mix(('blink',.09))
  # Audio-triggered expressions must leave the speech articulators free.
  for bone in list(poses[name]):
   if re.search(r'jaw|tongue|lip|mouth',bone,re.I):del poses[name][bone]
 return encode(bones,poses)
