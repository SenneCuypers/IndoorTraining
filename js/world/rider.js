/* Velo World — racefiets + renner, lokaal +Z, Y omhoog.
 * De engine bestuurt yaw en tilt. Fiets/renner raken y=0, schaduw op y=.02.
 * Geen loaders, externe modellen, addons of globale animatiestatus. */
import * as THREE from '../../lib/three/three.module.min.js';

const WHEEL_RADIUS = .337;
const REAR_Z = -.53, FRONT_Z = .55;
const BB_Y = .335, BB_Z = -.015, CRANK_LENGTH = .169;
const BLACK='#202729', RUBBER='#252b2b', SILVER='#b7bdbb', RIM='#4a5253';
const FRAME='#2d625e', ACCENT='#cfb785', SKIN='#d9a47d', SHORTS='#26343c';
const WHITE='#eee8d9', DARK='#384342', SHOE='#e5e2d6';
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp01=n=>Math.min(1,Math.max(0,Number.isFinite(n)?n:0));

/* Kleine lokale merge-helper. Houdt statische onderdelen per rigid body samen;
   alle sRGB-kleuren worden via THREE.Color lineair opgeslagen. */
class Parts {
  constructor(){this.p=[];this.c=[];this.n=[];}
  add(geo,color){
    const p=geo.attributes.position, nrm=geo.attributes.normal, k=geo.index, c=new THREE.Color(color);
    for(let i=0,n=k?k.count:p.count;i<n;i++){
      const j=k?k.getX(i):i;
      this.p.push(p.getX(j),p.getY(j),p.getZ(j));this.c.push(c.r,c.g,c.b);this.n.push(nrm.getX(j),nrm.getY(j),nrm.getZ(j));
    }
    geo.dispose();
  }
  box(x,y,z,w,h,d,c){
    const g=new THREE.BoxGeometry(w,h,d);g.translate(x,y,z);this.add(g,c);
  }
  ellipse(x,y,z,rx,ry,rz,c,segments=16,rings=10){
    const g=new THREE.SphereGeometry(1,segments,rings);
    g.scale(rx,ry,rz);g.translate(x,y,z);this.add(g,c);
  }
  tube(a,b,r0,r1,c,n=10){
    const p=V(...a),q=V(...b),d=q.clone().sub(p);
    const g=new THREE.CylinderGeometry(r1,r0,d.length(),n,1,false);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,1,0),d.normalize()));
    const mid=p.add(q).multiplyScalar(.5);g.translate(mid.x,mid.y,mid.z);this.add(g,c);
  }
  ring(x,y,z,r,t,c,n=48,radial=8){
    const g=new THREE.TorusGeometry(r,t,radial,n);
    g.rotateY(Math.PI/2);g.translate(x,y,z);this.add(g,c);
  }
  // Zeer dunne zichtbare, dubbelzijdige spaak zonder cilinderoverhead.
  spoke(a,b,color){
    const c=new THREE.Color(color),off=.0027;
    const dy=b[1]-a[1],dz=b[2]-a[2],len=Math.hypot(dy,dz)||1;
    const oy=-dz*off/len,oz=dy*off/len;
    const p=[a[0],a[1]-oy,a[2]-oz],q=[a[0],a[1]+oy,a[2]+oz],
      r=[b[0],b[1]+oy,b[2]+oz],s=[b[0],b[1]-oy,b[2]-oz];
    for(const t of [p,q,r,p,r,s,r,q,p,s,r,p]){this.p.push(...t);this.c.push(c.r,c.g,c.b);this.n.push(1,0,0);}
  }
  mesh(mat,name){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.n,3));g.computeBoundingSphere();
    g.name='Velo World / '+name;
    const m=new THREE.Mesh(g,mat);m.name=name;return m;
  }
}

function makeFrame(mat){
  const p=new Parts();
  const bb=[0,BB_Y,BB_Z],seat=[0,.823,-.15],head=[0,.828,.367],lower=[0,.68,.403];
  const rear=[0,WHEEL_RADIUS,REAR_Z],front=[0,WHEEL_RADIUS,FRONT_Z];
  // Hoofddriehoek, achtervork en voorvork; volle racefietsverhoudingen.
  p.tube(bb,seat,.036,.030,FRAME,6);
  p.tube(seat,head,.032,.038,FRAME,6);
  p.tube(bb,lower,.043,.039,FRAME,6);
  p.tube(lower,head,.039,.041,FRAME,6);
  for(const s of [-1,1]){
    p.tube([s*.044,BB_Y,BB_Z],[s*.058,rear[1],rear[2]],.026,.017,FRAME);
    p.tube([s*.022,.81,-.15],[s*.058,rear[1],rear[2]],.018,.016,FRAME);
    p.tube([s*.028,.69,.403],[s*.051,front[1],front[2]],.023,.016,FRAME);
  }
  p.tube(seat,[0,.945,-.184],.025,.025,BLACK);
  p.ellipse(0,.953,-.185,.073,.023,.137,BLACK,16,8);
  p.tube(head,[0,.945,.477],.025,.021,BLACK);
  p.tube([-.19,.932,.534],[.19,.932,.534],.016,.016,BLACK);
  // Compacte beugelsturen, hoods en remgrepen. Handen bewegen tussen hoods en drops.
  for(const s of [-1,1]){
    const x=s*.19;
    const path=[[x,.932,.534],[x,.938,.615],[x,.901,.665],[x,.829,.641],[x,.806,.576],[x,.81,.525]];
    for(let i=0;i<path.length-1;i++)p.tube(path[i],path[i+1],.019,.019,BLACK,4);
    p.box(x,.949,.605,.047,.046,.094,DARK);
    p.tube([x,.935,.64],[x,.87,.665],.011,.008,SILVER,4);
  }
  // Bidon + dop, eenvoudige ketting en kettingblad.
  p.tube([0,.493,.09],[0,.685,.218],.035,.035,WHITE,10);
  p.tube([0,.685,.218],[0,.712,.236],.028,.028,ACCENT,6);
  p.tube([.089,BB_Y,BB_Z],[.111,BB_Y,BB_Z],.101,.101,SILVER,12);
  p.tube([.113,BB_Y+.082,BB_Z],[.06,WHEEL_RADIUS+.038,REAR_Z],.008,.008,BLACK,4);
  p.tube([.113,BB_Y-.082,BB_Z],[.06,WHEEL_RADIUS-.038,REAR_Z],.008,.008,BLACK,4);
  p.tube([0,BB_Y,-.015],[.105,BB_Y,-.015],.018,.018,DARK,6);
  p.tube([0,BB_Y,-.015],[-.105,BB_Y,-.015],.018,.018,DARK,6);
  return p.mesh(mat,'racefiets frame en cockpit');
}

function makeWheel(mat,name){
  const p=new Parts();
  p.ring(0,0,0,WHEEL_RADIUS-.017,.017,RUBBER,48,8);
  p.ring(0,0,0,.290,.014,RIM,48,6);
  // Wisselend links/rechts naaf; dunne spaken van beide kanten zichtbaar.
  for(let i=0;i<24;i++){
    const t=i*Math.PI/12,phase=t+(i%2?.13:-.13);
    p.spoke([i%2?.037:-.037,.025*Math.sin(phase),.025*Math.cos(phase)],
      [0,.286*Math.sin(t),.286*Math.cos(t)],SILVER);
  }
  p.tube([-.047,0,0],[.047,0,0],.024,.024,SILVER,6);
  // Eén markering op de velg: rotatie ook vanop lage resolutie zichtbaar.
  p.box(0,.291,0,.023,.013,.043,ACCENT);
  return p.mesh(mat,name);
}

function makeShadow(ghost){
  const cv=document.createElement('canvas');cv.width=128;cv.height=128;
  const c=cv.getContext('2d');
  if(!c)throw new Error('Canvas 2D voor rennerschaduw ontbreekt.');
  const grad=c.createRadialGradient(64,64,4,64,64,62);
  grad.addColorStop(0,'rgba(32,37,31,0.65)');
  grad.addColorStop(.5,'rgba(32,37,31,0.38)');
  grad.addColorStop(1,'rgba(32,37,31,0)');
  c.fillStyle=grad;c.fillRect(0,0,128,128);
  const tex=new THREE.CanvasTexture(cv);tex.colorSpace=THREE.SRGBColorSpace;
  const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:ghost?.18:.64,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    toneMapped:false});
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(.7,1.9),mat);
  shadow.rotation.x=-Math.PI/2;shadow.position.y=.02;shadow.name='contactschaduw';
  return shadow;
}

export function makeRider({ghost=false,jersey='#f08a3c'}={}){
  const yaw=new THREE.Group(),tilt=new THREE.Group();
  yaw.name=ghost?'Velo World ghost':'Velo World renner';tilt.name='helling';yaw.add(tilt);
  const mat=ghost
    ?new THREE.MeshBasicMaterial({color:'#a8d9f3',transparent:true,opacity:.35,depthWrite:false,toneMapped:false})
    :new THREE.MeshLambertMaterial({vertexColors:true,flatShading:false});
  const bike=makeFrame(mat);tilt.add(bike);
  const wheels=[makeWheel(mat,'achterwiel'),makeWheel(mat,'voorwiel')];
  wheels[0].position.set(0,WHEEL_RADIUS,REAR_Z);
  wheels[1].position.set(0,WHEEL_RADIUS,FRONT_Z);
  tilt.add(...wheels,makeShadow(ghost));

  function rigid(name,fn){
    const b=new Parts();fn(b);const m=b.mesh(mat,name);tilt.add(m);return m;
  }
  // Rigid body geometrie gebruikt y=0..1 voor geanimeerde botsegmenten.
  const pelvis=rigid('heupen',b=>b.ellipse(0,0,0,.144,.101,.122,SHORTS,16,10));
  const torso=rigid('wielertrui',b=>{
    // Langs de as van heup naar schouder; 1 eenheid wordt de actuele romplengte.
    const g=new THREE.CylinderGeometry(.176,.127,.85,16,1,false);
    g.scale(1,1,.67);g.translate(0,.48,0);b.add(g,jersey);
    const band=new THREE.CylinderGeometry(.151,.141,.115,16,1,false);
    band.scale(1,1,.69);band.translate(0,.13,0);b.add(band,'#e0c9a0');
    b.ellipse(0,.86,0,.174,.17,.115,jersey,16,8);
    // Subtle dark pocket seams at the rear.
    for(const x of [-.062,0,.062])b.box(x,.32,-.108,.052,.19,.011,'#be6e36');
  });
  const head=rigid('hoofd helm bril',b=>{
    b.ellipse(0,0,0,.091,.121,.102,SKIN,16,10);
    b.ellipse(0,.074,-.005,.112,.09,.145,WHITE,20,10);
    b.ellipse(0,.139,-.016,.013,.013,.077,FRAME,10,5);
    b.ellipse(-.047,.127,-.015,.011,.012,.08,DARK,10,5);
    b.ellipse(.047,.127,-.015,.011,.012,.08,DARK,10,5);
    b.box(0,.026,.095,.153,.047,.018,'#34484f');
    b.box(0,-.081,.026,.10,.058,.093,SKIN);
    b.tube([0,-.07,-.012],[0,-.182,-.079],.047,.051,SKIN,12); // nek sluit aan op schouders
  });
  const segments=[];
  for(const s of [-1,1]){
    const thigh=rigid('bovenbeen '+s,b=>{
      b.tube([0,0,0],[0,.89,0],.084,.059,SHORTS,12);
      b.tube([0,.88,0],[0,1,0],.059,.054,SKIN,12);
    });
    const shin=rigid('onderbeen '+s,b=>{
      b.tube([0,0,0],[0,.45,0],.052,.061,SKIN,12);
      b.tube([0,.45,0],[0,.77,0],.061,.041,SKIN,12);
      b.tube([0,.77,0],[0,1,0],.041,.037,WHITE,10);
    });
    const shoe=rigid('fietsschoen '+s,b=>{
      b.box(0,0,0,.106,.025,.09,BLACK); // pedaal, dezelfde transform als de schoen
      b.box(0,.026,.017,.081,.033,.192,DARK);
      b.ellipse(0,.065,.03,.047,.042,.105,SHOE,16,8);
      b.box(0,.086,.04,.074,.019,.036,DARK);
    });
    const crank=rigid('crank '+s,b=>{
      b.tube([0,0,0],[0,1,0],.017,.014,DARK,4);
    });
    const upper=rigid('bovenarm '+s,b=>{
      b.tube([0,0,0],[0,.47,0],.053,.047,jersey,12);
      b.tube([0,.47,0],[0,1,0],.047,.037,SKIN,12);
    });
    const lower=rigid('onderarm '+s,b=>{
      b.tube([0,0,0],[0,.78,0],.037,.031,SKIN,12);
      b.tube([0,.78,0],[0,1,0],.031,.033,DARK,6);
    });
    segments.push({s,thigh,shin,shoe,crank,upper,lower,
      hip:V(),knee:V(),ankle:V(),pedalPos:V(),axle:V(),shoulder:V(),elbow:V(),hand:V()});
  }
  const hip=V(),shoulder=V(),direction=V(),target=V(),pole=V(),along=V(),perp=V(),up=V(0,1,0);
  let stand=0,aero=0,speed=0,wheelAngle=0;

  function bone(mesh,a,b){
    direction.subVectors(b,a);const len=direction.length();
    mesh.position.copy(a);mesh.scale.y=Math.max(1e-5,len);
    if(len>1e-6)mesh.quaternion.setFromUnitVectors(up,direction.multiplyScalar(1/len));
  }
  // Analytische tweebots-IK, met een echte vaste eindpositie. Bij een endpoint
  // buiten bereik wordt een been heel licht gestrekt, nooit van het pedaal losgemaakt.
  function bend(out,start,end,l1,l2,preferred){
    along.subVectors(end,start);
    const distance=along.length();if(distance<1e-6){out.copy(start);return;}
    along.multiplyScalar(1/distance);
    perp.copy(preferred).addScaledVector(along,-preferred.dot(along));
    if(perp.lengthSq()<1e-8){perp.set(1,0,0).addScaledVector(along,-along.x);}
    perp.normalize();
    const d=Math.min(l1+l2-.0001,Math.max(Math.abs(l1-l2)+.0001,distance));
    const a=(l1*l1-l2*l2+d*d)/(2*d);
    const h=Math.sqrt(Math.max(0,l1*l1-a*a));
    out.copy(start).addScaledVector(along,a*distance/d).addScaledVector(perp,h);
  }
  function setSpeed(mps){speed=Number.isFinite(mps)?mps:0;}
  function pose(theta,wantStand=0,wantAero=0,dt=1/60){
    const step=Math.max(0,Math.min(.25,Number.isFinite(dt)?dt:0));
    const t=Number.isFinite(theta)?theta:0;
    const k=1-Math.exp(-step*5);
    const standTarget=clamp01(wantStand),aeroTarget=clamp01(wantAero)*(1-standTarget);
    stand+=(standTarget-stand)*k;aero+=(aeroTarget-aero)*k;
    wheelAngle=(wheelAngle+speed*step/WHEEL_RADIUS)%(Math.PI*2);
    for(const wheel of wheels)wheel.rotation.x=wheelAngle;

    const sway=.025*stand*Math.sin(t);
    hip.set(sway,1.035+.104*stand-.013*aero,-.178+.17*stand+.02*aero);
    shoulder.set(-sway*.5,1.407+.035*stand-.185*aero,.235+.09*stand+.18*aero);
    pelvis.position.copy(hip);pelvis.rotation.z=-sway*1.8;
    bone(torso,hip,shoulder);
    head.position.copy(shoulder).add(target.set(0,.145-.025*aero,.087+.025*aero));
    head.rotation.x=.14*aero-.05*stand;

    for(const leg of segments){
      // Positieve cadans: de bovenste pedaal beweegt naar +Z (vooruit), net als de wielen.
      const s=leg.s,thetaS=-t+(s>0?Math.PI:0),x=s*.128;
      leg.pedalPos.set(x,BB_Y+CRANK_LENGTH*Math.sin(thetaS),BB_Z+CRANK_LENGTH*Math.cos(thetaS));
      leg.axle.set(x,BB_Y,BB_Z);
      bone(leg.crank,leg.axle,leg.pedalPos);
      // De schoenzool blijft boven de pedaalplaat, de enkel net achter de pedaalas.
      leg.shoe.position.copy(leg.pedalPos);
      leg.ankle.copy(leg.pedalPos).add(target.set(0,.083,-.055));
      leg.hip.copy(hip).add(target.set(s*.078,-.05,0));
      pole.set(s*.10,0,1);
      bend(leg.knee,leg.hip,leg.ankle,.455,.443,pole);
      bone(leg.thigh,leg.hip,leg.knee);bone(leg.shin,leg.knee,leg.ankle);

      leg.shoulder.copy(shoulder).add(target.set(s*.156,-.023,0));
      leg.hand.set(s*.19,.949-.134*aero,.605-.029*aero);
      pole.set(s*.40,-1,-.40);
      bend(leg.elbow,leg.shoulder,leg.hand,.292,.273,pole);
      bone(leg.upper,leg.shoulder,leg.elbow);bone(leg.lower,leg.elbow,leg.hand);
    }
  }
  pose(0,0,0,0);

  return {yaw,tilt,pose,setSpeed};
}
