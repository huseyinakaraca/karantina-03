import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Materials } from '../assets/Materials';

// Cross sections from the wrist towards the elbow, in camera-local metres.
function sleeve() {
  const rings: T.Vector2[] = [];
  for (let i = 0; i <= 52; i++) {
    const t = i / 52;
    const fold = Math.sin(43*t + Math.sin(12*t)*1.5) * 0.002;
    rings.push(new T.Vector2(0.034 + 0.021*t + fold, t*0.31));
  }
  const geo = new T.LatheGeometry(rings, 28);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, pos.getY(i) + pos.getX(i)*0.17*Math.sin(pos.getY(i)*62));
  }
  geo.computeVertexNormals();
  return geo;
}

export function operatorHand(side: number, m: Materials) {
  const hand = new T.Group();
  const fabric = m.glove.clone();
  fabric.color.setHex(0x675941);
  const arm = new T.Mesh(sleeve(), m.sleeve);
  arm.position.set(0,-0.01,0.042);
  arm.rotation.set(1.74,0,-side*0.23);
  hand.add(arm);
  function pad(x:number,y:number,z:number,w:number,h:number,d:number,mat:T.Material) {
    const mesh = new T.Mesh(new RoundedBoxGeometry(w,h,d,3,Math.min(w,h,d)*0.4),mat);
    mesh.position.set(x,y,z);
    hand.add(mesh);
    return mesh;
  }
  pad(0,0,0,0.049,0.081,0.083,fabric);
  pad(side*0.021,0,0.005,0.015,0.064,0.056,m.rubber);
  pad(0,-0.008,0.048,0.067,0.077,0.032,m.glove);
  pad(side*0.029,-0.007,0.047,0.013,0.048,0.023,fabric);
  for(let i=0;i<4;i++){
    const y=0.025-i*0.018;
    const joint = new T.Group();
    joint.position.set(side*0.006,y,-0.028+i*0.002);
    hand.add(joint);
    const lengths=[0.036,0.039,0.035,0.029];
    const length=lengths[i];
    const base=new T.Mesh(new T.CapsuleGeometry(0.009,length-0.012,5,12),fabric);
    base.rotation.x=-Math.PI/2;
    base.position.z=-length/2;
    const tip=new T.Mesh(new T.CapsuleGeometry(0.0086,0.024,5,12),m.glove);
    tip.rotation.z=side*1.42;
    tip.position.set(-side*0.015,-0.002,-length);
    joint.add(base,tip);
    joint.rotation.y=side*0.22;
    pad(side*0.022,y,-0.018,0.014,0.015,0.023,m.glove);
  }
  pad(-side*0.015,0.027,0.009,0.029,0.027,0.065,fabric).rotation.y=side*0.39;
  pad(-side*0.029,0.03,-0.025,0.019,0.02,0.041,m.glove).rotation.y=side*0.19;
  return hand;
}

export function serviceSlide(m:Materials){
  const slide = new T.Group();
  // Chamfered shoulders with real cuts in the rear grip section.
  const outline = new T.Shape();
  const edge = [[0,-16],[13,-16],[16,-13],[16,9],[11,17],[0,17]];
  const points = edge.concat(edge.slice(1,-1).reverse().map(([x,y])=>[-x,y]));
  points.forEach(([x,y],i)=>i ? outline.lineTo(x/1000,y/1000) : outline.moveTo(x/1000,y/1000));
  outline.closePath();
  const shell = new T.ExtrudeGeometry(outline,{depth:0.205,bevelSegments:3,bevelSize:0.001,bevelThickness:0.001});
  shell.translate(0,0,-0.103);
  slide.add(new T.Mesh(shell,m.gunSteel));
  const plate=new T.Mesh(new RoundedBoxGeometry(0.023,0.024,0.004,3,0.002),m.gunBlack);
  plate.position.set(0,-0.001,0.103);
  slide.add(plate);
  for(let i=0;i<6;i++){
    const groove=new T.Mesh(new T.BoxGeometry(0.019,0.00065,0.001),m.gunAlloy);
    groove.position.set(0,-0.009+i*0.0025,0.105);
    slide.add(groove);
  }
  for(const sign of [-1,1]){
    const shoulder=new T.Mesh(new RoundedBoxGeometry(0.006,0.005,0.19,2,0.001),m.gunAlloy);
    shoulder.position.set(sign*0.009,0.017,0);
    slide.add(shoulder);
  }
  return slide;
}
