import numpy as np,jax,jax.numpy as jnp,optax,pickle,sys,re,time
from use import *; import dom
rng=np.random.default_rng(0); GO=[l.strip() for l in open('mdl/go_names.txt')]
def rd(s):
    o=[]
    for l in open(f'mdl/go_{s}.tsv'): 
        t,e,_=l.rstrip('\n').split('\t'); t=re.sub(r'\[NAME\]',lambda m:rng.choice(['Anakin','Master','Tyranus','my lord','Padme','Maul','the senator']),t); t=re.sub(r'\[RELIGION\]','Jedi',t); y=np.zeros(28,np.float32); y[[int(i) for i in e.split(',')]]=1; o.append((tok(t)[:48],y))
    return o
F=list(dom.T); NF=len(F)
if __name__=='__main__':
    tr,dv=rd('train'),rd('dev'); print(len(tr)); P=params(); k=jax.random.PRNGKey(0); H={'g':jnp.zeros((512,28)),'gb':jnp.zeros(28)-3}
    A={'e':P,'h':H}; n=len(tr)//64; E=3; lr=optax.warmup_cosine_decay_schedule(0,1.5e-4,300,E*n,1e-6)
    opt=optax.chain(optax.clip_by_global_norm(1.),optax.adamw(lr,weight_decay=.01)); st=opt.init(A)
    f=lambda A,I,M,key=None,d=0.:enc(A['e'],I,M,key,d)@A['h']['g']*4+A['h']['gb']
    @jax.jit
    def step(A,st,I,M,Y,key):
        l,g=jax.value_and_grad(lambda A:optax.sigmoid_binary_cross_entropy(f(A,I,M,key,.1),Y).sum(1).mean())(A); u,st=opt.update(g,st,A); return optax.apply_updates(A,u),st,l
    fj=jax.jit(f); t=time.time()
    def ev(A):
        R=[];Y=[]
        for i in range(0,len(dv),64):
            b=dv[i:i+64]; b+= [dv[0]]*(64-len(b)); R.append(fj(A,*pad([x for x,_ in b],48))); Y+=[y for _,y in b]
        R=np.concatenate(R)[:len(dv)];Y=np.array(Y)[:len(dv)]; p=R>-1.; tp=(p&(Y>0)).sum(0); return 'micro F1 %.3f macro %.3f'%(2*tp.sum()/(p.sum()+Y.sum()),np.mean(2*tp/(p.sum(0)+Y.sum(0)+1e-9)))
    for e in range(E):
        o=rng.permutation(len(tr)); tl=0
        # buckets
        o=np.concatenate([b[np.argsort([len(tr[j][0]) for j in b])] for b in np.array_split(o,len(o)//3200)]); B=[o[i*64:i*64+64] for i in range(n)]; rng.shuffle(B)
        for i,b in enumerate(B):
            q=[tr[j] for j in b]; T=max(len(x) for x,_ in q); T=next(t for t in(16,24,32,48) if t>=T); I,M=pad([[0 if rng.random()<.05 else w for w in x] for x,_ in q],T); k,s=jax.random.split(k); A,st,l=step(A,st,I,M,np.array([y for _,y in q]),s); tl+=float(l)
            if i==50 and not e: print('%.3f s/step'%((time.time()-t)/51),flush=True)
        print(e,tl/n,ev(A),'%.0fs'%(time.time()-t),flush=True)
    pickle.dump(jax.tree.map(np.asarray,A),open('mdl/go.pkl','wb'))
