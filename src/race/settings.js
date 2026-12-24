import { defaults } from '../audio/telemetry.js';
import { lighting } from './lighting.js';
import { presets } from './performance.js';

export function settings(onChange, sound) {
  const el = id => document.getElementById(id);
  let saved;
  try { saved = JSON.parse(localStorage.getItem('gt3-6')); } catch { /* storage can be blocked */ }
  const mix = { ...defaults };
  const value = { mix, fpsLimit: [0,30,60].includes(saved?.fpsLimit) ? saved.fpsLimit : 0, quality: Object.hasOwn(presets, saved?.quality) ? saved.quality : 'auto',
    light: Object.hasOwn(lighting, saved?.light) ? saved.light : 'day',
    weather: saved?.weather === "wet" ? "wet" : "dry",
    compound: ["auto","slick","wet"].includes(saved?.compound) ? saved.compound : "auto",
    fuel: ["auto","light","full"].includes(saved?.fuel) ? saved.fuel : "auto",
    stats: saved?.stats === true, abs: saved?.abs !== false, tc: saved?.tc !== false };
  function update(changed) {
    try { localStorage.setItem('gt3-6', JSON.stringify(value)); } catch { /* optional */ }
    el('metrics').hidden = !value.stats;
    onChange(changed);
  }
  for (const name of Object.keys(mix)) {
    const range = el(name);
    if (saved?.mix?.[name] >= 0 && saved.mix[name] <= 1) mix[name] = Number(saved.mix[name]);
    range.value = Math.round(100 * mix[name]);
    range.nextElementSibling.textContent = range.value;
    range.oninput = () => {
      range.nextElementSibling.textContent = range.value;
      mix[name] = range.valueAsNumber / 100;
      update(false);
    };
  }
  el('light').value = value.light;
  el('light').onchange = e => {
    value.light = e.target.value;
    update(true);
  };
  el('fpsLimit').value = String(value.fpsLimit);
  el('fpsLimit').onchange = e => {
    value.fpsLimit = Number(e.target.value);
    update(false);
  };
  el('quality').value = value.quality;
  el('quality').onchange = e => {
    value.quality = e.target.value;
    update(true);
  };
  for(const [id,key] of [['raceABS','abs'],['raceTC','tc']]){
    el(id).checked=value[key];
    el(id).onchange=e=>{value[key]=e.target.checked;update(false);};
  }
  for (const [id,key] of [['weather','weather'],['compound','compound'],['fuelLoad','fuel']]) {
    el(id).value = value[key];
    el(id).onchange = e => { value[key] = e.target.value; update(true); };
  }
  el('stats').checked = value.stats;
  el('metrics').hidden = !value.stats;
  el('stats').onchange = e => {
    value.stats = e.target.checked;
    update(false);
  };
  el('wav').onchange = async e => {
    const files = [...e.target.files];
    if (!files.length) return;
    try {
      const total = await sound.importSamples(files);
      el('sampleStatus').textContent = 'พร้อมใช้ ' + total + ' คลิป';
    } catch (error) {
      el('sampleStatus').textContent = error.message;
    }
    e.target.value = '';
  };
  el('stintSetup').onclick = el('options').onclick = el('tune').onclick = () => el('panel').showModal();
  return value;
}
