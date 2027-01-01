import json,numpy as np
D='/tmp/fa/mdl/emb/package/dist/'
m=json.load(open(D+'model.json')); ns={n['name']:n for n in m['modelTopology']['node']}
W={}; buf=b''.join(open(D+p,'rb').read() for p in m['weightsManifest'][0]['paths']); o=0
for w in m['weightsManifest'][0]['weights']:
    t={'float32':np.float32,'int32':np.int32,'bool':np.bool_}[w['dtype']]; n=int(np.prod(w['shape'])); W[w['name']]=np.frombuffer(buf,t,n,o).reshape(w['shape']); o+=n*np.dtype(t).itemsize
print(o,len(buf))
if __name__=='__main__':
    for n in m['modelTopology']['node']:
        if n['op']=='Const': 
            w=W[n['name']]; print('C',n['name'][-95:],w.shape,w.ravel()[:4] if w.size<9 else '')
        else: print(n['op'],n['name'][-80:],'<-',[i[-60:] for i in n['input']],{k:v for k,v in n.get('attr',{}).items() if k in('transpose_a','transpose_b','adj_x','adj_y','strides','padding','axis')} if n['op'] in('MatMul','BatchMatMul','Conv2D') else '')
