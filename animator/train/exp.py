# brain.bin: the sentence model with its two heads, 8 bit per row, for the page
import pickle,json,numpy as np,struct
from use import V
A=pickle.load(open('mdl/feel.pkl','rb')); e=A['e']; out=b''; idx=[]
def put(n,x,q=True):
    global out
    x=np.asarray(x,np.float32); pad=(-len(out))%4; out+=b'\0'*pad
    if q and x.ndim==2: s=np.maximum(abs(x).max(1),1e-9)/127; idx.append([n,list(x.shape),'q',len(out)]); out+=s.astype('<f4').tobytes()+np.round(x/s[:,None]).astype(np.int8).tobytes()
    else: idx.append([n,list(x.shape),'f',len(out)]); out+=x.astype('<f4').tobytes()
put('emb',e['emb']); put('tim',e['tim'],False)
for l in '01':
    for k,v in e[l].items():
        v=np.asarray(v); put(l+k,v.T if v.ndim==2 else v,v.ndim==2)   # (turned, so every row makes one number of the result)
put('h',np.asarray(e['h']).T); put('hb',e['hb'],False); put('w',np.asarray(A['h']['w']).T); put('b',A['h']['b'],False); put('s',np.asarray(A['h']['s'])[None]); put('sb',np.array([A['h']['sb']]),False)
from dom import T
head=json.dumps({'index':idx,'feelings':list(T),'vocab':[t for t,_ in V],'scores':[round(s,3) if s is not None else 0 for _,s in V]},ensure_ascii=False,separators=(',',':')).encode(); 
head+=b' '*((-len(head)-8)%4); open('/tmp/an9/out/win/app/brain.bin','wb').write(b'F9B1'+struct.pack('<I',len(head))+head+out); print(len(head),len(out))
