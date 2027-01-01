import json,re,unicodedata,numpy as np,jax,jax.numpy as jnp
from g import W,D
V=json.load(open(D+'vocab.json')); TR={}
for i,(t,s) in enumerate(V):
    if i>=6 and s is not None: TR[t]=(i,s)
ML=max(map(len,TR))
def tok(s):
    s='▁'+unicodedata.normalize('NFKC',s).strip().replace(' ','▁'); n=len(s); best=[0]+[-1e9]*n; bk=[None]*(n+1)
    for i in range(n):
        if best[i]<-1e8: continue
        for L in range(1,min(ML,n-i)+1):
            q=TR.get(s[i:i+L])
            if q and best[i]+q[1]>best[i+L]: best[i+L]=best[i]+q[1]; bk[i+L]=(i,q[0])
        if best[i+1]<-1e8: best[i+1]=best[i]-20; bk[i+1]=(i,0)
    o=[];i=n
    while i: j,k=bk[i]; o.append(k); i=j
    o=o[::-1]; r=[]
    for k in o:
        if k==0 and r and r[-1]==0: continue
        r.append(k)
    return r[:127]
def get(part,lay=None):
    k=[n for n in W if all(p in n for p in part)]
    assert len(k)==1,(part,k); return jnp.array(W[k[0]])
def params():
    P={'emb':jnp.array(W['module/Embeddings_en']),'tim':get(['TimingSignal/ExpandDims_1'])[0]}
    for l in(0,1):
        L=f'Layer_{l}/TransformerLayer/'
        P[f'{l}']={'a_s':get([L+'layer_prepostprocess','norm_scale']),'a_b':get([L+'layer_prepostprocess','norm_bias']),'q':get([L+'Multi','qkv_transform_single/kernel'])[0,0],'qb':get([L+'Multi','qkv_transform_single/bias']),
         'o':get([L+'Multi','output_transform_single/kernel'])[0,0],'ob':get([L+'Multi','output_transform_single/bias']),'f_s':get([L+'FFN','norm_scale']),'f_b':get([L+'FFN','norm_bias']),
         'c1':get([L+'FFN/conv1/Tensordot/Reshape_1']),'c1b':get([L+'FFN/conv1/bias']),'c2':get([L+'FFN/conv2/Tensordot/Reshape_1']),'c2b':get([L+'FFN/conv2/bias'])}
    P['0']['r']=get(['TransformerLayer/dense/kernel']);P['0']['rb']=get(['TransformerLayer/dense/bias'])
    P['h']=jnp.array(W['module/Encoder_en/hidden_layers/tanh_layer_0/weights']);P['hb']=jnp.array(W['module/Encoder_en/hidden_layers/tanh_layer_0/bias'])
    return P
def ln(x,s,b): m=x.mean(-1,keepdims=True); return (x-m)*jax.lax.rsqrt(((x-m)**2).mean(-1,keepdims=True)+1e-6)*s+b
def enc(P,ids,mask,key=None,drop=0.):
    def dr(x,i): return x if key is None or not drop else x*jax.random.bernoulli(jax.random.fold_in(key,i),1-drop,x.shape)/(1-drop)
    B,T=ids.shape; x=P['emb'][ids]*mask[...,None]; t=jnp.arange(T)[:,None]*jax.lax.stop_gradient(P['tim'])[None]; x=x+jnp.concatenate([jnp.sin(t),jnp.cos(t)],-1)[None]; x=dr(x,0)
    for l in(0,1):
        p=P[str(l)]; d=x.shape[-1]; h=4; y=ln(x,p['a_s'],p['a_b'])@p['q']+p['qb']; q,k,v=[z.reshape(B,T,h,d//h).transpose(0,2,1,3) for z in jnp.split(y,3,-1)]
        a=jax.nn.softmax(q@k.transpose(0,1,3,2)/np.sqrt(d//h)+(1-mask)[:,None,None]*-1e9,-1); y=(a@v).transpose(0,2,1,3).reshape(B,T,d)@p['o']+p['ob']
        x=(x if l else x@p['r']+p['rb'])+dr(y,l*2+1); y=ln(x,p['f_s'],p['f_b']); y=jax.nn.relu(y@p['c1']+p['c1b'])@p['c2']+p['c2b']; x=x+dr(y,l*2+2)
    m=(x*mask[...,None]).sum(1)/jnp.maximum(1,mask.sum(1))[:,None]; return jnp.tanh(m@P['h']+P['hb'])
def pad(L,T=None):
    T=T or max(map(len,L)); I=np.zeros((len(L),T),np.int32); M=np.zeros((len(L),T),np.float32)
    for i,l in enumerate(L): l=l[:T]; I[i,:len(l)]=l; M[i,:len(l)]=1
    return I,M
if __name__=='__main__':
    S=["How old are you?","What is your age?","I will kill you.","You are going to die.","The weather is nice today.","It is sunny outside."]; P=params(); print([tok(s) for s in S[:2]],[[V[i][0] for i in tok(S[2])]])
    e=enc(P,*pad([tok(s) for s in S])); e=e/jnp.linalg.norm(e,axis=1)[:,None]; print(np.round(e@e.T,2))
