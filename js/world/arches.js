/* Velo World — eigen sportieve evenementenstijl.
 * Portalen: origine op het wegdek, rijrichting +Z, ≥8,8 m vrije breedte,
 * ≥5,5 m vrije hoogte. Bord: origine voet paal, paneel naar -Z.
 * Tekst wordt lokaal gerasterd met systeemfonts. */
import * as THREE from '../../lib/three/three.module.min.js';

const FONT='-apple-system, system-ui, sans-serif';
const GREEN='#214f47', CREAM='#f6eedc', TOP='#b9473b', CHARCOAL='#263333';
const ARCH_TYPES=Object.freeze(['start','finish','startfinish','klim','top']);
const SIGN_TYPES=Object.freeze(['helling','voorklim','km']);

function validColor(value,fallback){
  return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
}
function readable(hex){
  const c=new THREE.Color(hex);
  const l=.2126*c.r+.7152*c.g+.0722*c.b;
  return l>.39?'#172a26':'#fff9ed';
}
// Samenvoegen van de gekleurde constructie voorkomt één draw call per profiel.
class Solid {
  constructor(){this.p=[];this.c=[];}
  add(g,hex){
    const p=g.attributes.position,k=g.index,c=new THREE.Color(hex);
    for(let i=0,n=k?k.count:p.count;i<n;i++){
      const j=k?k.getX(i):i;this.p.push(p.getX(j),p.getY(j),p.getZ(j));this.c.push(c.r,c.g,c.b);
    }
    g.dispose();
  }
  box(x,y,z,w,h,d,c,rz=0){
    const g=new THREE.BoxGeometry(w,h,d);if(rz)g.rotateZ(rz);g.translate(x,y,z);this.add(g,c);
  }
  mesh(name){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));
    g.computeVertexNormals();g.computeBoundingSphere();
    const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}));
    m.name=name;return m;
  }
}
function texture(w,h,draw,scale=1){
  const cv=document.createElement('canvas');cv.width=Math.round(w*scale);cv.height=Math.round(h*scale);
  const ctx=cv.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Canvas 2D ontbreekt.');
  ctx.scale(cv.width/w,cv.height/h);
  draw(ctx,w,h);
  const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;
  t.anisotropy=4;t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;
  return t;
}
function fitText(ctx,value,x,y,maxWidth,maxPx,weight,color){
  const str=String(value??'');
  if(!str)return;
  let px=maxPx;
  ctx.font=weight+' '+px+'px '+FONT;
  const width=ctx.measureText(str).width;
  if(width>maxWidth){px=Math.max(12,Math.floor(px*maxWidth/width));ctx.font=weight+' '+px+'px '+FONT;}
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;
  // Canvas maxWidth beschermt ook extreme route-/klimnamen.
  ctx.fillText(str,x,y,maxWidth);
}
function checker(ctx,x,y,w,h,size=32){
  ctx.fillStyle='#f1eadc';ctx.fillRect(x,y,w,h);
  ctx.fillStyle='#243130';
  for(let i=0;i<Math.ceil(w/size);i++)for(let j=0;j<Math.ceil(h/size);j++)
    if((i+j)%2===0)ctx.fillRect(x+i*size,y+j*size,Math.min(size,w-i*size),Math.min(size,h-j*size));
}
function stripes(ctx,x,y,w,h){
  ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
  ctx.fillStyle=CREAM;ctx.fillRect(x,y,w,h);
  ctx.fillStyle=TOP;
  for(let i=-3;i<Math.ceil(w/64)+3;i++){
    const a=x+i*64;ctx.beginPath();ctx.moveTo(a,y);ctx.lineTo(a+32,y);
    ctx.lineTo(a+32-h*.48,y+h);ctx.lineTo(a-h*.48,y+h);ctx.closePath();ctx.fill();
  }
  ctx.restore();
}

function banner(type,title,sub,color){
  return texture(1280,248,(ctx,w,h)=>{
    let bg=color,fg=readable(color);
    ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
    if(type==='finish'||type==='startfinish'){
      checker(ctx,0,0,w,h,32);
      ctx.fillStyle=CREAM;ctx.fillRect(155,12,w-310,h-24);fg=CHARCOAL;
    }else if(type==='top'){
      stripes(ctx,0,0,w,h);
      ctx.fillStyle=CREAM;ctx.fillRect(165,12,w-330,h-24);fg='#9e332d';
      // Eigen bergsilhouet, duidelijk andere vormtaal dan de klimboog.
      ctx.fillStyle=TOP;
      for(const s of [-1,1]){
        const x=w/2+s*385;
        ctx.beginPath();ctx.moveTo(x-35,45);ctx.lineTo(x,16);ctx.lineTo(x+35,45);ctx.closePath();ctx.fill();
      }
    }else{
      ctx.fillStyle=type==='klim'?fg:CREAM;
      ctx.fillRect(0,0,w,12);ctx.fillRect(0,h-12,w,12);
      ctx.globalAlpha=.16;
      for(const s of [-1,1])for(let i=0;i<3;i++){
        const x=s<0?30+i*33:w-30-i*33;
        ctx.beginPath();ctx.moveTo(x-20,40);ctx.lineTo(x+14,40);
        ctx.lineTo(x+42,216);ctx.lineTo(x+8,216);ctx.closePath();ctx.fill();
      }
      ctx.globalAlpha=1;
    }
    const maxW=(type==='finish'||type==='startfinish'||type==='top')?920:1080;
    const mainY=sub?87:125;
    fitText(ctx,title,w/2,mainY,maxW,sub?132:166,'850',fg);
    if(sub)fitText(ctx,sub,w/2,194,maxW,57,'650',fg);
  },.8); // 1024 × 198: voldoende schermdetail, kleine GPU-footprint
}
function textPlane(group,tex,w,h,y,z,facing){
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),
    new THREE.MeshBasicMaterial({map:tex,toneMapped:false}));
  m.position.set(0,y,z);if(facing<0)m.rotation.y=Math.PI;
  m.name='signalisatietekst';group.add(m);return m;
}

export function makeArch(type,{title,sub='',color}={}){
  if(!ARCH_TYPES.includes(type))throw new RangeError('Onbekend boogtype: '+type);
  const defaults={start:'START',finish:'FINISH',startfinish:'START · FINISH',klim:'BEKLIMMING',top:'TOP'};
  const c=type==='top'?TOP:validColor(color,type==='klim'?'#b87840':GREEN);
  const group=new THREE.Group();group.name='Velo World boog / '+type;
  const b=new Solid(),x=4.95,beamY=6.67,beamH=2.05,beamW=10.73;
  // Binnenrand van voet = 4,42 m (> 3,4 + 1); onderrand ligger = 5,645 m.
  for(const s of [-1,1]){
    b.box(s*x,.17,0,1.06,.34,1.24,CHARCOAL);
    b.box(s*x,3.03,0,.84,5.85,.76,c);
    b.box(s*x,4.9,0,.856,.20,.78,CREAM);
    b.box(s*x,.62,0,.856,.18,.78,CREAM);
    if(type==='top'){
      for(let i=0;i<3;i++)b.box(s*x,1.55+i*1.28,0,.86,.42,.78,CREAM);
    }
    if(type==='finish'||type==='startfinish'){
      for(let i=0;i<3;i++)b.box(s*x,1.5+i*1.3,0,.86,.55,.78,i%2?CHARCOAL:CREAM);
    }
  }
  b.box(0,beamY,0,beamW,beamH,.83,c);
  b.box(0,beamY-beamH/2+.055,0,beamW,.11,.865,CREAM);
  b.box(0,beamY+beamH/2-.055,0,beamW,.11,.865,CREAM);
  if(type==='top'){
    // Rood-witte uitgesproken bergkam boven de ligger; niets hangt in de rijzone.
    b.box(-.83,8.08,0,1.95,.40,.61,TOP,.45);
    b.box(.83,8.08,0,1.95,.40,.61,TOP,-.45);
    b.box(0,8.33,0,.47,.30,.60,CREAM);
  }
  if(type==='klim'){
    // Kleine contrasterende blokken vormen één eenvoudige sportieve band.
    for(const s of [-1,1])b.box(s*4.94,7.79,0,.6,.18,.67,CREAM);
  }
  group.add(b.mesh('portaalconstructie'));
  const tex=banner(type,title??defaults[type],sub,c);
  tex.name='Velo World boogtekst / '+type;
  // Dezelfde texture op twee normale faces, dus ook aan de achterkant leesbaar.
  textPlane(group,tex,9.55,1.85,beamY,-.426,-1);
  textPlane(group,tex,9.55,1.85,beamY,.426,1);
  return group;
}

function signFace(type,big,small,bg){
  return texture(512,512,(ctx,w,h)=>{
    const fg=readable(bg);
    ctx.fillStyle=CREAM;ctx.fillRect(0,0,w,h);
    ctx.fillStyle=bg;ctx.fillRect(14,14,w-28,h-28);
    if(type==='helling'){
      ctx.fillStyle=fg;ctx.globalAlpha=.15;
      ctx.beginPath();ctx.moveTo(38,438);ctx.lineTo(38,362);ctx.lineTo(474,118);
      ctx.lineTo(474,438);ctx.closePath();ctx.fill();ctx.globalAlpha=1;
    }
    if(type==='voorklim'){
      ctx.fillStyle=fg;ctx.beginPath();ctx.moveTo(256,35);ctx.lineTo(296,81);
      ctx.lineTo(216,81);ctx.closePath();ctx.fill();
    }
    const hasSmall=!!small;
    fitText(ctx,big,w/2,hasSmall?228:258,422,type==='km'?218:196,'850',fg);
    if(hasSmall)fitText(ctx,small,w/2,389,432,66,'700',fg);
  },.5); // 256 × 256, belangrijk bij km-borden op lange routes
}
export function makeSign(type,{big='',small='',color}={}){
  if(!SIGN_TYPES.includes(type))throw new RangeError('Onbekend bordtype: '+type);
  const bg=validColor(color,type==='km'?CREAM:GREEN);
  const group=new THREE.Group();group.name='Velo World bord / '+type;
  const b=new Solid();
  const width=type==='km'?1.12:1.76,height=type==='km'?1.12:1.76;
  const centerY=type==='km'?1.35:2.04,postH=centerY+height*.24;
  b.box(0,postH/2,0,.115,postH,.115,'#67716a');
  b.box(0,centerY,-.04,width,height,.09,'#c2c3b7');
  group.add(b.mesh('bordconstructie'));
  const tex=signFace(type,big,small,bg);tex.name='Velo World bordtekst / '+type;
  textPlane(group,tex,width-.02,height-.02,centerY,-.092,-1);
  return group;
}
