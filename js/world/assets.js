/* Local geometry assembly, instancing and textured estate architecture. */
import * as THREE from '../../lib/three/three.module.min.js';
import {random,rndRange} from './materials.js';
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const Q=new THREE.Quaternion(),UP=V(0,1,0),M=new THREE.Matrix4(),unit=V(1,1,1);
export class GeometryBatch{
 constructor(){this.p=[];this.n=[];this.uv=[];this.c=[];}
 add(g,matrix=new THREE.Matrix4(),color='#ffffff'){
  const p=g.attributes.position,n=g.attributes.normal,u=g.attributes.uv,k=g.index,gc=g.attributes.color,c=new THREE.Color(color);
  const nm=new THREE.Matrix3().getNormalMatrix(matrix),pv=V(),nv=V();
  for(let i=0;i<(k?k.count:p.count);i++){
   const j=k?k.getX(i):i;pv.fromBufferAttribute(p,j).applyMatrix4(matrix);nv.fromBufferAttribute(n,j).applyMatrix3(nm).normalize();
   this.p.push(pv.x,pv.y,pv.z);this.n.push(nv.x,nv.y,nv.z);this.uv.push(u?u.getX(j):0,u?u.getY(j):0);this.c.push(c.r*(gc?gc.getX(j):1),c.g*(gc?gc.getY(j):1),c.b*(gc?gc.getZ(j):1));
  }
 }
 finish(name='Velo batch'){
  const g=new THREE.BufferGeometry();g.name=name;g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(this.n,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));g.computeBoundingSphere();return g;
 }
}
const T=(x,y,z,sx=1,sy=1,sz=1,rx=0,ry=0,rz=0)=>new THREE.Matrix4().compose(V(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz)),V(sx,sy,sz));
function tube(a,b,r0,r1,n=7){const av=V(...a),bv=V(...b),d=bv.clone().sub(av),g=new THREE.CylinderGeometry(r1,r0,d.length(),n,1,false);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP,d.normalize()));g.translate((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);return g;}
function sphere(seed,far=false){const g=new THREE.SphereGeometry(1,far?5:7,far?3:5);const p=g.attributes.position;const f=seed*.83;for(let i=0;i<p.count;i++){
 const x=p.getX(i),y=p.getY(i),z=p.getZ(i);const k=1+.12*Math.sin(5*x+f)*Math.sin(4*z-f)*Math.cos(5*y+f);
 p.setXYZ(i,x*k,y*k,z*k);
 }g.computeVertexNormals();return g;
}
export function treePrototype(kind,seed=1,far=false){
 const r=random(seed),trunk=new GeometryBatch(),core=new GeometryBatch(),leaves=new GeometryBatch(),extra=new GeometryBatch();
 const pop=kind==='poplar',willow=kind==='willow',birch=kind==='birch',apple=kind==='apple',shrub=kind==='hedge';
 const height=shrub?1.65:pop?15.8:willow?7.2:birch?11.5:apple?5.4:10.6;
 const spread=shrub?1.05:pop?1.75:willow?3.6:birch?2.9:apple?2.5:4.1;
 const trunkH=height*(shrub?.32:pop?.78:willow?.38:apple?.46:.58),rad=shrub?.08:pop?.17:willow?.4:apple?.18:.28;
 const lean=rndRange(r,-.23,.23);
 trunk.add(tube([0,-.04,0],[lean*.5,trunkH*.52,.09],rad,rad*.69,8));
 trunk.add(tube([lean*.5,trunkH*.52,.09],[lean,trunkH,0],rad*.7,rad*.26,7));
 // Flared buttress roots and irregular branches, increasingly fine.
 if(!shrub&&!far)for(let j=0;j<4;j++){const a=j*Math.PI/2+r()*.5;trunk.add(tube([Math.cos(a)*rad*2,.04,Math.sin(a)*rad*2],[0,.55,0],rad*.25,rad*.37,5));}
 const clusters=[];
 if(pop){
  const n=far?3:17;
  for(let i=0;i<n;i++){
   const k=i/(n-1),y=height*(.27+.66*k),a=i*2.399;
   const radial=spread*(far?.06:.22+.18*Math.sin(k*Math.PI));
   const radius=spread*(far?.92:(.54+.10*Math.sin(k*Math.PI)))*(1-.32*k)*rndRange(r,.89,1.12);
   clusters.push([Math.cos(a)*radial,y,Math.sin(a)*radial,radius,radius*(far?3.4:2.05),radius*.91]);
  }
 }else{
  const count=far?(shrub?2:3):shrub?10:apple?17:23;
  for(let i=0;i<count;i++){
   const a=i*2.399+r()*.5,rr=spread*(i===0?0:.23+.60*Math.sqrt(r())),high=r(),y=height*(i===0?.73:.59+.26*high);
   const base=(far?.52:shrub?.39:.29),s=spread*(i===0?(far?.62:.49):base+.13*r())*(1-.18*high);
   clusters.push([Math.cos(a)*rr,y,Math.sin(a)*rr,s,s*(willow?1.40:birch?1.52:1.13),s*(.80+.38*r())]);
  }
 }
 clusters.forEach(([x,y,z,sx,sy,sz],i)=>{
  if(!far&&!shrub&&i>0&&i%3===0){
   const root=[lean*.5,Math.min(trunkH*.91,y*.68),0],mid=[x*.57,y*.82,z*.57],end=[x*.92,y,z*.92];
   trunk.add(tube(root,mid,rad*.34,rad*.19,6));trunk.add(tube(mid,end,rad*.19,rad*.048,5));
  }
  const shape=sphere(seed+i*3.11,far);
  const tint=['#edf0d6','#e8edd1','#f5f5df','#dee7cd','#ffffff'][Math.floor(r()*5)];
  core.add(shape,T(x,y,z,sx,sy,sz,r()*.26,r()*6.28,r()*.25),tint);shape.dispose();
  // Leaf sprays cross the silhouette radially; their AlphaTest map forms leaf-level edges.
  const n=far?0:shrub?7:pop?10:10;for(let j=0;j<n;j++){
   const a=r()*6.283,p=Math.acos(2*r()-1),ox=Math.sin(p)*Math.cos(a),oy=Math.cos(p),oz=Math.sin(p)*Math.sin(a);
   const point=V(x+ox*sx*.97,y+oy*sy*.96,z+oz*sz*.97);
   const q=new THREE.Quaternion().setFromUnitVectors(V(0,0,1),V(ox,oy,oz).normalize());
   q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0,0,1),r()*6.28));
   const sc=rndRange(r,.43,.94)*Math.max(sx,sz);const card=new THREE.PlaneGeometry(1,1);
   const mi=new THREE.Matrix4().compose(point,q,V(sc*2,sc*1.8,1));
   (j%4===0?extra:leaves).add(card,mi,['#f0f2df','#ffffff','#dde6cb'][j%3]);card.dispose();
  }
 });
 return {trunk:trunk.finish(kind+' branches'),core:core.finish(kind+' crown'),...(!far?{leaves:leaves.finish(kind+' leaf silhouettes'),extra:extra.finish(kind+' extra foliage')}: {})};
}

export class StaticWorld{
 constructor(scene,mats){this.scene=scene;this.mats=mats;this.batches=new Map();this.colors=new Map();this.instances=[];this.detail=[];this.noShadow=[];}
 mat(hex){if(!this.colors.has(hex))this.colors.set(hex,new THREE.MeshLambertMaterial({color:hex}));return this.colors.get(hex);}
 add(g,mat,transform,zone=0,cast=true,detail=false){const key=mat.uuid+'_'+Math.floor(zone/5)+'_'+cast+'_'+detail;if(!this.batches.has(key))this.batches.set(key,{b:new GeometryBatch(),mat,cast,detail});this.batches.get(key).b.add(g,transform);g.dispose();}
 flush(){for(const {b,mat,cast,detail} of this.batches.values()){const mesh=new THREE.Mesh(b.finish(),mat);mesh.castShadow=cast;mesh.receiveShadow=true;this.scene.add(mesh);if(detail)this.detail.push(mesh);}this.batches.clear();}
}
/* Box UV in physical meters. Bricks/tile scale stays stable between houses. */
function metricUV(g,tileX,tileY){
 const p=g.attributes.position,n=g.attributes.normal,u=g.attributes.uv;
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),nx=Math.abs(n.getX(i)),ny=Math.abs(n.getY(i));
  if(ny>.7)u.setXY(i,x/tileX,z/tileY);else if(nx>.7)u.setXY(i,z/tileX,y/tileY);else u.setXY(i,x/tileX,y/tileY);
 }return g;
}
function triangle(a,b,c,ta,tb,tc){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([...a,...b,...c],3));g.setAttribute('uv',new THREE.Float32BufferAttribute([...ta,...tb,...tc],2));g.computeVertexNormals();return g;}
export function addBuilding(world,{x,y,z,rotation=0,type='house',seed=1,scale=1}){
 const r=random(seed),zone=Math.floor(z/135),root=T(x,y,z,scale,scale,scale,0,rotation,0);
 const m=world.mats, C=h=>world.mat(h);const wall=type==='farm'||type==='chapel'?m.plaster:m.brick;
 const trim=C('#c3b7a0'),dark=C('#443e35'),glass=C('#3f565e'),frame=C('#ddd7c5'),wood=C('#645248'),iron=C('#777d78');
 const dims=type==='barn'?[12.5,8.3,4.15,3.1]:type==='chapel'?[3.9,5.2,3.55,2.1]:type==='farm'?[12.1,7.5,3.7,2.75]:[8.7+r()*1.1,7.5,5.65,2.7];
 const [w,d,h,rise]=dims;const roof=(seed%3===0||type==='chapel')?m.slate:m.roof;
 const add=(g,ma,local,cast=true,detail=false)=>world.add(g,ma,root.clone().multiply(local),zone,cast,detail);
 function box(X,Y,Z,W,H,D,ma,rx=0,ry=0,rz=0,detail=false,tile=[1.28,.768]){
  const g=metricUV(new THREE.BoxGeometry(W,H,D),...tile);add(g,ma,T(X,Y,Z,1,1,1,rx,ry,rz),true,detail);
 }
 // Solid plinth, masonry, gable ends and two roof slopes; positive Z is façade.
 box(0,h/2-.075,0,w,h+.15,d,wall);box(0,.12,0,w+.10,.28,d+.10,C('#827b68'));
 // roof ridge runs along X, eaves extend 0.25m.
 for(const s of [-1,1]){
  const xx=s*w/2, g=triangle([xx,h,-d/2],[xx,h,d/2],[xx,h+rise,0],[-d/2/1.28,0],[d/2/1.28,0],[0,rise/.768]);if(s>0){const p=g.attributes.position;const a=V().fromBufferAttribute(p,0),b=V().fromBufferAttribute(p,1);p.setXYZ(0,b.x,b.y,b.z);p.setXYZ(1,a.x,a.y,a.z);g.computeVertexNormals();}add(g,wall,new THREE.Matrix4());
  const run=d/2+.28,slope=Math.hypot(run,rise);const angle=s*Math.atan2(rise,run);
  box(0,h+rise*.5-.03,s*run*.5,w+.53,.15,slope+.13,roof,angle,0,0,false,[1.7,1.4]);
  box(0,h-.045,s*(d/2+.25),w+.55,.10,.10,iron);
 }
 box(0,h+rise+.03,0,w+.58,.18,.23,roof,0,0,0,false,[1.7,1.4]);
 // Roofline gutter/downspout, stone lintels, real deep frames and warm interior glass.
 function panel(X,Y,Z,W,H,side=1){
  const zz=Z+side*.027;box(X,Y,zz,W+.09,H+.11,.055,dark);
  box(X,Y,zz+side*.039,W,H,.045,glass);
  for(const dx of [-W/2,W/2])box(X+dx,Y,zz+side*.075,.058,H+.07,.055,frame);
  for(const dy of [-H/2,H/2])box(X,Y+dy,zz+side*.075,W+.06,.06,.055,frame);
  box(X,Y,zz+side*.08,.034,H,.04,frame);box(X,Y+.04,zz+side*.08,W,.032,.04,frame);
  box(X,Y-H/2-.075,zz+side*.09,W+.17,.09,.17,trim);
  box(X,Y+H/2+.075,zz+side*.034,W+.20,.13,.08,trim);
  box(X-W*.22,Y+H*.19,zz+side*.067,W*.36,.018,.025,C('#839699'),0,0,0,true);
 }
 const front=d/2;const rows=type==='house'?2:1;
 if(type==='barn'){
  box(0,1.7,front+.035,4.2,3.35,.08,wood);
  for(let i=-8;i<=8;i++)box(i*.24,1.7,front+.087,.025,3.34,.028,dark);box(0,1.25,front+.095,4.2,.09,.045,trim);
  panel(-4.15,2.70,front,1.1,.62);panel(4.15,2.7,front,1.1,.62);
 }else{
  box(0,1.04,front+.04,type==='chapel'?1.12:1.0,2.05,.10,wood);
  box(0,2.12,front+.035,1.23,.12,.15,trim);box(.33,1.04,front+.11,.055,.055,.055,C('#c5a975'));
  if(type!=='chapel'){
   for(const f of [-1,1]){
    panel(f*w*.30,1.92,front,1.22,1.45);
    if(type==='farm')for(const k of [-1,1])box(f*w*.3+k*.87,1.92,front+.065,.40,1.47,.055,C('#6c7964'));
   }
   if(rows===2)for(const f of [-.31,0,.31])panel(f*w,4.25,front,1.2,1.38);
  }else{panel(0,2.85,front,.68,.89);}
 }
 // Rear windows, side windows and window surrounds; readable from either direction.
 if(type!=='barn'&&type!=='chapel')for(const s of [-1,1])panel(s*w*.28,1.95,-d/2,1.2,1.32,-1);
 for(const s of [-1,1]){
  for(const zz of [-d*.24,d*.24]){
   const yy=type==='chapel'?2.1:1.86;
   box(s*(w/2+.034),yy,zz,.06,1.07,.86,dark);box(s*(w/2+.072),yy,zz,.05,.94,.73,glass);
   box(s*(w/2+.105),yy,zz,.04,.94,.053,frame);
   for(const dd of [-.4,.4])box(s*(w/2+.105),yy,zz+dd,.05,1.04,.055,trim);
   box(s*(w/2+.10),yy-.55,zz,.19,.10,1.02,trim);
  }
 }
 if(type!=='chapel'){
  box(w*.31,h+rise*.72+.55,-.35,.55,1.37,.65,m.brick);box(w*.31,h+rise*.72+1.23,-.35,.69,.12,.80,trim);
  for(const s of [-1,1]){box(w*.47,h*.47,s*(d/2+.29),.08,h-.20,.08,iron);box(w*.47,h-.05,s*(d/2+.33),.10,.15,.14,iron);}
 }else{
  box(0,h+rise+.45,-d*.25,.09,.89,.09,iron);box(0,h+rise+.60,-d*.25,.56,.09,.09,iron);
 }
 // Concrete step and foundation edge.
 box(0,.08,front+.24,type==='barn'?4.40:1.40,.16,.50,trim);
}
export function addFence(world,points,terrainY,style='wood'){
 const wood=world.mat('#8d8068'),rail=world.mat('#a99c80');
 for(let i=0;i<points.length;i++){
  const a=points[i],y=terrainY(a.x,a.z);
  world.add(new THREE.BoxGeometry(.12,1.04,.13),wood,T(a.x,y+.50,a.z),Math.floor(a.z/135),true);
  if(i<points.length-1){
   const b=points[i+1],y2=terrainY(b.x,b.z);
   for(const h of [.42,.8]){
    const p=V(a.x,y+h,a.z),q=V(b.x,y2+h,b.z),d=q.clone().sub(p),mid=p.clone().add(q).multiplyScalar(.5),mat=new THREE.Matrix4().compose(mid,new THREE.Quaternion().setFromUnitVectors(V(1,0,0),d.clone().normalize()),unit);
    world.add(new THREE.BoxGeometry(d.length(),.075,.07),rail,mat,Math.floor(a.z/135),true);
   }
  }
 }
}
