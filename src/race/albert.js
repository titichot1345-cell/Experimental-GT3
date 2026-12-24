import * as THREE from 'three';
import { angle, clamp, createCourse } from './course.js';
import { albertCoordinates } from './albert-data.js';
import { buildBarriers } from './barriers.js';
import { buildSurface, splitTrack } from './detail.js';

export const ALBERT_LENGTH = 5278;
export const ALBERT_TURNS = 14;

// Geographic degrees are projected into local metric X/Z. Smooth the sparse
// survey/map vertices, resample at approximately 3.5 m and normalize distance.
export function albertCourse() {
  const origin = [144.9703, -37.846];
  const metre = [111320 * Math.cos(origin[1] * Math.PI / 180), 111132];
  const raw = albertCoordinates.slice(0,-1).map(([lon,lat]) =>
    new THREE.Vector3((lon-origin[0])*metre[0], 0, (origin[1]-lat)*metre[1]));
  const curve = new THREE.CatmullRomCurve3(raw, true, 'centripetal');
  curve.arcLengthDivisions = 24000;
  const count = 1508;
  const p = Array.from({length:count}, (_,i)=>curve.getPointAt(i/count));
  const length = p.reduce((sum,a,i)=>sum+a.distanceTo(p[(i+1)%count]),0);
  const scale = ALBERT_LENGTH/length;
  const point = i=>p[(i+count)%count];
  const points = p.map((v,i)=>{
    const s = i/count, d = s*ALBERT_LENGTH;
    const a=point(i-2),b=point(i),c=point(i+2);
    const k=angle(Math.atan2(c.x-b.x,b.z-c.z)-Math.atan2(b.x-a.x,a.z-b.z))/14;
    const nearStart = Math.min(d, ALBERT_LENGTH-d);
    const width = 6.05 + 1.25*Math.exp(-((nearStart/260)**4)) + .65*Math.exp(-(((d-3500)/180)**2));
    // The open map does not include heights. This gentle relief and camber
    // are illustrative, continuous modelling assumptions.
    const y=.68*Math.sin(s*Math.PI*2) + .34*Math.sin(s*Math.PI*6);
    const bank=clamp(-k*.85,-.052,.052);
    return [v.x*scale,y,v.z*scale,width,bank];
  });
  return createCourse(points);
}

const PALETTE = {road:0x4d5668,grass:0x77bf43,gravel:0xe7be7a,white:0xfaf7e3,
  red:0xdb393d,wall:0xcfd8d9,wallTop:0xf0eee5,blue:0x357aba,steel:0x465a72};
const mod=(n,l)=>((n%l)+l)%l;
const mat=(name,color,vertexColors=false)=>new THREE.MeshBasicMaterial({name,color,vertexColors,side:THREE.DoubleSide});
const box=new THREE.BoxGeometry(1,1,1);
const tyre=new THREE.TorusGeometry(.39,.12,5,10).rotateX(Math.PI/2);
function asphaltMap() {
  const pixels=new Uint8Array(64*64*4);
  let seed=7463;
  for(let i=0;i<pixels.length;i+=4){
    seed=Math.imul(seed,1664525)+1013904223>>>0;
    const v=223+(seed%33);
    pixels[i]=pixels[i+1]=pixels[i+2]=v;pixels[i+3]=255;
  }
  const texture=new THREE.DataTexture(pixels,64,64);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

// Track geometry and collision use the same horizontal ribbon samples.
export function createAlbertTrack(course=albertCourse()) {
  const track = new THREE.Group(), length=course.length, count=course.points.length;
  const sample = Array.from({length:count+1},(_,i)=>length*i/count);
  const pitDistance = d=>mod(d+length/2,length)-length/2;
  const headingChange=d=>angle(course.at(d+9).heading-course.at(d-9).heading)/18;
  const edge = (d,side) => {
    const p=course.at(d), k=headingChange(d), inside=side*k>0;
    const extra=inside ? clamp(.77/Math.max(.001,Math.abs(k))-p.width,1.4,4.5) :
      3.7+Math.min(11,Math.abs(k)*370);
    return side*(p.width+extra);
  };
  const roadEdge=(d,side)=>side*course.at(d).width;
  const pitOuter=(d)=>{
    const q=pitDistance(d), f=clamp((q+340)/85,0,1)*clamp((226-q)/75,0,1);
    return Math.min(edge(d,-1),-(course.at(d).width+3+16*f));
  };
  const asphalt=asphaltMap();
  function ribbon(name, sides, heights, color, alt, filter=()=>true) {
    const vertices=[],colors=[],uvs=[];
    for(let i=0;i<count;i++){
      const a=sample[i], b=sample[i+1];
      if(!filter((a+b)/2))continue;
      const c=new THREE.Color(alt && Math.floor(a/4)%2 ? alt : color);
      for(const [d,side] of [[a,0],[b,0],[b,1],[a,0],[b,1],[a,1]]){
        const p=course.at(d,sides[side](d));
        vertices.push(p.x,p.y+heights[side](d),p.z);
        uvs.push(p.x/5,p.z/5);
        colors.push(c.r,c.g,c.b);
      }
    }
    if(!vertices.length)return;
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    const material=mat(name,0xffffff,true);
    if(name==='road'||name==='road-pit')material.map=asphalt;
    const mesh=new THREE.Mesh(geo,material);
    track.add(mesh);
    return mesh;
  }
  const flat=()=>0;
  ribbon('road',[d=>roadEdge(d,-1),d=>roadEdge(d,1)],[flat,flat],PALETTE.road);
  for(const side of [-1,1]){
    const r=d=>roadEdge(d,side), k=d=>r(d)+side*.86;
    const yard=side===-1?pitOuter:d=>edge(d,side);
    const shoulder=d=>r(d)+side*1.7;
    const isCorner=d=>Math.abs(headingChange(d))>.007;
    const kerb=d=>isCorner(d)? .045: .003;
    // Beveled kerbs. The surface sampler sees the actual raised triangles.
    ribbon('kerb',[r,d=>r(d)+side*.20],[flat,kerb],PALETTE.red,PALETTE.white,isCorner);
    ribbon('kerb',[d=>r(d)+side*.20,d=>r(d)+side*.63],[kerb,kerb],PALETTE.red,PALETTE.white,isCorner);
    ribbon('kerb',[d=>r(d)+side*.63,k],[kerb,flat],PALETTE.red,PALETTE.white,isCorner);
    ribbon('grass',[r,k],[()=>-.006,()=>-.006],PALETTE.grass,null,d=>!isCorner(d));
    ribbon('grass',[k,shoulder],[flat,()=>-.015],PALETTE.grass);
    ribbon('grass',[shoulder,yard],[()=>-.015,()=>-.015],PALETTE.grass,null,d=>!isCorner(d)||side*headingChange(d)>0);
    ribbon('gravel',[shoulder,yard],[()=>-.015,()=>-.015],PALETTE.gravel,null,d=>isCorner(d)&&side*headingChange(d)<=0);
    // White edge markings sit inside the asphalt.
    ribbon('marking',[d=>r(d)-side*.21,d=>r(d)-side*.08],[()=>.013,()=>.013],PALETTE.white);
    // Continuous concrete wall, top cap and catch fence. The outer wall opens
    // out around the pit area, while the shorter pit divider has open ends.
    function wall(o,filter=()=>true){
      ribbon('barrier',[o,o],[()=>-.08,()=>.97],PALETTE.wall,null,filter);
      ribbon('wall-cap',[o,d=>o(d)+side*.34],[()=>.97,()=>.97],PALETTE.wallTop,null,filter);
      ribbon('wall-back',[d=>o(d)+side*.34,d=>o(d)+side*.34],[()=>.97,flat],PALETTE.steel,null,filter);
    }
    wall(yard);
    if(side===-1)wall(d=>r(d)-1.25,d=>pitDistance(d)>-220&&pitDistance(d)<136);
  }
  const onPit=d=>pitDistance(d)>-330&&pitDistance(d)<215;
  ribbon('road-pit',[d=>roadEdge(d,-1)-1.56,d=>pitOuter(d)+.45],[()=>.012,()=>.012],0x667789,null,onPit);
  ribbon('pit-mark',[d=>roadEdge(d,-1)-2.1,d=>roadEdge(d,-1)-2.28],[()=>.024,()=>.024],0x8cd1ec,null,onPit);

  // Ground and an illustrated lake. Trees and buildings are independently
  // generated from the original asset study rather than imported artwork.
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(3100,3100),mat('park-ground',0x8bc64f));
  ground.rotation.x=-Math.PI/2;ground.position.y=-1.3;track.add(ground);
  const lake=[[-510,-420],[-458,-565],[-295,-682],[-160,-716],[-78,-652],[-59,-510],
    [-125,-278],[-111,-97],[-56,119],[117,224],[298,285],[435,413],
    [492,548],[419,622],[274,590],[172,574],[27,367],[-215,194],[-374,-34],[-493,-240]];
  const shape = new THREE.Shape();
  lake.forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));shape.closePath();
  const water=new THREE.Mesh(new THREE.ShapeGeometry(shape),mat('lake',0x4ba8d9));
  water.rotation.x=-Math.PI/2;water.position.y=-1.28;track.add(water);
  function inLake(x,z){
    let inside=false;
    for(let i=0,j=lake.length-1;i<lake.length;j=i++){
      const [a,b]=lake[i],[c,d]=lake[j];
      if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)inside=!inside;
    }
    return inside;
  }

  const batches=new Map();
  function instance(name,color,geometry,x,y,z,sx,sy,sz,heading=0){
    const key=name+color;
    if(!batches.has(key))batches.set(key,{name,color,geometry,transforms:[]});
    const q=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-heading);
    const transform=new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),q,new THREE.Vector3(sx,sy,sz));
    batches.get(key).transforms.push(transform);
  }
  function objectAt(name,color,d,side,w,h,l,y=0){
    const p=course.at(d,side);
    instance(name,color,box,p.x,p.y+y+h/2,p.z,w,h,l,p.heading);
  }
  // Grid box lines, the pit garage shutters, roof and blue grandstands.
  for(let i=0;i<20;i++){
    const d=-8-i*8, side=i%2?1.65:-1.65;
    objectAt('grid',PALETTE.white,d,side,2.65,.014,.12);
    for(const k of [-1,1])objectAt('grid',PALETTE.white,d-2.3,side+k*1.25,.12,.014,4.5);
  }
  for(let i=0;i<25;i++){
    const d=-193+12*i, side=-27.4;
    objectAt('garage',0xf0eddd,d,side,12,5.3,11.94,-.2);
    objectAt('garage-roof',0x53687a,d,side,13.2,.58,12.15,5.1);
    objectAt('garage-shutter',0x51677c,d,side+6.025,.08,2.8,8.6,.1);
    objectAt('garage-window',0x60bdec,d,side+6.08,.09,.9,8.8,3.55);
    for(let r=0;r<9;r++)objectAt('shutter-rib',0x354c61,d,side+6.095,.09,.028,8.55,.21+r*.29);
    for(const dz of [-3,-1,1,3])objectAt('window-frame',0x254d71,d+dz,side+6.15,.08,.91,.055,3.55);
    objectAt('garage-column',0xd1d6d9,d-5.84,side+6.13,.18,5.3,.27);
    objectAt('garage-fascia',0x2e4e74,d,side+6.62,.28,.38,11.7,4.79);
  }
  for(const d of [-185,92,360,885,1630,2370,3150,4030,4820]){
    const side = d<350 ? 25 : 31;
    objectAt('stand-base',0x536b7d,d,side,14,.85,42);
    for(let i=0;i<6;i++){
      objectAt('stand-step',0xa9b6bb,d,side-5+i*1.65,1.6,.48*(i+1),39,.85);
      objectAt('seating',i%2?0x2b65aa:0x4a9bdc,d,side-5+i*1.65,.66,.48,39,.85+.48*(i+1));
    }
    objectAt('stand-roof',0xf6eddb,d,side,15,.4,44,7.4);
    for(const k of [-19,0,19])objectAt('stand-pillar',PALETTE.steel,d+k,side+6,.35,7.4,.35);
  }
  for(let d=0;d<length;d+=12){
    for(const side of [-1,1]){
      const o=side<0?pitOuter(d):edge(d,side);
      objectAt('fence-post',0x526c75,d,o+side*.22,.105,2.72,.11);
      objectAt('concrete-joint',0xabb7bc,d,o-side*.018,.035,.86,.09,.05);
    }
  }
  for(const d of [295,930,1745,3980,4740]){
    for(let i=0;i<12;i++){
      const at=d+i*1.12, side=edge(at,1)+.55;
      const p=course.at(at,side);
      for(let k=0;k<4;k++)instance('stacked-tyre',k%2?0x252d37:0x3b4650,tyre,p.x,p.y+.13+k*.235,p.z,1,1,1,p.heading);
    }
  }
  // Low-poly broadleaf trees use a few reusable facets and a narrow trunk.
  // Batches are instanced and avoid per-tree draw calls.
  const leaf=new THREE.IcosahedronGeometry(1,1);
  let seed=29;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let d=18;d<length;d+=21){
    for(const side of [-1,1]){
      const o=side*(Math.abs(side<0?pitOuter(d):edge(d,side))+9+rand()*23);
      if(pitDistance(d)>-315&&pitDistance(d)<230&&side<0)continue;
      const p=course.at(d,o);
      if(inLake(p.x,p.z))continue;
      const h=3.8+rand()*4.4, w=2.8+rand()*1.6;
      instance('trunk',0x79533b,box,p.x,-1.3+h*.35,p.z,.36,h*.7,.36);
      instance('leaf',0x278350,leaf,p.x,-1.3+h*.75,p.z,w,h*.46,w*.86);
      instance('leafLight',0x61b641,leaf,p.x-.45,-1.3+h*.92,p.z-.35,w*.76,h*.34,w*.72);
      instance('leafRim',0x419f49,leaf,p.x+w*.54,-1.3+h*.77,p.z+w*.20,w*.63,h*.31,w*.68);
    }
  }
  // Distant, original Melbourne-inspired skyline.
  for(let i=0;i<26;i++){
    const x=-620+55*i,z=-1080-rand()*190,h=24+rand()*104;
    instance('skyline',i%3===0?0x8299aa:0x9cbdcb,box,x,h/2-1.3,z,27+rand()*22,h,27+rand()*20);
  }
  // Catch fencing is inexpensive line geometry. The concrete mesh is solid.
  const fence=[];
  for(let d=0;d<length;d+=7){
    const next=Math.min(length,d+7);
    for(const side of [-1,1]){
      const o=side<0?pitOuter:pos=>edge(pos,side);
      const a=course.at(d,o(d)+side*.27),b=course.at(next,o(next)+side*.27);
      const point=(p,y)=>[p.x,p.y+y,p.z];
      for(const y of [1.12,1.46,1.8,2.14,2.48,2.82])fence.push(...point(a,y),...point(b,y));
      fence.push(...point(a,.97),...point(a,2.84));
      // Diagonal wire pattern.
      for(let k=0;k<9;k++){
        const t=k/9,u=(k+1)/9;
        fence.push(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t+1.12,a.z+(b.z-a.z)*t,
          a.x+(b.x-a.x)*u,a.y+(b.y-a.y)*u+2.8,a.z+(b.z-a.z)*u);
      }
    }
  }
  const wireGeo=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(fence,3));
  track.add(new THREE.LineSegments(wireGeo,new THREE.LineBasicMaterial({color:0x789398})));
  for(const {name,color,geometry,transforms} of batches.values()){
    const im=new THREE.InstancedMesh(geometry.clone(),mat(name,color),transforms.length);
    transforms.forEach((m,i)=>im.setMatrixAt(i,m));im.computeBoundingSphere();track.add(im);
  }
  course.resolveWall=buildBarriers(track);
  const surface=buildSurface(track);
  course.ground=surface;
  splitTrack(track);
  return { title:'Albert Park • Melbourne',course,track,surface:(x,z)=>surface(x,z)??'grass' };
}
