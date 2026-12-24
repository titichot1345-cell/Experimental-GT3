import test from 'node:test';
import assert from 'node:assert/strict';
import {ALBERT_LENGTH,ALBERT_TURNS,albertCourse,createAlbertTrack} from '../src/race/albert.js';
import {createRace} from '../src/race/race.js';
import {createPhysics,STEP} from '../src/physics/engine.js';
import {vehicleFor} from '../src/physics/vehicles.js';
import {roadContact,surfaces} from '../src/race/road-contact.js';
import {cameraModes} from '../src/race/camera.js';

const course=albertCourse();
const pack=createAlbertTrack(course);

test('mapped Albert Park closes at the official metric lap distance with consistent sampling',()=>{
  assert.equal(ALBERT_TURNS,14);
  assert.ok(Math.abs(course.length-ALBERT_LENGTH)<1e-6);
  const xs=course.points.map(p=>p[0]),zs=course.points.map(p=>p[2]);
  assert.ok(Math.max(...xs)-Math.min(...xs)>1400&&Math.max(...xs)-Math.min(...xs)<1500);
  assert.ok(Math.max(...zs)-Math.min(...zs)>1700&&Math.max(...zs)-Math.min(...zs)<1820);
  const a=course.at(0),b=course.at(course.length);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-7);
  assert.ok(course.points.every(p=>p[3]>=6&&p[3]<8&&Math.abs(p[4])<.06));
});

test('asphalt, grass verge and actual barrier are distinct contacts',()=>{
  const center=course.at(0);
  const edge=course.at(0,center.width+.5);
  assert.equal(pack.surface(center.x,center.z),'road');
  assert.equal(pack.surface(edge.x,edge.z),'grass');
  const s={x:edge.x,z:edge.z,heading:center.heading,vx:Math.cos(center.heading)*12,vz:Math.sin(center.heading)*12};
  assert.equal(course.resolveWall(s,edge.y),null);
  let hit;
  for(let d=center.width+1;d<center.width+10;d+=.25){
    const p=course.at(0,d);
    Object.assign(s,{x:p.x,z:p.z});
    hit=course.resolveWall(s,p.y);
    if(hit!==null)break;
  }
  assert.ok(hit!==null);
});

test('four different terrain patches change tyre force limits, Ackermann steering and driven-wheel torque',()=>{
  const spec=vehicleFor('Porsche-2024'),sim=createPhysics(spec);
  const s=sim.state;
  sim.setRoad({gx:0,gz:0,wheels:[surfaces.road,surfaces.grass,surfaces.gravel,surfaces.kerb].map((m,i)=>({...m,height:0,kind:['road','grass','gravel','kerb'][i]}))});
  for(let i=0;i<120;i++){
    sim.advance(STEP,{throttle:.75,steer:.2});
  }
  const [fl,fr,rl,rr]=s.wheels;
  assert.equal(fr.surfaceKind,'grass');
  assert.ok(fr.gripLimit/fr.normalLoad<fl.gripLimit/fl.normalLoad*.55);
  assert.ok(fr.steerAngle>fl.steerAngle&&fl.steerAngle>0);
  assert.equal(rl.steerAngle,0);assert.equal(rr.steerAngle,0);
  assert.equal(fl.driveTorque,0);assert.equal(fr.driveTorque,0);
  assert.ok(rl.omega>0&&rr.omega>0);
  assert.ok(s.wheels.every(w=>Number.isFinite(w.roadHeight)&&w.normalLoad>=0));
});

test('off-road wheel sampling is independent across the chassis',()=>{
  const sim=createPhysics(vehicleFor('Porsche-2024')),p=course.at(0,course.at(0).width-.35);
  Object.assign(sim.state,{x:p.x,z:p.z,heading:p.heading});
  const c=roadContact(course,sim.state,{distance:0,offset:course.at(0).width-.35});
  assert.ok(c.wheels[0].grip>c.wheels[1].grip);
  assert.ok(c.wheels[2].grip>c.wheels[3].grip);
  assert.ok(c.wheels.every(w=>Math.abs(w.height)<.09));
});

test('a grade contributes a signed gravitational force through the solver',()=>{
  const sims=[-.1,0,.1].map(gz=>{
    const sim=createPhysics();
    sim.state.vz=-10;sim.state.speed=10;
    for(const w of sim.state.wheels)w.omega=10/sim.car.wheelRadius;
    sim.setRoad({gx:0,gz,wheels:Array.from({length:4},()=>({kind:'road',height:0,grip:1,rolling:1}))});
    sim.advance(STEP,{throttle:0});
    return sim.state.netForceZ;
  });
  assert.ok(sims[0]>sims[1]&&sims[1]>sims[2]);
});

test('Albert Park assisted lap runs through the pit straight and all timing sectors without a wall hit',()=>{
  const race=createRace(course,1,[{title:'Porsche-2024'}]);
  for(let i=0;i<240/STEP&&race.player.finish===null;i++)race.tick({throttle:1,brake:0,steer:0});
  assert.ok(race.player.finish!==null);
  assert.equal(race.session.contacts,0);
  assert.equal(race.player.timing.laps[0].sectors.length,3);
});

test('five camera choices include two close road views and an external side view',()=>{
  assert.equal(cameraModes.length,5);
  assert.ok(cameraModes[2].eye[2]<0&&cameraModes[3].eye[2]<cameraModes[2].eye[2]);
  assert.ok(cameraModes[4].eye[0]>4);
});
