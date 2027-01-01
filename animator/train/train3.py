from train2 import *
P_=[];A_=[]
y=np.array([e[1] for e in Ef])
ev=lambda p:(lambda o:'top1 %.2f top2 %.2f'%((o[:,0]==y).mean(),(o[:,:2]==y[:,None]).any(1).mean()))(np.argsort(-p,1))
for sd in range(3):
    A,pred=fit(Lx,St,sd,steps=620); p,s=pred([e[0] for e in Ef]); print(sd,ev(p),'studio false alarms',(s>.5).sum(),flush=True); P_.append(p); A_.append(jax.tree.map(np.asarray,A))
print('mean',ev(np.mean(P_,0))); Av=jax.tree.map(lambda *x:sum(x)/3,*A_); pickle.dump(Av,open('mdl/feel.pkl','wb'))
f=lambda A,I,M_:(lambda z:(z@A['h']['w']+A['h']['b'],z@A['h']['s']+A['h']['sb']))(enc(A['e'],I,M_)); I,M_=pad([tok(e[0])[:40] for e in Ef],40); a,s=f(Av,I,M_); p=np.asarray(jax.nn.softmax(a)); print('weights averaged',ev(p)); json.dump([[e[0],F[e[1]],[round(float(v),3) for v in q]] for e,q in zip(Ef,p)],open('mdl/test.json','w'))
for n in('Maul_Plagueis','Gunray_Plag','dooku_2','SidiousCH241'):
    t=json.load(open(f'wav/{n}.words.json'))['text']; L=re.findall(r'[^.!?]+[.!?]+',t); I,M_=pad([tok(x.strip())[:40] for x in L],40); a,s=f(Av,I,M_); q=np.asarray(jax.nn.softmax(a)); s=np.asarray(jax.nn.sigmoid(s)); print('==',n)
    for x,qq,ss in zip(L,q,s): o=np.argsort(-qq); print('  %-70s %-9s %.2f %-9s studio %.2f'%(x.strip()[:70],F[o[0]],qq[o[0]],F[o[1]],ss))
