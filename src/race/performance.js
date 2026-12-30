export const presets = {
  low: { scale: .6, texture: 512, horizon: 410, lod: .74, target: 30, samples: 0 },
  medium: { scale: .8, texture: 1024, horizon: 590, lod: 1, target: 45, samples: 2 },
  high: { scale: 1, texture: 2048, horizon: 900, lod: 1.28, target: 60, samples: 4 }
};

export function createMonitor(mobile) {
  let duration = 0, frames = 0, fast = 0, slow = 0, loadTime = 0;
  let preset, scale, activeLimit;
  function resetSamples() {
    duration = frames = fast = slow = 0;
  }
  function configure(name, load) {
    preset = presets[name] || presets[mobile ? 'medium' : 'high'];
    scale = preset.scale;
    resetSamples();
    if (load !== undefined) loadTime = load;
    return { ...preset };
  }
  function sample(dt, auto, limit = 0) {
    // A cap change invalidates FPS samples and streaks, but not the current scale.
    if (limit !== activeLimit) {
      activeLimit = limit;
      resetSamples();
    }
    if (dt <= 0) return null;
    duration += dt;
    frames++;
    if (duration < .75) return null;
    const fps = frames / duration, ms = duration * 1000 / frames;
    const previous = scale;
    if (auto) {
      const target = limit ? Math.min(limit, preset.target) : preset.target;
      slow = fps < target * .83 ? slow + 1 : 0;
      fast = fps > target * .97 ? fast + 1 : 0;
      if (slow >= 2 || fast >= 5) {
        scale = Math.min(mobile ? preset.scale : 1, Math.max(.55, scale + (slow ? -.1 : .05)));
        slow = fast = 0;
      }
    }
    duration = frames = 0;
    return { fps, ms, loadTime, scale, resize: Math.abs(previous - scale) > .001 };
  }
  return { configure, sample, resetSamples };
}

export function createFrameLimiter() {
  // A frame and the first timestamp can jitter in opposite directions.
  // Keep deadlines on the original grid so early draws cannot accumulate.
  const toleranceMs = 2.25;
  let next = null, previous = null, active = null;
  function reset() { next = previous = active = null; }
  function sample(now, limit) {
    if (limit !== active || previous === null || now < previous) {
      active = limit; previous = now; next = now + 1000 / (limit || 60);
      return 0;
    }
    if (limit && now + toleranceMs < next) return null;
    const elapsed = (now - previous) / 1000;
    previous = now;
    if (limit) {
      const interval = 1000 / limit;
      next += Math.max(1, Math.floor((now + toleranceMs - next) / interval) + 1) * interval;
    }
    return elapsed;
  }
  return { reset, sample };
}
