/** RMS around the frame mean. A biased microphone can be silent at a nonzero sample value. */
export function centeredRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample;
  const mean = sum / samples.length;
  let energy = 0;
  for (const sample of samples) energy += (sample - mean) ** 2;
  return Math.sqrt(energy / samples.length);
}

/** A display scale per microphone opening. Follow the recent loudest voice and
 * let the room estimate rise slowly, so a quiet syllable still moves the bars. */
export function createMicMeter() {
  // Adaptive peak and room tracking inspired by anomalyco/hex (6244a1b5).
  let peak = -80;
  let room: number | undefined;
  return (rms: number, elapsedMs: number) => {
    if (room === undefined && !(rms > 0)) return 0;
    const db = Math.max(-80, 20 * Math.log10(rms || 1e-4));
    const dt = Math.max(0, Math.min(250, elapsedMs));
    room ??= db;
    room += (db - room) * -Math.expm1(-dt / (db < room ? 200 : 8000));
    peak = Math.max(db, peak - dt / 600, -52);
    if (db < -50 || db - room < 16) return 0;
    const floor = Math.max(-68, room + 4, peak - 30);
    return Math.min(1, Math.max(0, (db - floor) / Math.max(12, peak - floor)));
  };
}
