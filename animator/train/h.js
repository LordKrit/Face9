// the page's own code in node: api() against the running server
const fs=require('fs'),vm=require('vm'),D=process.env.APP||'/tmp/an9/out/win/app/';
global.F9=require(D+'face.js');
global.api=async(p,o={})=>{const r=await fetch('http://127.0.0.1:47900/api/'+p,{method:o.method||(o.body?'POST':'GET'),body:o.body,headers:{'X-Key':'k'}});if(!r.ok){const e=new Error((await r.text()).slice(0,200));e.status=r.status;throw e;}return r;};
global.E8=encodeURIComponent;global.fetchApp=n=>fs.readFileSync(D+n);
exports.load=(...n)=>{let s='';for(const f of n)s+=fs.readFileSync(D+f,'utf8').replace(/^'use strict';/m,'')+'\n';vm.runInThisContext(s+';Object.assign(globalThis,{'+n.map(f=>({'speech.js':'Speech','acting.js':'Acting','profiles.js':'Styles','brain.js':'Brain','lips.js':'Lips'})[f]).filter(Boolean).join(',')+'})');};
exports.wav=f=>{const b=fs.readFileSync(f);let o=12;while(b.toString('latin1',o,o+4)!=='data')o+=8+b.readUInt32LE(o+4);const n=b.readUInt32LE(o+4)/2,x=new Float32Array(n);for(let i=0;i<n;i++)x[i]=b.readInt16LE(o+8+i*2)/32768;return x;};
