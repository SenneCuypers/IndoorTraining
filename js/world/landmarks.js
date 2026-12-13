/* Velo World — procedurele Vlaamse objecten, Three.js r171.
 * Per variant één niet-geïndexeerde BufferGeometry met lineaire vertex colors.
 * Alle maten zijn in meters. Y omhoog, voet op y=0, gevel naar +Z.
 * Geen materialen of texturen: de engine kan elke variant instancen.
 */
import * as THREE from '../../lib/three/three.module.min.js';

export const TREE_KINDS = Object.freeze(['eik','beuk','populier','knotwilg','berk','fruitboom','den','struik']);
export const BUILDING_KINDS = Object.freeze(['rijwoning','villa','fermette','schuur','kerk','windmolen','silo','kapel']);

const V = (x,y,z) => new THREE.Vector3(x,y,z);
const range = (rnd,a,b) => a + (b-a)*rnd();
const pick = (rnd,items) => items[Math.floor(rnd()*items.length)];
const UP = Object.freeze([0,1,0]);
const TREE_BUDGET = Object.freeze({eik:250,beuk:250,populier:250,knotwilg:250,berk:250,fruitboom:250,den:250,struik:120});
const BUILDING_BUDGET = Object.freeze({rijwoning:500,villa:500,fermette:500,schuur:300,kerk:1500,windmolen:1200,silo:300,kapel:400});

class Builder {
  constructor() { this.pos=[]; this.col=[]; }
  add(g,color) {
    const p=g.attributes.position, index=g.index;
    const c=new THREE.Color(color);
    const n=index ? index.count : p.count;
    for(let i=0;i<n;i++){
      const k=index?index.getX(i):i;
      this.pos.push(p.getX(k),p.getY(k),p.getZ(k));
      this.col.push(c.r,c.g,c.b);
    }
    g.dispose();
  }
  tri(a,b,c,color) {
    const C=new THREE.Color(color);
    for(const p of [a,b,c]) { this.pos.push(...p); this.col.push(C.r,C.g,C.b); }
  }
  quad(a,b,c,d,color) { this.tri(a,b,c,color); this.tri(a,c,d,color); }
  box(x,y,z,w,h,d,color,rx=0,ry=0,rz=0) {
    const g=new THREE.BoxGeometry(w,h,d);
    if(rx)g.rotateX(rx); if(ry)g.rotateY(ry); if(rz)g.rotateZ(rz);
    g.translate(x,y,z); this.add(g,color);
  }
  cyl(x,y,z,rt,rb,h,sides,color,rot=0) {
    const g=new THREE.CylinderGeometry(rt,rb,h,sides,1,false);
    if(rot)g.rotateY(rot); g.translate(x,y,z); this.add(g,color);
  }
  beam(a,b,rt,rb,sides,color) {
    const p=V(...a),q=V(...b),dir=q.clone().sub(p);
    const g=new THREE.CylinderGeometry(rt,rb,dir.length(),sides,1,false);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(...UP),dir.normalize()));
    const m=p.add(q).multiplyScalar(.5); g.translate(m.x,m.y,m.z); this.add(g,color);
  }
  lobe(x,y,z,rx,ry,rz,color,spin=0) {
    const g=new THREE.IcosahedronGeometry(1,0);
    g.scale(rx,ry,rz); g.rotateY(spin); g.translate(x,y,z); this.add(g,color);
  }
  // Rechthoekig zadeldak, nok in lokale X-richting. Zijvlakken naar buiten gericht.
  roof(x,y,z,w,d,rise,color,rot=0,gable=color) {
    const T=p=>[x+p[0]*Math.cos(rot)+p[2]*Math.sin(rot), y+p[1], z-p[0]*Math.sin(rot)+p[2]*Math.cos(rot)];
    const a=T([-w/2,0,d/2]), b=T([w/2,0,d/2]), c=T([w/2,0,-d/2]), e=T([-w/2,0,-d/2]);
    const l=T([-w/2,rise,0]), r=T([w/2,rise,0]);
    this.quad(a,b,r,l,color); this.quad(c,e,l,r,color);
    this.tri(b,c,r,gable); this.tri(e,a,l,gable);
    this.quad(e,c,b,a,color);
  }
  // Gevelvlak (voor +Z). Roteer zijde in stappen van π/2.
  panel(cx,y,cz,w,h,color,rot=0) {
    const T=(x,Y)=>[cx+x*Math.cos(rot),Y,cz-x*Math.sin(rot)];
    this.quad(T(-w/2,y-h/2),T(w/2,y-h/2),T(w/2,y+h/2),T(-w/2,y+h/2),color);
  }
  finish(budget,label) {
    const count=this.pos.length/9;
    if(count>budget)throw new Error(label+': '+count+' driehoeken overschrijdt '+budget);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.col,3));
    g.computeBoundingBox();
    // Enkel verticale correctie: behoud het ontwerpmiddelpunt X/Z van de voet.
    const minY=g.boundingBox.min.y;
    if(Math.abs(minY)>1e-7)g.translate(0,-minY,0);
    g.computeVertexNormals();
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.name='Velo World / '+label;
    return g;
  }
}

export function makeTree(kind,rnd) {
  if(!TREE_KINDS.includes(kind))throw new RangeError('Onbekend boomtype: '+kind);
  if(typeof rnd!=='function')throw new TypeError('makeTree vereist rnd()');
  const b=new Builder(); const variant=range(rnd,.88,1.13);
  const bark='#77654f', twig='#8a755d', pale='#d4cfc1';
  const turn=rnd()*Math.PI*2;
  const crown=(x,y,z,rx,ry,rz,palette)=>b.lobe(x*variant,y*variant,z*variant,rx*variant,ry*variant,rz*variant,pick(rnd,palette),rnd()*Math.PI*2);
  const trunk=(h,r,top=r*.66,color=bark)=>b.cyl(0,h*variant/2,0,top*variant,r*variant,h*variant,6,color,turn);
  const branch=(a,q,rad,color=twig)=>b.beam(a.map(v=>v*variant),q.map(v=>v*variant),rad*.55*variant,rad*variant,4,color);
  function ring(n,y,rad,rx,ry,rz,colors) {
    for(let i=0;i<n;i++){
      const t=turn+i*2*Math.PI/n;
      crown(Math.cos(t)*rad*range(rnd,.85,1.15),y+range(rnd,-.42,.42),Math.sin(t)*rad,rx*range(rnd,.87,1.16),ry*range(rnd,.85,1.1),rz,colors);
    }
  }
  switch(kind){
    case 'eik': {
      const colors=['#4f7843','#65874b','#769553','#5e8347'];
      trunk(5.1,.39,.24);
      for(let i=0;i<3;i++){const t=turn+i*2.094;branch([0,3.2,0],[Math.cos(t)*2.5,6.5,Math.sin(t)*2.5],.19,bark);}
      ring(5,7.4,2.45,2.85,2.65,2.65,colors);
      crown(0,9.3,0,3.2,2.9,2.8,colors); crown(.9,7.1,-.4,2.7,2.4,2.6,colors);
      break;
    }
    case 'beuk': {
      const colors=['#5e8248','#76974f','#698a48','#819c57'];
      trunk(7,.35,.19);
      branch([0,4.7,0],[1.6,8.6,.5],.18);
      branch([0,5.2,0],[-1.4,9.1,-.6],.18);
      ring(5,9.1,1.7,2.5,3.4,2.4,colors);
      crown(0,12.2,0,2.8,3.6,2.7,colors); crown(0,8.2,0,2.3,2.4,2.4,colors);
      break;
    }
    case 'populier': {
      const colors=['#6f9259','#829e60','#5c8750','#8aa86b'];
      trunk(12.3,.24,.08);
      for(let i=0;i<7;i++){
        const t=turn+i*2.4, y=5.7+i*1.49, r=1.65-i*.15;
        crown(Math.cos(t)*.45,y,Math.sin(t)*.45,r,2.45,r*.82,colors);
      }
      crown(0,15.8,0,.75,2.4,.7,colors); break;
    }
    case 'knotwilg': {
      const colors=['#78996c','#8aa376','#668b64','#91ac76'];
      trunk(2.9,.36,.42);
      crown(0,2.78,0,.63,.48,.58,[bark,twig]);
      for(let i=0;i<4;i++){
        const t=turn+i*Math.PI/2, x=Math.cos(t), z=Math.sin(t);
        branch([x*.17,2.85,z*.17],[x*1.1,5.1,z*1.1],.105,bark);
        crown(x*1.16,4.9,z*1.16,1.35,1.85,1.4,colors);
      }
      crown(0,5.45,0,1.55,1.85,1.5,colors);break;
    }
    case 'berk': {
      const colors=['#91ab68','#a0b775','#7e9c5b','#88a66b'];
      trunk(6.8,.19,.09,pale);
      branch([0,1.5,0],[1.3,7.8,.15],.13,pale);
      branch([0,2,-.06],[-1.1,7,-.55],.11,pale);
      ring(5,8,1.4,1.73,2.6,1.55,colors);
      crown(.15,10.3,0,1.55,2.45,1.35,colors);
      // Donkere karakteristieke schorsbanden; kleine gesloten ringen.
      b.cyl(0,1.05*variant,0,.195*variant,.195*variant,.105*variant,4,'#605d55',turn);
      b.cyl(0,2.45*variant,0,.170*variant,.170*variant,.085*variant,4,'#71695f',turn);
      break;
    }
    case 'fruitboom': {
      const colors=['#6b8e51','#80a258','#8fac60','#5c8149'];
      trunk(2.4,.24,.13);
      for(let i=0;i<3;i++){const t=turn+i*2.094;branch([0,1.5,0],[Math.cos(t)*1.22,3.3,Math.sin(t)*1.22],.095);}
      ring(5,3.65,1.1,1.38,1.2,1.35,colors);
      crown(0,4.48,0,1.63,1.25,1.58,colors);break;
    }
    case 'den': {
      trunk(9.5,.25,.09,'#705b44');
      const p=['#3e6a51','#4d7856','#567f57','#416e56'];
      for(let i=0;i<6;i++){
        const r=2.75-i*.37,h=3.5-i*.2,y=3.9+i*1.42;
        const g=new THREE.ConeGeometry(r*variant,h*variant,7,1,false);
        g.rotateY(turn+i*.31);g.translate(0,y*variant,0);
        b.add(g,pick(rnd,p));
      } break;
    }
    case 'struik': {
      const p=['#6b8b4e','#789754','#5b824a','#8fa35b'];
      for(let i=0;i<4;i++){
        const t=turn+i*Math.PI/2;
        crown(Math.cos(t)*.55,.62,Math.sin(t)*.55,.84,.78,.77,p);
      }
      crown(0,.91,0,.83,.83,.77,p); break;
    }
  }
  const geometry=b.finish(TREE_BUDGET[kind],kind);
  const bb=geometry.boundingBox;
  const radius=Math.hypot(Math.max(Math.abs(bb.min.x),Math.abs(bb.max.x)),Math.max(Math.abs(bb.min.z),Math.abs(bb.max.z)));
  return {geometry,height:bb.max.y,radius};
}

// Ramen en deuren bestaan uit echte vlakjes (geen textuur, geen extra draw call).
const WINDOW='#40565b', GLASS='#6f929e', TRIM='#d4cbb4', DARK='#4b4c47';
function windowAt(b,x,y,z,w,h,rot=0,trim=TRIM,arch=false){
  const off=(d)=>[x+Math.sin(rot)*d,z+Math.cos(rot)*d];
  const p=(Y,W,H,c,delta)=>{const [X,Z]=off(delta);b.panel(X,Y,Z,W,H,c,rot);};
  p(y,w+.15,h+.14,trim,0);
  p(y,w,h,WINDOW,.009);
  p(y+h*.20,w*.78,h*.37,GLASS,.018);
  p(y,w,.052,trim,.027); p(y,.052,h,trim,.027);
  p(y-h/2-.065,w+.24,.09,'#b7b1a2',.018);
  if(arch){
    const T=(u,v)=>[x+u*Math.cos(rot)+Math.sin(rot)*.019,v,z-u*Math.sin(rot)+Math.cos(rot)*.019];
    b.tri(T(-w/2,y+h/2),T(w/2,y+h/2),T(0,y+h/2+w*.48),WINDOW);
  }
}
function door(b,x,z,w,h,rot=0,color='#536454'){
  b.panel(x,h/2+.035,z,w+.16,h+.07,'#c9b7a0',rot);
  const dx=Math.sin(rot)*.012,dz=Math.cos(rot)*.012;
  b.panel(x+dx,h/2+.035,z+dz,w,h,color,rot);
  b.panel(x+dx*2,h*.71,z+dz*2,w*.64,h*.28,'#78949a',rot);
  b.panel(x+w*.34*Math.cos(rot)+dx*2,h*.48,z-w*.34*Math.sin(rot)+dz*2,.048,.11,'#c1ae86',rot);
}
function houseBody(b,x,z,w,d,h,wall,roof,rise){
  b.box(x,h/2,z,w,h,d,wall);
  b.box(x,.14,z,w+.028,.28,d+.028,'#9e9281');
  b.roof(x,h,z,w+.48,d+.56,rise,roof,0,wall);
  b.box(x,h+rise-.015,z,w+.50,.13,.19,roof); // nokvorst
  // Dunne gootrand onder de voor- en achterzijde.
  for(const s of [-1,1])b.box(x,h-.035,z+s*(d/2+.24),w+.48,.095,.09,DARK);
}
function chimney(b,x,y,z,color){b.box(x,y+.45,z,.5,.9,.53,color);b.box(x,y+.91,z,.64,.12,.67,'#6c6256');}
function frontWindows(b,w,z,y,n,ww,wh,shift=0){
  for(let i=0;i<n;i++)windowAt(b,shift-w/2+w*(i+.5)/n,y,z,ww,wh);
}
function shutters(b,x,y,z,w,h,color){
  for(const s of [-1,1])b.panel(x+s*(w/2+.21),y,z,w*.32,h+.02,color);
}

export function makeBuilding(kind,rnd){
  if(!BUILDING_KINDS.includes(kind))throw new RangeError('Onbekend gebouwtype: '+kind);
  if(typeof rnd!=='function')throw new TypeError('makeBuilding vereist rnd()');
  const b=new Builder();
  const brick=pick(rnd,['#aa6a53','#9e5c47','#ad7258','#8f5545']);
  const pale=pick(rnd,['#e6dcc9','#ded3bb','#ede5d2']);
  const roof=pick(rnd,['#8d5645','#985f49','#59585a','#4d5356']);
  const stone='#b6aa97';
  switch(kind){
    case 'rijwoning':{
      const w=range(rnd,5.1,6.6),d=range(rnd,7.2,9.1),h=range(rnd,5.5,6.2),r=range(rnd,1.7,2.3);
      houseBody(b,0,0,w,d,h,brick,roof,r);
      const z=d/2+.018;
      door(b,-w*.29,z,.93,2.12,0,'#49575a');
      windowAt(b,w*.18,1.65,z,1.72,1.38);
      frontWindows(b,w,z,4.05,2,1.25,1.42);
      windowAt(b,w/2+.014,3.7,-d*.12,1.08,1.24,Math.PI/2);
      windowAt(b,0,3.7,-d/2-.018,1.24,1.3,Math.PI);
      windowAt(b,0,1.55,-d/2-.018,1.75,1.25,Math.PI);
      windowAt(b,-w/2-.018,3.7,d*.12,1.05,1.2,-Math.PI/2);
      b.box(w/2-.09,h/2,z+.04,.075,h,.075,'#635e55'); // regenpijp
      b.panel(0,2.92,z,w,.14,'#cfb5a0');
      chimney(b,w*.32,h+r*.55,-d*.18,brick);
      break;
    }
    case 'villa':{
      const w=range(rnd,9,11),d=range(rnd,7.6,9),h=range(rnd,4.4,5.2),r=1.7;
      houseBody(b,-1.75,0,w-3.5,d,h,pale,'#53585a',r);
      const z=d/2+.02;
      windowAt(b,-w*.31,1.5,z,2.08,1.6);
      windowAt(b,-w*.31,3.6,z,1.65,1.18);
      door(b,-.65,z,1.08,2.23,0,'#5c625d');
      windowAt(b,w*.5-4.5,3.6,z,1.55,1.16);
      const aw=3.5,ad=5.2,ax=w*.5-aw/2,az=d*.16;
      houseBody(b,ax,az,aw,ad,2.85,brick,'#55595c',.88);
      b.panel(ax,1.05,az+ad/2+.018,2.7,2.08,'#6d7270');
      for(let i=0;i<3;i++)b.panel(ax, .50+i*.51,az+ad/2+.026,2.71,.035,'#8b8e89');
      windowAt(b,-w/2-.018,1.80,0,1.2,1.4,-Math.PI/2);
      windowAt(b,-w/2-.018,3.60,0,1.1,1.16,-Math.PI/2);
      windowAt(b,-w*.24,3.6,-d/2-.018,1.5,1.14,Math.PI);
      chimney(b,-w*.29,h+r*.66,-.6,brick);
      break;
    }
    case 'fermette':{
      const w=range(rnd,10,13),d=range(rnd,6.8,8.4),h=range(rnd,3.1,3.65),z=d/2+.02;
      houseBody(b,0,0,w,d,h,pale,'#9e5c45',2.1);
      door(b,0,z,1.02,2.15,0,'#536c55');
      for(const s of [-1,1]){
        const x=s*w*.29;
        windowAt(b,x,1.66,z,1.45,1.2,0,'#bba98b');
        shutters(b,x,1.66,z,1.45,1.2,'#67765b');
      }
      windowAt(b,-w/2-.02,1.6,0,1.12,1.1,-Math.PI/2);
      windowAt(b,w/2+.02,1.6,0,1.12,1.1,Math.PI/2);
      windowAt(b,-w*.24,1.55,-d/2-.018,1.4,1.2,Math.PI);
      windowAt(b,w*.24,1.55,-d/2-.018,1.4,1.2,Math.PI);
      chimney(b,-w*.35,h+1.25,-.4,brick);
      break;
    }
    case 'schuur':{
      const w=range(rnd,9,13),d=range(rnd,9,15),h=range(rnd,3.9,5);
      houseBody(b,0,0,w,d,h,brick,'#615e58',range(rnd,1.4,2.1));
      const z=d/2+.02;
      b.panel(0,1.7,z,w*.42,3.35,'#71624e');
      b.panel(0,1.7,z+.012,.085,3.35,'#3e4038');
      for(let i=1;i<5;i++)b.panel((i-2.5)*w*.075,1.7,z+.012,.04,3.35,'#927c61');
      for(const s of [-1,1]){
        windowAt(b,s*w*.36,h*.70,z,.93,.7);b.panel(s*w*.40,.9,z,.15,1.55,stone);
        for(let i=0;i<2;i++)windowAt(b,s*(w/2+.018),h*.76,(i-.5)*d*.52,1.3,.77,s*Math.PI/2);
      }
      break;
    }
    case 'kerk':{
      const w=range(rnd,9.5,11.8),d=range(rnd,20,25),h=range(rnd,8.8,10.2);
      b.box(0,h/2,0,w,h,d,stone);
      b.roof(0,h,0,d+.5,w+.65,3.5,'#53565b',Math.PI/2,stone);
      const tz=d/2-2.5,tw=5.7,th=range(rnd,16,19);
      b.box(0,th/2,tz,tw,th,5.5,brick);
      b.box(0,10.0,tz,tw+.45,.38,5.85,stone);
      b.box(0,th-.32,tz,tw+.65,.6,6.05,stone);
      b.cyl(0,th+4.35,tz,.13,4.4,8.7,4,'#555b5f',Math.PI/4);
      b.box(0,th+9.1,tz,.16,1.25,.16,'#5d5c51');
      b.box(0,th+9.28,tz,.82,.12,.16,'#5d5c51');
      const z=tz+2.77;
      door(b,0,z,1.8,3.2,0,'#625948');
      windowAt(b,0,6.5,z,1.65,2.7,0,'#bdb39d',true);
      windowAt(b,0,th-2.45,z,1.5,2.0,0,'#c1b8a3',true);
      const dial=new THREE.CircleGeometry(.77,12);
      dial.translate(0,13.1,z+.023);b.add(dial,'#ebe1c6');
      b.panel(0,13.24,z+.032,.10,.50,'#3c4343');
      b.panel(.16,13.1,z+.035,.42,.09,'#3c4343');
      for(const s of [-1,1]){
        const r=s*Math.PI/2;
        for(let i=0;i<4;i++)windowAt(b,s*(w/2+.025),5.35,-d*.36+i*d*.21,1.43,2.8,r,'#9e9585',true);
        windowAt(b,s*(tw/2+.025),th-2.4,tz,1.4,2,r,'#c1b8a3',true);
        for(let i=0;i<3;i++)b.box(s*(w/2+.22),2.1,-d*.37+i*d*.29,.58,4.2,.68,'#a29786');
      }
      break;
    }
    case 'windmolen':{
      const h=range(rnd,10.8,12.3),r=range(rnd,3.1,3.6),ry=h+.15;
      b.cyl(0,h/2,0,r*.66,r,h,12,brick);
      b.cyl(0,h+1.35,0,.12,r*.76,2.7,12,'#555a5d');
      b.cyl(0,.16,0,r+.12,r+.12,.32,12,'#a39b89');
      b.box(0,1.17,r-.11,1.5,2.34,.29,brick); // gemetselde ingang tegen de taps toelopende romp
      door(b,0,r+.048,1.16,2.30,0,'#5c624d');
      windowAt(b,0,4.8,r*.86+.05,1.02,1.35);
      const z=r*.75+.33;
      b.beam([0,ry,z-.7],[0,ry,z+.36],.27,.36,8,'#6b5944');
      const angle=range(rnd,.35,.92),span=range(rnd,7.5,8.5);
      for(let i=0;i<4;i++){
        const a=angle+i*Math.PI/2, ux=Math.sin(a),uy=Math.cos(a),vx=Math.cos(a),vy=-Math.sin(a);
        const P=(t,v)=>[ux*t+vx*v,ry+uy*t+vy*v,z+.2];
        // Lange as met afslankende houten roede; eenvoudige vakwerkzeilen.
        b.beam(P(.18,0),P(span,0),.11,.18,4,'#6e5b45');
        b.beam(P(2.0,.88),P(span,.88),.065,.095,4,'#b7a68a');
        for(let j=0;j<6;j++){
          const t=2+(span-2)*j/5;
          b.beam(P(t,0),P(t,.88),.045,.055,4,'#c5b79a');
        }
        const p0=P(2,.07),p1=P(span,.07),p2=P(span,.79),p3=P(2,.79);
        // Beide zijden: zeildoek kan van de achterzijde worden gezien.
        b.quad(p0,p1,p2,p3,'#d0c7af');b.quad(p3,p2,p1,p0,'#bcb29c');
      }
      break;
    }
    case 'silo':{
      const r=range(rnd,1.8,2.25),h=range(rnd,6.5,8.8),sides=12;
      b.cyl(0,h/2+.35,0,r,r,h,sides,'#aeb6b4');
      b.cyl(0,h+1.05,0,.15,r+.08,1.45,sides,'#8c9999');
      b.cyl(0,.18,0,r+.18,r+.18,.36,sides,'#989a8e');
      // Twee donkere banden, ladder met twee stijlen en platte sporten.
      for(const s of [.22,.76])b.cyl(0,h*s+.35,0,r+.025,r+.025,.075,sides,'#879292');
      for(const s of [-1,1])b.box(s*.29,h/2+.35,r+.08,.06,h,.075,'#6e7776');
      for(let i=0;i<8;i++)b.panel(0,.7+i*(h-.8)/8,r+.13,.58,.075,'#687473');
      break;
    }
    case 'kapel':{
      const w=range(rnd,3.6,4.5),d=range(rnd,4.7,6),h=range(rnd,3.7,4.5);
      b.box(0,h/2,0,w,h,d,pale);
      b.roof(0,h,0,d+.38,w+.42,1.9,'#634f47',Math.PI/2,pale);
      const z=d/2+.018;
      door(b,0,z,1,2.17,0,'#5b564a');
      windowAt(b,0,2.95,z,.72,.7,0,'#ae9f8b',true);
      for(const s of [-1,1])windowAt(b,s*(w/2+.02),2.32,0,.72,1.5,s*Math.PI/2,'#b9ab95',true);
      b.box(0,h+2.05,.85,.10,.8,.10,'#59574f');
      b.box(0,h+2.18,.85,.47,.1,.1,'#59574f');
      b.box(0,.11,d/2+.3,w*.56,.22,.6,'#a79d8c');
      break;
    }
  }
  const geometry=b.finish(BUILDING_BUDGET[kind],kind),bb=geometry.boundingBox;
  return {geometry,width:bb.max.x-bb.min.x,depth:bb.max.z-bb.min.z,height:bb.max.y};
}

export function makeFence(length,rnd){
  if(!Number.isFinite(length)||length<=0||length>1000)throw new RangeError('Heklengte moet >0 en ≤1000 m zijn.');
  if(typeof rnd!=='function')throw new TypeError('makeFence vereist rnd()');
  const b=new Builder(),n=Math.ceil(length/3.34)+1,half=length/2;
  const wood=['#947c5f','#a08b6d','#806e53','#aa987a'];
  const p=(x,y,z)=>[x,y,z];
  for(let i=0;i<n;i++){
    // Post zonder onzichtbaar ondervlak: 10 driehoeken.
    const x=-half+i*length/(n-1),w=.13,h=range(rnd,.99,1.12),a=x-w/2,c=x+w/2,z=w/2,C=pick(rnd,wood);
    b.quad(p(a,0,z),p(c,0,z),p(c,h,z),p(a,h,z),C);
    b.quad(p(c,0,-z),p(a,0,-z),p(a,h,-z),p(c,h,-z),C);
    b.quad(p(c,0,z),p(c,0,-z),p(c,h,-z),p(c,h,z),C);
    b.quad(p(a,0,-z),p(a,0,z),p(a,h,z),p(a,h,-z),C);
    b.quad(p(a,h,z),p(c,h,z),p(c,h,-z),p(a,h,-z),'#b09c7c');
  }
  // Twee slanke planken: 8 tris per rail, eindkanten zitten in de eindpalen.
  for(const y of [.39,.78]){
    const z=.055,d=.043,h=.075,a=-half,c=half,C=pick(rnd,wood);
    b.quad(p(a,y-h/2,z+d),p(c,y-h/2,z+d),p(c,y+h/2,z+d),p(a,y+h/2,z+d),C);
    b.quad(p(c,y-h/2,z-d),p(a,y-h/2,z-d),p(a,y+h/2,z-d),p(c,y+h/2,z-d),C);
    b.quad(p(a,y+h/2,z+d),p(c,y+h/2,z+d),p(c,y+h/2,z-d),p(a,y+h/2,z-d),C);
    b.quad(p(c,y-h/2,z+d),p(a,y-h/2,z+d),p(a,y-h/2,z-d),p(c,y-h/2,z-d),C);
  }
  const geometry=b.finish(10*n+16,'hek');
  return {geometry};
}
