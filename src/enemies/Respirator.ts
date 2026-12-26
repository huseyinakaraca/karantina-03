import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Head-space half mask. Batch the two filter assemblies by surface finish.
export function fitRespirator(head: T.Object3D, materials: T.MeshStandardMaterial[]) {
  const shell: T.BufferGeometry[] = [];
  const trim: T.BufferGeometry[] = [];
  const rubber = new T.MeshStandardMaterial({color:0x252c2b,roughness:0.74});
  const brass = new T.MeshStandardMaterial({color:0xe2a145,metalness:0.32,roughness:0.48});
  shell.push(new T.SphereGeometry(1,24,14).scale(0.089,0.069,0.073).translate(0,0.045,0.142));
  for(const sign of [-1,1]){
    const angle=sign*0.68;
    const filter=(radius:number,length:number,z:number)=>{
      const tube=new T.CylinderGeometry(radius,radius,length,24);
      return tube.rotateX(Math.PI/2).translate(0,0,z);
    };
    const parts: T.BufferGeometry[] = [filter(0.041,0.048,0), filter(0.038,0.007,0.028)];
    for(let i=-3;i<=3;i++){
      const w=2*Math.sqrt(0.032**2-(i*0.009)**2);
      parts.push(new T.BoxGeometry(w,0.004,0.006).translate(0,i*0.009,0.034));
    }
    const ring=filter(0.042,0.009,0.014);
    for(const part of [...parts,ring]){
      part.rotateY(angle).translate(sign*0.079,0.039,0.176);
    }
    shell.push(...parts);
    trim.push(ring);
  }
  for(const [parts,mat] of [[shell,rubber],[trim,brass]] as const){
    const mesh = new T.Mesh(mergeGeometries([...parts]),mat);
    mesh.scale.setScalar(0.82);
    mesh.position.set(0, 0.012, 0.002);
    head.add(mesh);
    materials.push(mat);
    parts.forEach(part=>part.dispose());
  }
}

