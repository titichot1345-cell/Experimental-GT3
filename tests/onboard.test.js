import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeOnboard, onboardPreview, previewLength, formulaPreview, formulaPreviewLength, recordedVoice, sourceRPM } from '../src/audio/onboard.js';
import { createMixer } from '../src/audio/mixer.js';
import { defaults } from '../src/audio/telemetry.js';

function fixture(silent = false) {
  const clips = [];
  function add(kind, amplitude, event = false) {
    const pcm = Buffer.alloc(6400);
    for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(silent ? 0 : amplitude, i);
    clips.push({ kind, rpm: event ? 0 : 6000, cycles: event ? 0 : 5, pcm: pcm.toString('base64') });
  }
  add('pit', -18000);
  for (let g = 1; g <= 6; g++) {
    add('drive' + g, g * 2500);
    add('coast' + g, -g * 2500);
    if (g > 1) add('up' + g, -26000, true);
    if (g < 6) add('down' + g, 26000, true);
  }
  return { format: 'onboard-1', profile: 'flat6', rate: 32000, clips };
}

test('onboard PCM preserves signs, cycle count and complete shift coverage', () => {
  const raw = fixture(), pack = decodeOnboard(raw);
  assert.equal(pack.groups.pit[0].data[0], -18000 / 32768);
  assert.equal(pack.groups.drive6[0].data[0], 15000 / 32768);
  assert.equal(Object.keys(pack.groups).length, 23);
  for (const bad of [null, { ...raw, profile: 'hybrid' }, { ...raw, rate: 192000 },
    { ...raw, clips: raw.clips.slice(0, -1) }]) assert.throws(() => decodeOnboard(bad));
  for (const invalid of [{ kind: '__proto__' }, { kind: 'drive7' }, { cycles: 8 }, { pcm: 'AA==' }]) {
    assert.throws(() => decodeOnboard({ ...raw, clips: [{ ...raw.clips[0], ...invalid }, ...raw.clips.slice(1)] }));
  }
});

test('recorded voice follows gear, torque and pit crawl, including both shift directions', () => {
  const v = recordedVoice(decodeOnboard(fixture()), 48000, 0);
  function listen(gear, load, speed = 38, sourceRPM = 6000, n = 16000) {
    v.set({ gear, load, speed, sourceRPM, pan: 0, gain: 1, brightness: 1 });
    for (let i = 0; i < n; i++) v.step();
    return v.left;
  }
  assert.ok(listen(1, .18, 10, 4610) < -.3);
  const a = listen(1, 1);
  assert.ok(a > 0);
  assert.ok(listen(2, 1, 40, 6600, 1200) < -.5);
  assert.ok(listen(2, 1) > a * 1.9);
  assert.ok(listen(2, 0) < 0);
  assert.ok(listen(1, 0, 32, 6900, 1200) > .5);
  assert.ok(listen(1, 0) < 0);
});

test('silent onboard clips fully replace matching synthesis and WAV layers only', () => {
  const m = createMixer(48000), l = new Float32Array(4096), r = l.slice();
  const frame = onboardPreview(7, defaults);
  m.setSamples([{ name: 'flat6', rpm: frame.voices[0].rpm, data: l.slice().fill(.4) }]);
  m.setOnboard(decodeOnboard(fixture(true)), recordedVoice);
  m.set(frame);
  m.render(l, r);
  assert.ok(l.every(v => v === 0) && r.every(v => v === 0));
  for (const name of ['hybrid', 'v8']) {
    frame.voices[0].name = name;
    m.set(frame);
    m.render(l, r);
    assert.ok(l.some(v => Math.abs(v) > .005));
  }
});

test('preview visits the pit, all forward gears and every downshift without changing physics RPM', () => {
  assert.equal(sourceRPM(1000), 1600);
  assert.equal(sourceRPM(7300), 8845);
  assert.equal(sourceRPM(12000), 9080);
  assert.equal(onboardPreview(0, defaults).voices[0].pit, true);
  const seen = [];
  for (let t = 0; t <= previewLength; t += .125) {
    const { gear, pit } = onboardPreview(t, defaults).voices[0];
    if (!pit && gear !== seen.at(-1)) seen.push(gear);
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
  assert.ok(onboardPreview(previewLength, defaults).voices[0].pit);
});

function formulaFixture(silent = false) {
  const pcm = (samples, value) => {
    const b = Buffer.alloc(samples*2);
    for(let i=0;i<samples;i++) b.writeInt16LE(silent?0:value,i*2);
    return b.toString('base64');
  };
  const clips = [];
  for(const [kind,value] of [['drive',16000],['coast',-15000]]) {
    for(const rpm of [8000,12000]) {
      clips.push({kind,rpm,cycles:5,pcm:pcm(32000*120*5/rpm,value)});
    }
  }
  clips.push({kind:'up',rpm:0,cycles:0,fromRPM:12000,toRPM:10000,pcm:pcm(6400,-24000)},
    {kind:'down',rpm:0,cycles:0,fromRPM:8500,toRPM:10500,pcm:pcm(6400,25000)});
  return {format:'onboard-1',profile:'hybrid',rate:32000,clips};
}

test('Formula bank decodes all four groups and rejects incomplete, duplicate and invalid shift metadata', () => {
  const raw=formulaFixture(), pack=decodeOnboard(raw);
  assert.equal(pack.profile,'hybrid');
  assert.deepEqual(Object.keys(pack.groups),['drive','coast','up','down']);
  assert.throws(()=>decodeOnboard({...raw,clips:raw.clips.slice(0,-1)}));
  assert.throws(()=>decodeOnboard({...raw,clips:[...raw.clips,raw.clips[0]]}));
  assert.throws(()=>decodeOnboard({...raw,clips:raw.clips.map(c=>c.kind==='up'?{...c,toRPM:13000}:c)}));
});

test('Formula sampler blends load and triggers recorded shifts in every gear including 8', () => {
  const v=recordedVoice(decodeOnboard(formulaFixture()),48000,0);
  const listen=(gear,load,n=16000,rpm=10500)=>{
    v.set({gear,load,speed:45,sourceRPM:rpm,pan:0,gain:1,brightness:1});
    for(let i=0;i<n;i++)v.step();
    assert.ok(Number.isFinite(v.left));
    return v.left;
  };
  for(let g=1;g<=8;g++){
    if(g>1) assert.ok(listen(g,1,1300)<-.35,'upshift '+g);
    assert.ok(listen(g,1)>.3);
  }
  for(let g=7;g>=1;g--){
    assert.ok(listen(g,0,1300)>.35,'downshift '+g);
    assert.ok(listen(g,0)<-.2);
  }
  assert.ok(Number.isFinite(listen(1,0,16000,3900)));
});

test('Porsche and Formula can keep independent recordings in the same mixer', () => {
  const m=createMixer(48000),l=new Float32Array(8192),r=l.slice();
  m.setOnboard(decodeOnboard(fixture(true)),recordedVoice);
  m.setOnboard(decodeOnboard(formulaFixture(true)),recordedVoice);
  const frame=onboardPreview(7,defaults);
  for(const [name,gear,rpm] of [['flat6',3,8000],['hybrid',8,11000]]) {
    frame.voices[0]={...frame.voices[0],name,gear,rpm,sourceRPM:rpm,pit:false};
    m.set(frame);m.render(l,r);
    assert.ok(l.every(x=>x===0),'matching voice replaced: '+name);
  }
  frame.voices[0].name='v8';m.set(frame);m.render(l,r);
  assert.ok(l.some(x=>Math.abs(x)>.005));
});

test('Formula listening preview covers all eight gears in order with no invented pit labels',()=>{
  const seen=[];
  for(let t=0;t<=formulaPreviewLength;t+=.05){
    const v=formulaPreview(t,defaults).voices[0];
    assert.equal(v.name,'hybrid');
    assert.equal(v.pit,undefined);
    if(seen.at(-1)!==v.gear)seen.push(v.gear);
    assert.ok(v.rpm>=3900&&v.rpm<=12000);
  }
  assert.deepEqual(seen,[1,2,3,4,5,6,7,8,7,6,5,4,3,2,1]);
});
