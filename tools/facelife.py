"""Python port of the Movie Duels face runtime (cg_face.cpp CG_FaceUpdate) with the pass-13
head-life layer, for offline previews. Same state machine, constants and xorshift RNG, so a
preview shows what the game does: lipsync blend, .lip expression cues, irregular blinks
(double/half, pause blinks), eye darts and glances (look_* poses), moods, brow/lid micro
motion, talk emphasis, and head drift / breathing / nods / gaze follow."""
import math
VIS='ABCDEFGHX'
JAWO=(0.,.0698,.2446,.5348,.3199,.1144,.0167,.2027,0.)   # jaw opening per viseme A..H,X
class Rng:
    def __init__(s,seed):s.s=seed&0xffffffff or 1
    def __call__(s):
        x=s.s;x^=(x<<13)&0xffffffff;x^=x>>17;x^=(x<<5)&0xffffffff;s.s=x&0xffffffff
        return (s.s&0xffffff)/16777216.0
    def range(s,r):return r[0]+(r[1]-r[0])*s()
def saccade_tau(deg):
    # a saccade takes about 25 ms + 2.4 ms per degree; an exponential ease is 95 % there after three taus
    return (.025+.0024*abs(deg))/3
DIRW=(15.54,6.46,17.69,7.44,16.80,7.89,20.38,7.79)   # right, then every 45 degrees over up
def saccade_dir(r):
    x=r()*99.99;k=0
    while k<7 and x>=DIRW[k]:x-=DIRW[k];k+=1
    a=k*.78539816
    return -math.sin(a),-math.cos(a)   # pitch (down +), yaw (left +)
def vergence_angle(dist):return min(6.,math.degrees(math.atan(1.1/dist))) if dist>1 else 0.
def parse_profiles(text):
    out={};cur=None
    for line in text.splitlines():
        a=line.split()
        if not a or a[0].startswith(('#','//')):continue
        if a[0]=='profile':cur=out.setdefault(a[1],{'moods':[]});continue
        if a[0]=='end':cur=None;continue
        if cur is None:continue
        k=a[0];v=[x for x in a[1:]]
        if k=='mood':cur['moods'].append((v[0],float(v[1])))
        elif k=='combat':cur['combat']=(v[0],float(v[1]),float(v[2]) if len(v)>2 else .6,float(v[3]) if len(v)>3 else .12)
        else:cur[k]=[float(x) for x in v]
    return out
class Profile:
    def __init__(s,d):
        g=lambda k,dflt:d.get(k,dflt)
        s.moods=d.get('moods') or [('neutral',4),('thoughtful',1),('lid_soft',1)]
        s.moodStrength=g('moodStrength',[.35])[0];s.moodHold=g('moodHold',[4,10])
        s.blinkGap=g('blink',[2,6]);s.doubleBlink=g('doubleBlink',[.12])[0];s.halfBlink=g('halfBlink',[.1])[0]
        s.blinkLen=g('blinkLen',[200,300]);s.vergence=g('vergence',[1.])[0]
        sac=g('saccade',[.6,2.5,3]);s.saccadeGap=sac[:2];s.saccadeSize=sac[2]
        gl=g('glance',[.12,14]);s.glance,s.glanceSize=gl
        s.micro=g('micro',[.12])[0];s.talkEmphasis=g('talkEmphasis',[.5])[0]
        s.combat=d.get('combat',('focus',.6,.6,.12))
        s.headDrift=g('headDrift',[.9,1.4,.7]);br=g('breath',[.3,.24]);s.breath,s.breathRate=br
        s.nod=g('nod',[1.8])[0];s.headLead=g('headLead',[0.12])[0];s.shiftHz=g('shiftHz',[1.1])[0];s.speechJitter=g('speechJitter',[0.0])[0];
        vd=g('visDynamics',[0,0,0,0]);s.visHz,s.visHzContact,s.lipHz,s.lipDamp=(list(vd)+[0,0,0,0])[:4];s.mouthAsym=g('mouthAsym',[0.0])[0];s.headShift=g('headShift',[3.0,1.2,1.2]);s.shiftGap=g('shiftGap',[1.2,2.8]);s.headTalk=g('headTalk',[1.5])[0];s.headFollow=g('headFollow',[.3])[0];s.pauseBlink=g('pauseBlink',[.35])[0]
class FaceLife:
    def __init__(s,profile,poses,lip_text,lip_start_ms,seed=0x9E3779B9^1,head_life=True,dir_text='',look_map=None):
        s.pr=profile;s.poses=poses;s.head_life=head_life
        s.lip=[];s.cues=[]
        for line in lip_text.splitlines():
            f=line.split()
            if not f:continue
            if f[0]=='e':s.cues.append((round(float(f[1])*1000),f[2],float(f[3]),int(f[4])))
            else:s.lip.append((round(float(f[0])*1000),VIS.index(f[1])))
        # direction track (<sound>.dir, Face9 Direct): eye/brow layer, head direction, gaze, look-at
        s.dcues=[]
        for line in (dir_text or '').splitlines():
            f=line.split('#')[0].split()
            if len(f)>=2 and f[0] in 'lhgkb':s.dcues.append((round(float(f[1])*1000),f[0],f[2:]))
        s.dcues.sort(key=lambda c:c[0]);s.nextD=0;s.lookMap=look_map or {}
        s.lay='';s.layW=0;s.layTarget=0;s.layRate=3;s.layPrev='';s.layPrevW=0;s.exprPrev='';s.exprPrevW=0
        s.dGoal=[0,0,0];s.hBase=[0,0,0];s.dd=[0,0,0];s.dv=[0,0,0];s.dW=6.;s.gOn=False;s.gGoal=[0,0];s.gg=[0,0];s.gTau=.05;s.look=None
        s.lipStart=lip_start_ms;s.lipEnd=lip_start_ms+(s.lip[-1][0] if s.lip else 0)+100
        s.vis=[0]*8+[1];s.visV=[0.]*9;s.visL=[0]*8+[1];s.visLV=[0.]*9;s.expr='';s.exprW=0;s.exprTarget=0;s.exprRate=4;s.exprUntil=0;s.nextCue=0
        s.rng=Rng(seed);s.init=False;s.lastTime=None
        s.blinkStart=-1000;s.blinkLen=150;s.secondBlink=0;s.blinkDepth=1;s.nextBlink=0
        s.mood='';s.moodPrev='';s.moodW=s.moodPrevW=s.moodTarget=0;s.moodUntil=0
        s.phase=[0]*4;s.hphase=[0]*8;s.tension=0
        s.eyeOff=[0,0];s.eyeGoal=[0,0];s.eyeTau=.012;s.verg=0;s.headNow=[0,0,0];s.nextSaccade=0;s.glanceUntil=0
        s.emphasis=0;s.lastViseme=8;s.lastVol=0;s.aheadViseme=8
        s.head=[0,0,0];s.headVel=[0,0,0];s.beat=[0,0,0];s.beatVel=[0,0,0];s.beatGoal=[0,0,0];s.beatUntil=0
        s.talkLift=0;s.talkE=0;s.jit=[0,0,0];s.sp=[0,0,0];s.sv=[0,0,0];s.asym=0;s.asymGoal=0;s.shift=[0,0,0];s.nextShift=0;s.lastQuiet=0;s.wasSpeaking=False;s.speakSince=0;s.quietSince=0;s.lastBlinkAt=-100000;s.pauseBlinked=False
    def new_shift(s,now):
        # a held change of head attitude at a phrase start or on a stressed beat: turn back across
        # the centre more often than further out, so the head wanders around neutral
        pr=s.pr;r=s.rng
        side=-1 if s.shift[1]>0 else 1
        if r()<.3:side=-side
        s.shift=[pr.headShift[1]*(r()*2-1),side*pr.headShift[0]*(.35+.65*r()),pr.headShift[2]*(r()*2-1)]
        s.nextShift=now+int(r.range(pr.shiftGap)*1000)
        s.asymGoal=r()   # a new attitude also changes how one corner of the mouth pulls
    def step(s,now,vol=0):
        """now: game time in ms. vol: voice volume (0..~12, like gi.VoiceVolume). Returns (weights, head offset deg)."""
        pr=s.pr;r=s.rng
        dt=.016 if s.lastTime is None else (now-s.lastTime)*.001
        if dt<0 or dt>.25:dt=.016
        s.lastTime=now
        target=[0.]*9
        if s.lip and now<s.lipEnd:
            t=now-s.lipStart;k=0
            while k+1<len(s.lip) and s.lip[k+1][0]<=t:k+=1
            target[s.lip[k][1]]=1.
        else:target[8]=1.
        if pr.visHz>0:
            # weighted mouth (pass 17): a critically damped spring instead of the 45 ms first-order
            # step, so strokes accelerate and decelerate like a moving mass. Lip contacts (A, G) and
            # the rest pose use the quicker spring so closures still land on time. The lips ride a
            # second, softer and slightly under-damped spring: they trail the jaw and settle.
            # A bilabial release (leaving A/G) is also fast, like a real plosive burst.
            contact=target[0]>.5 or target[6]>.5 or target[8]>.5 or (pr.lipDamp>0 and s.vis[0]+s.vis[6]>.45)
            w=6.2831853*(pr.visHzContact if contact else pr.visHz)
            wl=6.2831853*pr.lipHz*(pr.visHzContact/pr.visHz if contact else 1.)
            n=max(1,int(math.ceil(dt/.004)));h=dt/n
            for _ in range(n):
                for i in range(9):
                    s.visV[i]+=(w*w*(target[i]-s.vis[i])-2*w*s.visV[i])*h;s.vis[i]+=s.visV[i]*h
                    s.visLV[i]+=(wl*wl*(target[i]-s.visL[i])-2*pr.lipDamp*wl*s.visLV[i])*h;s.visL[i]+=s.visLV[i]*h
        else:
            kv=1-math.exp(-dt/.045)
            for i in range(9):s.vis[i]+=(target[i]-s.vis[i])*kv
            s.visL=list(s.vis)
        if s.exprUntil and now>s.exprUntil:s.exprTarget=0;s.exprUntil=0
        st_=s.exprRate*dt
        if s.exprW<s.exprTarget:s.exprW=min(s.exprTarget,s.exprW+st_)
        elif s.exprW>s.exprTarget:s.exprW=max(s.exprTarget,s.exprW-st_)
        s.exprPrevW=max(0,s.exprPrevW-st_)
        # direction track
        t_=now-s.lipStart
        while s.nextD<len(s.dcues) and s.dcues[s.nextD][0]<=t_ and now<s.lipEnd+4000:
            _,k,a=s.dcues[s.nextD];s.nextD+=1
            ms=max(1,float(a[-1])) if len(a)>1 else 300.
            if k=='b':s.nextBlink=now;continue
            if k=='l':
                if a[0]=='none':s.layTarget=0
                else:
                    if a[0]!=s.lay:
                        if s.layW>s.layPrevW:s.layPrev=s.lay;s.layPrevW=s.layW
                        s.layW=0
                    s.lay=a[0];s.layTarget=float(a[1])
                s.layRate=1000/ms
            elif k=='h':s.hBase=[float(a[0]),float(a[1]),float(a[2])];s.dGoal=list(s.hBase);s.dW=3.9/(ms/1000)
            elif k=='g':
                if a[0]=='off':s.gOn=False
                else:s.gOn=True;s.gGoal=[float(a[0]),float(a[1])]
                s.gTau=ms/3000
            elif k=='k':
                if a[0]=='off':s.look=None;s.gOn=False;s.gTau=saccade_tau(max(abs(x) for x in s.gg));s.dGoal=list(s.hBase)
                else:s.look=a[0];s.dW=3.9/(ms/1000 if len(a)>1 else .6);s.gTau=saccade_tau(0)
        if s.look:
            # look-at: the head takes ~65 % of the turn on top of its directed attitude. The eyes jump to the
            # target at once, as far as they reach, and turn back while the head catches up.
            # look_map: name -> (yaw, pitch) or (yaw, pitch, distance in units)
            yaw,pitch=s.lookMap.get(s.look,(0,0))[:2]
            s.dGoal=[s.hBase[0]+pitch*.6,s.hBase[1]+yaw*.65,s.hBase[2]-yaw*.05];s.gOn=True
            s.gGoal=[max(-18,min(18,pitch-s.headNow[0])),max(-22,min(22,yaw-s.headNow[1]))]
            miss=max(abs(s.gGoal[0]-s.gg[0]),abs(s.gGoal[1]-s.gg[1]))
            if miss>6:s.gTau=max(s.gTau,saccade_tau(miss))
            elif miss<1.5:s.gTau=saccade_tau(0)
        if now>s.lipEnd+1200 and s.nextD>=len(s.dcues) and s.dcues:
            # after the line the direction relaxes back to neutral, slowly and eased
            if s.look:s.gTau=.06
            s.dcues=[];s.nextD=0;s.look=None;s.gOn=False;s.layTarget=0;s.layRate=1000/900;s.dGoal=[0,0,0];s.hBase=[0,0,0];s.dW=3.9/1.1
        lr=s.layRate*dt
        s.layW=min(s.layTarget,s.layW+lr) if s.layW<s.layTarget else max(s.layTarget,s.layW-lr);s.layPrevW=max(0,s.layPrevW-lr)
        span=min(dt,.1);n_=int(math.ceil(span/.008));hh=span/n_ if n_ else 0
        for _ in range(n_):
            for i in range(3):
                s.dv[i]+=(s.dW*s.dW*(s.dGoal[i]-s.dd[i])-2*s.dW*s.dv[i])*hh;s.dd[i]+=s.dv[i]*hh
        kg=1-math.exp(-dt/max(.008,s.gTau))
        for i in range(2):s.gg[i]+=((s.gGoal[i] if s.gOn else 0)-s.gg[i])*kg
        if not s.init:
            s.init=True
            s.nextBlink=now+int(r()*pr.blinkGap[1]*1000);s.moodUntil=now+int(r()*pr.moodHold[1]*1000)
            s.nextSaccade=now+int(r()*1500);s.phase=[r()*100 for _ in range(4)];s.hphase=[r()*100 for _ in range(8)]
        speaking=(bool(s.lip) and now<s.lipEnd) or vol>0
        life=True
        idleScale=1-min(1,s.exprW)
        s.tension=max(0,s.tension-pr.combat[3]*dt)
        if now>=s.nextBlink:
            s.blinkStart=now;s.lastBlinkAt=now
            s.blinkLen=max(60,int(r.range(pr.blinkLen)))
            s.blinkDepth=.55+.2*r() if r()<pr.halfBlink else 1.
            gap=r.range(pr.blinkGap)*(1+s.tension*.8)
            if r()<.15:gap*=.4
            s.nextBlink=now+int(gap*1000)
            s.secondBlink=now+s.blinkLen+70+int(r()*80) if r()<pr.doubleBlink else 0
        if s.secondBlink and now>=s.secondBlink:s.blinkStart=now;s.blinkDepth=1.;s.secondBlink=0
        b=(now-s.blinkStart)/s.blinkLen;blink=0.
        if 0<=b<1:
            # eased blink: the lid speeds up and lands shut, then opens quickly and slows at the end
            if b<.35:u=b/.35;blink=s.blinkDepth*u*u*(3-2*u)
            else:u=(b-.35)/.65;blink=s.blinkDepth*(1-u)*(1-u)
        if now>=s.nextSaccade:
            size=pr.saccadeSize*(1-s.tension*.6)
            glance=s.tension<.3 and r()<pr.glance
            if glance:size=pr.glanceSize;s.glanceUntil=now+400+int(r()*900)
            # step from where the eyes are, along one of eight directions; a step that would leave the range
            # goes the other way. A glance starts from straight ahead.
            d=saccade_dir(r);reach=size*(.4+.6*r() if glance else .4+.8*r());rg=(size*.5,size)
            for i in range(2):
                a=0. if glance else max(-rg[i],min(rg[i],s.eyeGoal[i]));m=d[i]*reach*(.5 if i==0 else 1.)
                s.eyeGoal[i]=max(-rg[i],min(rg[i],a-m if abs(a+m)>rg[i] else a+m))
            s.eyeTau=saccade_tau(max(abs(s.eyeGoal[i]-s.eyeOff[i]) for i in range(2)))
            s.nextSaccade=now+int(r.range(pr.saccadeGap)*1000)
            if glance:s.nextSaccade=s.glanceUntil
            if glance and r()<.5 and not s.secondBlink:s.nextBlink=now+60
        elif s.glanceUntil and now>=s.glanceUntil:
            s.glanceUntil=0;s.eyeGoal=[g*.15 for g in s.eyeGoal];s.eyeTau=saccade_tau(max(abs(s.eyeGoal[i]-s.eyeOff[i]) for i in range(2)))
        ke=1-math.exp(-dt/s.eyeTau)
        for i in range(2):s.eyeOff[i]+=(s.eyeGoal[i]*(.25 if s.gOn else 1)-s.eyeOff[i])*ke
        if now>=s.moodUntil and pr.moods:
            total=sum(w for _,w in pr.moods);x=r()*total;pick=pr.moods[-1][0]
            for m,w in pr.moods:
                if x<w:pick=m;break
                x-=w
            if pick=='neutral':pick=''
            if pick!=s.mood:s.moodPrev=s.mood;s.moodPrevW=s.moodW;s.mood=pick;s.moodW=0
            s.moodTarget=pr.moodStrength*(.6+.4*r());s.moodUntil=now+int(r.range(pr.moodHold)*1000)
        km=1-math.exp(-dt/1.2);s.moodW+=(s.moodTarget-s.moodW)*km;s.moodPrevW+=(0-s.moodPrevW)*km
        if speaking:
            vis=8
            for i in range(9):
                if target[i]>.5:vis=i
            jump=vol-s.lastVol>4
            stress=((vis in (3,2)) and s.lastViseme in (0,8,1)) or jump
            if stress and r()<.6:s.emphasis=.6+.4*r()
            # head gestures lead the voice (~100 ms in filmed dialogue): read the stress from the
            # lip track headLead seconds ahead when a track is playing
            ahead=vis
            if s.lip and now<s.lipEnd:
                ta=now-s.lipStart+int(pr.headLead*1000);k=0
                while k+1<len(s.lip) and s.lip[k+1][0]<=ta:k+=1
                ahead=s.lip[k][1]
            hstress=(((ahead in (3,2)) and s.aheadViseme in (0,8,1)) or jump) if s.lip and now<s.lipEnd else stress
            s.aheadViseme=ahead
            if hstress and r()<.6:
                strength=.6+.4*r()
                if s.head_life and pr.headShift[0]>0 and now>=s.nextShift:s.new_shift(now)
                if s.head_life and pr.nod>0 and now>=s.beatUntil:
                    s.beatGoal=[pr.nod*(.55+.45*strength),pr.nod*.35*(r()*2-1),pr.nod*.25*(r()*2-1)]
                    s.beatUntil=now+90+int(r()*60)
            s.lastViseme=vis;s.lastVol=vol
        s.emphasis*=math.exp(-dt/.35)
        if s.head_life:
            tt=now*.001;talk=pr.headTalk if speaking else 1.;calm=1-.5*s.tension
            fa=(.071,.053,.061);fb=(.19,.137,.163);goal=[0,0,0]
            for i in range(3):
                n=.62*math.sin(6.2831853*fa[i]*tt+s.hphase[i])+.38*math.sin(6.2831853*fb[i]*tt+s.hphase[i+3])
                goal[i]=pr.headDrift[i]*n*talk*calm
            goal[0]+=pr.breath*math.sin(6.2831853*pr.breathRate*tt+s.hphase[6])
            # syllable-rate head motion whose size follows how open the mouth will be headLead ahead
            # (filmed speakers' heads move faster when they speak louder, slightly before the sound)
            if s.lip and now<s.lipEnd:
                ta=now-s.lipStart+int(pr.headLead*1000);k=0
                while k+1<len(s.lip) and s.lip[k+1][0]<=ta:k+=1
                e=min(1.,(.0,.0,.07,.245,.535,.32,.114,.017,.203,0.)[[0,1,2,3,4,5,6,7,8].index(s.lip[k][1])+1]/.3) if False else min(1.,JAWO[s.lip[k][1]]/.3)
            else:e=min(1.,vol/8.)
            s.talkE+=(e-s.talkE)*(1-math.exp(-dt/.12))
            s.jit=[0,0,0]
            for i,(fa_,fb_,fc_) in enumerate(((1.7,2.3,3.1),(1.9,2.6,3.4),(1.5,2.1,2.9))):
                s.jit[i]=pr.speechJitter*s.talkE*(.5*math.sin(6.2831853*fa_*tt+s.hphase[i]*1.3)+.3*math.sin(6.2831853*fb_*tt+s.hphase[i+3]*1.7)+.2*math.sin(6.2831853*fc_*tt+s.hphase[7]+i))*(1,1.3,.7)[i]
            goal[0]+=pr.headFollow*s.eyeGoal[0];goal[1]+=pr.headFollow*s.eyeGoal[1]
            s.talkLift+=((-.7 if speaking else 0)-s.talkLift)*(1-math.exp(-dt/.6));goal[0]+=s.talkLift
            if speaking and not s.wasSpeaking:
                s.speakSince=now
                if pr.headShift[0]>0 and now-s.lastQuiet>300:s.new_shift(now)
            if not speaking:
                s.lastQuiet=now
                if now-s.speakSince>1500:s.shift=[x*math.exp(-dt/2.0) for x in s.shift]
            s.asym+=(s.asymGoal-s.asym)*(1-math.exp(-dt/.5))
            if not speaking and s.wasSpeaking and now-s.speakSince>800 and pr.nod>0:
                s.beatGoal=[pr.nod*.6,0,0];s.beatUntil=now+260
            s.wasSpeaking=speaking
            if s.beatUntil and now>=s.beatUntil:s.beatGoal=[0,0,0];s.beatUntil=0
            w1=6.2831853*1.1;w2=6.2831853*3.0;w3=6.2831853*pr.shiftHz;span=min(dt,.1);n_=int(math.ceil(span/.008));h=span/n_ if n_ else 0
            for _ in range(n_):
             for i in range(3):
                # held head shifts get their own, quicker spring so they can lead the voice
                s.sv[i]+=(w3*w3*(s.shift[i]-s.sp[i])-2*w3*s.sv[i])*h;s.sp[i]+=s.sv[i]*h
                s.headVel[i]+=(w1*w1*(goal[i]-s.head[i])-2*w1*s.headVel[i])*h;s.head[i]+=s.headVel[i]*h
                s.beatVel[i]+=(w2*w2*(s.beatGoal[i]-s.beat[i])-2*w2*s.beatVel[i])*h;s.beat[i]+=s.beatVel[i]*h
            if s.lip and now<s.lipEnd:
                if target[8]>.5:
                    if not s.quietSince:s.quietSince=now;s.pauseBlinked=False
                    if not s.pauseBlinked and now-s.quietSince>=150:
                        s.pauseBlinked=True
                        if now-s.lastBlinkAt>900 and r()<pr.pauseBlink:s.nextBlink=now
                else:s.quietSince=0
        if s.cues and now<s.lipEnd:
            t=now-s.lipStart
            while s.nextCue<len(s.cues) and s.cues[s.nextCue][0]<=t:
                _,pose,w,blend=s.cues[s.nextCue];s.nextCue+=1
                s.exprRate=1000/max(1,blend)
                if pose=='none':s.exprTarget=0
                else:
                    if s.expr!=pose:
                        # cross-fade: the old expression fades out while the new one comes in
                        if s.exprW>s.exprPrevW:s.exprPrev=s.expr;s.exprPrevW=s.exprW
                        s.exprW=0
                    s.expr=pose;s.exprTarget=w
                s.exprUntil=s.lipEnd+600
        W={}
        def add(name,w,idle=False):
            if w<=.001 or not name:return
            if '|' in name:
                if name.split('|')[0] not in s.poses:return
            elif name not in s.poses:return
            W[name]=W.get(name,0)+w
        for i,k in enumerate(VIS):
            if pr.visHz>0:
                # jaw/teeth/tongue/cheeks on the jaw spring, lip bones on the lip spring
                add(k+'|jaw',min(1,max(0,s.vis[i])));add(k+'|lip',min(1,max(0,s.visL[i])))
            else:add(k,s.vis[i])
        if s.expr:add(s.expr,s.exprW)
        if s.exprPrev:add(s.exprPrev,s.exprPrevW)
        add(s.lay,s.layW);add(s.layPrev,s.layPrevW)
        add('blink',blink)
        # inward turn of each eye (degrees): the left eye looks at yaw - verg, the right eye at yaw + verg
        near=s.lookMap.get(s.look,()) if s.look else ()
        s.verg+=((vergence_angle(near[2])*pr.vergence if len(near)>2 else 0)-s.verg)*(1-math.exp(-dt/.1))
        if 'look_left' in s.poses:
            ey=[max(-18,min(18,s.eyeOff[0]+s.gg[0])),max(-22,min(22,s.eyeOff[1]+s.gg[1]))]
            add('look_left',max(0,ey[1])/10);add('look_right',max(0,-ey[1])/10)
            add('look_down',max(0,ey[0])/10);add('look_up',max(0,-ey[0])/10)
        if idleScale>0:
            calm=1-s.tension
            add(s.mood,s.moodW*idleScale*calm);add(s.moodPrev,s.moodPrevW*idleScale*calm)
            add(s.pr.combat[0],s.tension*s.pr.combat[1]*idleScale)
            tt=now*.001
            n1=.5+.5*math.sin(tt*.37+s.phase[0])*math.sin(tt*.91+s.phase[1])
            n2=.5+.5*math.sin(tt*.53+s.phase[2])*math.sin(tt*1.27+s.phase[3])
            add('brow_up',(n1*pr.micro+s.emphasis*pr.talkEmphasis)*idleScale)
            add('brow_in',n2*pr.micro*.7*idleScale)
            add('lid_soft',(1-n1)*pr.micro*idleScale)

        # mouth asymmetry rides with the head attitude; small, corner-only, so it stays half on under expressions
        side=pr.mouthAsym*(1-.5*min(1,s.exprW))
        add('side_l',max(0,s.asym-.5)*2*side);add('side_r',max(0,.5-s.asym)*2*side)
        # a directed head keeps its life (drift, beats, jitter) but the wandering attitude shifts shrink
        held=.35 if (any(abs(x)>.5 for x in s.dGoal) or s.look) else 1.
        s.heldK=getattr(s,'heldK',1.)+(held-getattr(s,'heldK',1.))*(1-math.exp(-dt/.4))
        head=[s.head[i]+s.beat[i]+s.sp[i]*s.heldK+s.jit[i]+s.dd[i] for i in range(3)] if s.head_life else list(s.dd)
        s.headNow=head
        return W,head
