/* Velo World quality lab — local seeded material maps. No external images. */
import * as THREE from '../../lib/three/three.module.min.js';
export function random(seed=1){let s=seed>>>0;return()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);}
export const rndRange=(r,a,b)=>a+(b-a)*r();
function hash(x,y,s){let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(s|0,144664877);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}
function noise(u,v,n,s){const x=u*n,y=v*n,a=Math.floor(x),b=Math.floor(y),f=x-a,g=y-b,t=f*f*(3-2*f),w=g*g*(3-2*g);const W=k=>((k%n)+n)%n;let p=hash(W(a),W(b),s),q=hash(W(a+1),W(b),s),r=hash(W(a),W(b+1),s),k=hash(W(a+1),W(b+1),s);return (p+(q-p)*t)*(1-w)+(r+(k-r)*t)*w;}
const cn=(n,a,b)=>Math.min(b,Math.max(a,n));
function canvas(w,h=w){const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')];}
function texture(cv,{repeat=true,aniso=4}={}){const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=repeat?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;t.anisotropy=aniso;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;return t;}
function pixelMap(size,f){const [cv,c]=canvas(size),im=c.createImageData(size,size),d=im.data;for(let y=0;y<size;y++)for(let x=0;x<size;x++){const k=4*(y*size+x),p=f((x+.5)/size,(y+.5)/size,x,y);d[k]=p[0];d[k+1]=p[1];d[k+2]=p[2];d[k+3]=p[3]??255;}c.putImageData(im,0,0);return [cv,c];}
export function makeMaterialSet(){
 // Asfalt: aperiodisch aandoende grijze steenslag, zeer subtiele grovere slijtage.
 const [road]=pixelMap(512,(u,v,x,y)=>{
  const f=(hash(x,y,44)-.5)*24+(noise(u,v,65,2)-.5)*11+(noise(u,v,8,6)-.5)*9;
  const peb=hash(x,y,91)>.965?20:0;
  return [81+f+peb,83+f+peb,82+f+peb];
 });
 const [gravel]=pixelMap(256,(u,v,x,y)=>{const f=(hash(x,y,33)-.5)*49+(noise(u,v,43,12)-.5)*20;return [145+f,139+f,117+f];});
 const [grass]=pixelMap(512,(u,v,x,y)=>{
  const fine=(hash(x,y,81)-.5)*23,patch=(noise(u,v,7,4)-.5)*23,micro=(noise(u,v,44,13)-.5)*15;
  const z=fine+patch+micro;return [103+z,120+z,66+z*.75];
 });
 const [bare]=pixelMap(256,(u,v,x,y)=>{const f=(hash(x,y,13)-.5)*25+(noise(u,v,10,15)-.5)*28;return [132+f,112+f,79+f];});
 function field(kind){
  const spec={wheat:[175,151,83,10,25],meadow:[103,135,62,0,5],plough:[117,87,56,7,32],maize:[89,118,49,6,35],stubble:[168,140,77,8,18],rape:[154,151,62,0,15]}[kind];
  const [cv]=pixelMap(512,(u,v,x,y)=>{
   const [r,g,b,rows,depth]=spec,distort=(noise(u,v,5,89)-.5)*.03,phase=(u+distort)*rows*Math.PI*2;
   const furrow=rows?Math.cos(phase)*depth*.46:0,n=(noise(u,v,9,8)-.5)*31+(noise(u,v,58,69)-.5)*18+(hash(x,y,2)-.5)*25;
   const spots=kind==='rape'&&hash(x,y,5)>.76?17:0;
   return [r+furrow+n+spots,g+furrow+n+spots,b+furrow*.63+n*.62-spots*.2];
  });return cv;
 }
 // Brick map: dimensions correspond to ±1.28m wide, 0.768m high (5x10 joints).
 const [brick,bctx]=canvas(512,320);const br=random(180);bctx.fillStyle='#9b8f7b';bctx.fillRect(0,0,512,320);
 for(let j=-1;j<11;j++)for(let i=-1;i<6;i++){
  const x=i*102.4+(j%2)*51.2,y=j*32,r=br(),rr=137+r*46,gg=75+r*28,bb=49+r*21;
  bctx.fillStyle='rgb('+rr+','+gg+','+bb+')';bctx.fillRect(x+2,y+2,98.4,28);
  bctx.fillStyle='rgba(224,187,148,.16)';bctx.fillRect(x+2,y+2,98.4,2);
  bctx.fillStyle='rgba(55,30,21,.2)';bctx.fillRect(x+2,y+28,98.4,2);
  for(let k=0;k<45;k++){bctx.fillStyle=br()>.5?'rgba(250,195,140,.12)':'rgba(52,30,20,.14)';bctx.fillRect(x+4+br()*93,y+4+br()*24,1+br()*4,1+br()*2);}
 }
 const [plaster]=pixelMap(256,(u,v,x,y)=>{const f=(hash(x,y,23)-.5)*14+(noise(u,v,7,15)-.5)*16;return [213+f,203+f,180+f];});
 function roof(dark){
  const [cv,c]=canvas(512,512);const r=random(dark?61:120);
  c.fillStyle=dark?'#4b4e4b':'#744538';c.fillRect(0,0,512,512);
  for(let j=0;j<16;j++)for(let i=-1;i<9;i++){
   let x=i*64+(j%2)*32,y=j*32;const a=r();
   let base=dark?[57+a*24,61+a*23,62+a*21]:[116+a*39,66+a*27,46+a*20];
   const grad=c.createLinearGradient(x,y,x+62,y);grad.addColorStop(0,'rgb('+base.map(z=>z*.74).join(',')+')');grad.addColorStop(.27,'rgb('+base.map(z=>z*1.12).join(',')+')');grad.addColorStop(.8,'rgb('+base.join(',')+')');grad.addColorStop(1,'rgb('+base.map(z=>z*.77).join(',')+')');
   c.fillStyle=grad;c.fillRect(x+1,y+1,62,29);c.fillStyle='rgba(0,0,0,.26)';c.fillRect(x,y+29,64,3);
   for(let k=0;k<6;k++){c.fillStyle='rgba(255,218,179,.07)';c.fillRect(x+r()*60,y+r()*29,4,1);}
  }
  return cv;
 }
 // Bark: elongated pigment and granular variation, tileable.
 const [bark]=pixelMap(256,(u,v,x,y)=>{const f=(noise(u,v*.25,43,17)-.5)*48+(hash(x,y,8)-.5)*18+(noise(u,v,9,2)-.5)*27;return [94+f,82+f,59+f*.7];});
 const [birch]=pixelMap(256,(u,v,x,y)=>{const f=(hash(x,y,12)-.5)*22+(noise(u,v,14,67)-.5)*26;const mark=noise(u*2,v,19,9)<.19?53:0;return [191+f-mark,182+f-mark,164+f-mark];});
 // A canopy body texture with individual overlapping elliptic leaves; not one flat color.
 const [canopy,cc]=canvas(512);const fr=random(29);cc.fillStyle='#547040';cc.fillRect(0,0,512,512);
 for(let i=0;i<4500;i++){let x=fr()*512,y=fr()*512,w=2+fr()*8,h=1.5+fr()*4.5,t=fr();cc.save();cc.translate(x,y);cc.rotate(fr()*6.28);cc.fillStyle='rgb('+Math.round(53+t*65)+','+Math.round(81+t*66)+','+Math.round(36+t*41)+')';cc.beginPath();cc.ellipse(0,0,w,h,0,0,Math.PI*2);cc.fill();cc.restore();}
 // Alpha-tested leaf spray: transparent spaces form a fine silhouette without
 // transparent-sort overhead. Small separate clusters and leaf highlights.
 const [leaf,lc]=canvas(256);const lr=random(12322);
 for(let i=0;i<260;i++){
  const a=lr()*6.283,rad=Math.sqrt(lr())*.91;
  const x=128+Math.cos(a)*rad*114,y=128+Math.sin(a)*rad*106;
  // Uneven edges, gaps within the spray.
  if(Math.sin(a*5+rad*12)*.12+rad>.96&&lr()>.24)continue;
  let r=lr(),w=3+lr()*10,h=2+lr()*5;lc.save();lc.translate(x,y);lc.rotate(a+lr()*2);
  lc.fillStyle='rgb('+Math.round(63+r*65)+','+Math.round(91+r*69)+','+Math.round(37+r*37)+')';
  lc.beginPath();lc.moveTo(-w,0);lc.quadraticCurveTo(-w*.1,-h,w,0);lc.quadraticCurveTo(w*.03,h,-w,0);lc.fill();
  if(i%3===0){lc.strokeStyle='rgba(205,226,151,.15)';lc.lineWidth=.6;lc.beginPath();lc.moveTo(-w*.65,0);lc.lineTo(w*.75,0);lc.stroke();}
  lc.restore();
 }
 // Alpha clipped grass bunch texture (actual individual blades on crossing cards).
 const [blades,gc]=canvas(128);const gr=random(140);
 for(let i=0;i<57;i++){
  const x=14+gr()*100,h=30+gr()*87,w=1.4+gr()*2.6,dx=(gr()-.5)*35,t=gr();gc.fillStyle='rgb('+Math.round(80+t*54)+','+Math.round(116+t*44)+','+Math.round(37+t*42)+')';
  gc.beginPath();gc.moveTo(x-w,125);gc.quadraticCurveTo(x+dx*.32,125-h*.52,x+dx,125-h);gc.quadraticCurveTo(x+dx*.55,125-h*.48,x+w,126);gc.fill();
 }
 const [cloud,cl]=canvas(512,256);const cr=random(439);
 // Soft cumulus cluster, canvas radial gradients on transparent background.
 for(let i=0;i<25;i++){
  const x=98+cr()*316,y=121+(cr()-.5)*69,rx=29+cr()*53,ry=20+cr()*38;cl.save();cl.translate(x,y);cl.scale(rx,ry);let gg=cl.createRadialGradient(0,-.12,.19,0,0,1);gg.addColorStop(0,'rgba(248,245,229,.92)');gg.addColorStop(.55,'rgba(240,241,231,.70)');gg.addColorStop(1,'rgba(223,233,231,0)');cl.fillStyle=gg;cl.fillRect(-1,-1,2,2);cl.restore();
 }
 const [blob,bc]=canvas(128);const grad=bc.createRadialGradient(64,64,0,64,64,63);grad.addColorStop(0,'rgba(24,33,22,.47)');grad.addColorStop(.43,'rgba(24,33,22,.24)');grad.addColorStop(1,'rgba(24,33,22,0)');bc.fillStyle=grad;bc.fillRect(0,0,128,128);
 const lm=(cv,extra={})=>new THREE.MeshLambertMaterial({map:texture(cv),...extra});
 const mats={
  road:lm(road),gravel:lm(gravel),grass:lm(grass,{vertexColors:true}),bare:lm(bare),
  fields:Object.fromEntries(['wheat','meadow','plough','maize','stubble','rape'].map(k=>[k,lm(field(k),{vertexColors:true})])),
  brick:lm(brick),plaster:lm(plaster),roof:lm(roof(false)),slate:lm(roof(true)),
  bark:lm(bark,{vertexColors:true}),birch:lm(birch,{vertexColors:true}),canopy:lm(canopy,{vertexColors:true}),
  leaves:new THREE.MeshLambertMaterial({map:texture(leaf,{repeat:false}),alphaTest:.32,alphaToCoverage:true,side:THREE.DoubleSide,vertexColors:true}),
  grassCards:new THREE.MeshLambertMaterial({map:texture(blades,{repeat:false}),alphaTest:.45,side:THREE.DoubleSide,vertexColors:true}),
  cloud:new THREE.MeshBasicMaterial({map:texture(cloud,{repeat:false}),transparent:true,opacity:.88,depthWrite:false,toneMapped:false,fog:false}),
  blob:new THREE.MeshBasicMaterial({map:texture(blob,{repeat:false}),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,toneMapped:false})
 };
 return mats;
}
