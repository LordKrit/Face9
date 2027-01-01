# the 15 feelings (+ calm) and studio talk: on top of the GoEmotions training, with lines written for the films
from train import *
M={'admiration':'joy','amusement':'joy','anger':'anger','annoyance':'contempt','approval':None,'caring':'tender','confusion':'doubt','curiosity':'doubt','desire':None,'disappointment':'sad','disapproval':'contempt','disgust':'disgust','embarrassment':None,'excitement':'joy','fear':'fear','gratitude':'joy','grief':'sad','joy':'joy','love':'tender','nervousness':'fear','optimism':'resolve','pride':'joy','realization':'surprise','relief':'joy','remorse':'sad','sadness':'sad','surprise':'surprise','neutral':'calm'}
words=lambda s:set(re.findall(r"[a-z']+",s.lower()))
def near(a,b): a,b=words(a),words(b); return len(a&b)/max(1,len(a|b))
Lx=[(s,F.index(f),0) for f,v in dom.T.items() for s in v.split('|')]; St=[(s,0,1) for s in dom.STUDIO]
Ex=[(s,F.index(f)) for f,v in dom.E.items() for s in v.split('|')]; cl=[max(near(s,t[0]) for t in Lx) for s,_ in Ex]; print('test lines too near to a training line:',[Ex[i][0] for i in range(len(Ex)) if cl[i]>.45])
Ef=[e for e,c in zip(Ex,cl) if c<=.45]; print('test',len(Ef))
def go_():
    o=[]; by={}
    for l in open('mdl/go_train.tsv'):
        t,e,_=l.rstrip('\n').split('\t'); e=e.split(',')
        if len(e)==1 and M[GO[int(e[0])]] and 3<len(t.split())<22: by.setdefault(M[GO[int(e[0])]],[]).append(re.sub(r'\[NAME\]','Anakin',re.sub(r'\[RELIGION\]','Jedi',t)))
    return by
by=go_()
def fit(train,studio,seed,steps=420,bs=48,test=None):
    A=pickle.load(open('mdl/go.pkl','rb')); A={'e':jax.tree.map(jnp.array,A['e']),'h':{'w':jnp.zeros((512,NF)),'b':jnp.zeros(NF),'s':jnp.zeros(512),'sb':jnp.array(-2.)}}; r=np.random.default_rng(seed)
    lab={'e':'e','h':'h'}; opt=optax.chain(optax.clip_by_global_norm(1.),optax.multi_transform({'e':optax.adamw(optax.cosine_decay_schedule(6e-5,steps),weight_decay=.05),'h':optax.adamw(2e-3,weight_decay=.01)},{'e':jax.tree.map(lambda _:'e',A['e']),'h':jax.tree.map(lambda _:'h',A['h'])})); st=opt.init(A)
    f=lambda A,I,M_,key=None,d=0.:(lambda z:(z@A['h']['w']+A['h']['b'],z@A['h']['s']+A['h']['sb']))(enc(A['e'],I,M_,key,d))
    @jax.jit
    def step(A,st,I,M_,Y,S,wt,key):
        def loss(A): a,s=f(A,I,M_,key,.15); ce=-(Y*jax.nn.log_softmax(a)).sum(1); return (ce*(1-S)*wt).mean()+optax.sigmoid_binary_cross_entropy(s,S).mean()*.7
        l,g=jax.value_and_grad(loss)(A); u,st=opt.update(g,st,A); return optax.apply_updates(A,u),st,l
    k=jax.random.PRNGKey(seed); T=24
    for i in range(steps):
        q=[train[j]+(1.,) for j in r.integers(len(train),size=26)]+[studio[j]+(1.,) for j in r.integers(len(studio),size=5)]
        for _ in range(bs-len(q)): c=r.choice(list(by)); q.append((by[c][r.integers(len(by[c]))],F.index(c),0,.35))
        x=[]
        for s,*_ in q:
            if r.random()<.25: s=s.rstrip('.!?')+('.' if r.random()<.7 else '')
            x.append([0 if r.random()<.07 else w for w in tok(s)][:T])
        I,M_=pad(x,T); Y=np.eye(NF)[[a for _,a,_,_ in q]]*.9+.1/NF; k,s=jax.random.split(k); A,st,l=step(A,st,I,M_,Y,np.array([b for _,_,b,_ in q],np.float32),np.array([w for *_,w in q],np.float32),s)
    fj=jax.jit(f)
    def pred(L): I,M_=pad([tok(s)[:40] for s in L],40); a,s=fj(A,I,M_); return np.asarray(jax.nn.softmax(a)),np.asarray(jax.nn.sigmoid(s))
    return A,pred
if __name__=='__main__':
    acc=[]
    for sd in range(3):
        A,pred=fit(Lx,St,sd); p,s=pred([e[0] for e in Ef]); y=np.array([e[1] for e in Ef]); o=np.argsort(-p,1); acc.append(p); print(sd,'top1 %.2f top2 %.2f'%((o[:,0]==y).mean(),(o[:,:2]==y[:,None]).any(1).mean()),flush=True)
        if sd==0: pickle.dump(jax.tree.map(np.asarray,A),open('mdl/feel0.pkl','wb'))
    p=np.mean(acc,0); o=np.argsort(-p,1); print('mean of 3: top1 %.2f top2 %.2f'%((o[:,0]==y).mean(),(o[:,:2]==y[:,None]).any(1).mean()))
    for e,q,pp in zip(Ef,o,p):
        if q[0]!=e[1]: print('  %-60s is %s, said %s %.2f / %s'%(e[0][:60],F[e[1]],F[q[0]],pp[q[0]],F[q[1]]))
