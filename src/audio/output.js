import { decodeOnboard, recordedVoice } from './onboard.js';
import { createMixer } from './mixer.js';

const worklet = () => `
const create = ${createMixer.toString()};
const recorded = ${recordedVoice.toString()};
class Engine extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mixer = create(sampleRate);
    this.packs = new Map();
    this.port.onmessage = ({ data }) => {
      if (data.reset) {
        this.mixer = create(sampleRate);
        for (const pack of this.packs.values()) this.mixer.setOnboard(pack, recorded);
      } else if (data.onboard) {
        this.packs.set(data.onboard.profile, data.onboard);
        this.mixer.setOnboard(data.onboard, recorded);
      } else if (data.samples) this.mixer.setSamples(data.samples);
      else this.mixer.set(data);
    };
  }
  process(_, outputs) {
    this.mixer.render(outputs[0][0], outputs[0][1]);
    return true;
  }
}
registerProcessor('gt3-engine', Engine);`;

async function createOutput(ctx, bus) {
  if (ctx.audioWorklet && globalThis.AudioWorkletNode) {
    const local = location.protocol === 'file:';
    const url = local ? 'data:text/javascript;charset=utf-8,' + encodeURIComponent(worklet()) :
      URL.createObjectURL(new Blob([worklet()], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
      const node = new AudioWorkletNode(ctx, 'gt3-engine', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(bus);
      return { send: data => node.port.postMessage(data), kind: 'AudioWorklet' };
    } catch {
      // Some local-file browsers disallow module URLs. Queue short PCM buffers below.
    } finally { if (!local) URL.revokeObjectURL(url); }
  }
  let mixer = createMixer(ctx.sampleRate), end = 0, timer;
  const packs = new Map();
  function pump() {
    const now = ctx.currentTime;
    end = Math.max(end, now + .005);
    while (end < now + .095) {
      const buffer = ctx.createBuffer(2, 1024, ctx.sampleRate);
      mixer.render(buffer.getChannelData(0), buffer.getChannelData(1));
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(bus);
      source.start(end);
      end += buffer.duration;
    }
  }
  return {
    kind: 'Web Audio PCM',
    send(data) {
      if (data.reset) {
        mixer = createMixer(ctx.sampleRate);
        for (const pack of packs.values()) mixer.setOnboard(pack, recordedVoice);
      } else if (data.onboard) {
        packs.set(data.onboard.profile, data.onboard);
        mixer.setOnboard(data.onboard, recordedVoice);
      } else if (data.samples) mixer.setSamples(data.samples);
      else mixer.set(data);
    },
    wake() { clearInterval(timer); pump(); timer = setInterval(pump, 23); },
    sleep() { clearInterval(timer); }
  };
}

export function createSound(report) {
  let ctx, bus, output, ready, active = false, timer, frame;
  const samples = new Map();
  const packs = new Map();
  function install(raw) {
    const onboard = decodeOnboard(raw);
    packs.set(onboard.profile,onboard);
    if (output) output.send({ onboard });
    return raw.clips.length;
  }
  function prepare() {
    if (!ready) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      bus = ctx.createGain();
      bus.gain.value = 0;
      bus.connect(ctx.destination);
      ready = createOutput(ctx, bus).then(o => {
        output = o;
        for (const onboard of packs.values()) output.send({ onboard });
        report(o.kind);
      });
    }
    return ready;
  }
  async function start(reset = false) {
    try {
      clearTimeout(timer);
      active = true;
      await Promise.all([prepare(), ctx.resume()]);
      if (!active) return;
      if (reset) {
        output.send({ reset: true });
        if (samples.size) output.send({ samples: [...samples.values()] });
      }
      if (frame) output.send(frame);
      output.wake?.();
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setTargetAtTime(1, ctx.currentTime, .015);
    } catch {
      active = false;
      report('เปิดเสียงไม่ได้ • แตะลองอีกครั้ง');
    }
  }
  function stop() {
    active = false;
    if (!ctx) return;
    bus.gain.cancelScheduledValues(ctx.currentTime);
    bus.gain.setTargetAtTime(0, ctx.currentTime, .008);
    clearTimeout(timer);
    timer = setTimeout(() => {
      output?.sleep?.();
      if (ctx.state === 'running') ctx.suspend();
    }, 80);
  }
  function update(next) {
    frame = next;
    if (active) output?.send(next);
  }
  async function importSamples(files) {
    if (!files.length || files.length > 12) throw new Error('เลือกไฟล์เสียง 1–12 ไฟล์');
    await prepare();
    if (!active) stop();
    const loaded = new Map(samples);
    for (const file of files) {
      const match = /^(flat6|v8|hybrid)-(\d{3,4})\.wav$/i.exec(file.name);
      if (!match || +match[2] < 800 || +match[2] > 9000 || file.size > 6000000)
        throw new Error('ตรวจชื่อไฟล์ รอบเครื่อง และขนาดของ ' + file.name);
      const audio = await ctx.decodeAudioData(await file.arrayBuffer());
      if (audio.duration < .5 || audio.duration > 10) throw new Error('คลิปต้องยาว 0.5–10 วินาที');
      const data = audio.getChannelData(0).slice();
      let square = 0;
      for (const x of data) square += x * x;
      if (!Number.isFinite(square) || square < data.length * 1e-10)
        throw new Error('ไม่พบสัญญาณเสียงที่ใช้ได้ใน ' + file.name);
      const gain = Math.min(6, .26 / Math.max(.001, Math.sqrt(square / data.length)));
      for (let i = 0; i < data.length; i++) data[i] *= gain;
      const name = match[1].toLowerCase(), rpm = +match[2];
      loaded.set(name + rpm, { name, rpm, data });
    }
    if (loaded.size > 12) throw new Error('นำเข้าได้สูงสุด 12 คลิปต่อครั้งที่เปิดเกม');
    samples.clear();
    for (const [key, value] of loaded) samples.set(key, value);
    output.send({ samples: [...samples.values()] });
    if (!active) stop();
    return samples.size;
  }
  return { start, stop, update, importSamples, install, hasBank: (profile = 'flat6') => packs.has(profile) };
}
