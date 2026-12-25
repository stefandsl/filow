/** A stopwatch reading: m:ss, and h:mm:ss past an hour (idea from freefall's live timer, MIT). */
export function formatElapsed(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Time since `start`, leaving out the time spent paused. Times in ms from one clock (performance.now). */
export class Stopwatch {
  private pausedAt: number | null = null;
  private pausedFor = 0;
  constructor(private readonly start: number) {}
  pause(now: number): void { if (this.pausedAt === null) this.pausedAt = now; }
  resume(now: number): void {
    if (this.pausedAt === null) return;
    this.pausedFor += Math.max(0, now - this.pausedAt);
    this.pausedAt = null;
  }
  elapsed(now: number): number {
    const end = this.pausedAt ?? now;
    return Math.max(0, end - this.start - this.pausedFor);
  }
}
