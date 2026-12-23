/**
 * The render-resolution rule: shed pixels when — and only when — that buys frames, and give them back as soon as
 * possible. Pure (no renderer, no React) so `npm run check` can play whole sessions through it.
 *
 * REWORKED 2026-12-24 (USER FEEDBACK: "The outline of the trainer (its body, clothes, hair) all looks pixelated and
 * rough. Previously, it was buttery smooth and gave a HD feel. I want that high-definition trainer design back.").
 * The trainers were unchanged — at equal resolution the build before the performance pass draws the same outline —
 * but the game was at 1× on a retina screen, where an ink outline a pixel wide breaks into dots. The first rule
 * stepped the resolution down after two slow seconds WHATEVER the cause, and climbed back only after six seconds
 * under 17.2 ms each, which a 60 Hz screen that drops two frames a second never reaches. So anything that made
 * frames long without being the GPU's pixel load — a browser capping the page at 30 fps on battery, a throttled
 * window, the trainers' models parsing — left the game at 1× for the rest of the session. Now:
 *  - a second with a hitch in it, or drawn while the page is hidden, is not judged at all;
 *  - a step down is a TRIAL: if the frame time is not at least 10 % better a few seconds later, the pixels were not
 *    the problem — the step is undone and not tried again for a while (45 s, doubling while it keeps failing);
 *  - the way back up takes four comfortable seconds at 55 fps or better, and a step up that had to be taken back is
 *    not retried at once, so the resolution does not pump;
 *  - `hold` (the boat scenes on a computer: close-ups of the three trainers) pins the full resolution.
 */

/** Frame times that mark a struggling / comfortable renderer (averaged over a second). */
export const SLOW_FRAME = 1 / 45, FAST_FRAME = 1 / 55;
/** A frame longer than this is a hitch (a model parsing, a shader compiling, a tab coming back), not load: its second is not judged. */
export const HITCH_FRAME = 0.1;
/** A step down must have bought at least TRIAL_GAIN of the frame time after TRIAL_SECONDS, or it is undone. */
export const TRIAL_SECONDS = 3, TRIAL_GAIN = 0.1;
/** After an undone trial the next step down waits this long; after a step up that had to be taken back, the next step
 *  up waits UP_BACKOFF. Each doubles while it keeps failing, and starts over once a move holds. */
export const BACKOFF = 45, UP_BACKOFF = 15, BACKOFF_MAX = 600;
/** A step up followed by slow seconds within this long is what cost the frames. */
export const UP_PROBATION = 8;
/** Comfortable seconds before a step up, slow seconds before a step down. */
export const UP_AFTER = 4, DOWN_AFTER = 2;

export interface DprState {
  cur: number; acc: number; n: number; hitch: boolean; slow: number; fast: number; clock: number;
  trial: null | { from: number; before: number; left: number; sum: number; n: number };
  noDownUntil: number; downBackoff: number; noUpUntil: number; upBackoff: number; upAt: number; upPending: boolean;
}

export function dprState(max: number): DprState {
  return { cur: max, acc: 0, n: 0, hitch: false, slow: 0, fast: 0, clock: 0, trial: null, noDownUntil: 0, downBackoff: BACKOFF, noUpUntil: 0, upBackoff: UP_BACKOFF, upAt: -1e9, upPending: false };
}

/** One frame. `steps` ascending, its last entry the full resolution. Returns the resolution to draw at (also in `s.cur`). */
export function stepDpr(s: DprState, dt: number, steps: readonly number[], opts: { hidden?: boolean; hold?: boolean } = {}): number {
  const max = steps[steps.length - 1];
  if (opts.hold) { s.cur = max; s.acc = s.n = s.slow = s.fast = 0; s.hitch = false; s.trial = null; return s.cur; }
  if (opts.hidden) { s.acc = s.n = 0; s.hitch = false; return s.cur; }
  const d = Math.min(dt, HITCH_FRAME);
  s.clock += d;
  if (dt > HITCH_FRAME) s.hitch = true;
  s.acc += d; s.n++;
  if (s.acc < 1) return s.cur;
  const avg = s.acc / s.n, judged = !s.hitch && s.n >= 8;
  s.acc = 0; s.n = 0; s.hitch = false;
  if (!judged) { s.slow = s.fast = 0; return s.cur; }
  let i = steps.indexOf(s.cur); if (i < 0) i = steps.length - 1;
  const go = (k: number) => { s.cur = steps[k]; s.slow = s.fast = 0; };
  // a step down on trial: did it buy anything?
  if (s.trial) {
    const t = s.trial; t.sum += avg; t.n++; t.left--;
    if (t.left > 0) return s.cur;
    const after = t.sum / t.n; s.trial = null;
    if (after > t.before * (1 - TRIAL_GAIN)) {   // no: the pixels were not the problem — give them back and leave it be
      const back = steps.indexOf(t.from); go(back < 0 ? steps.length - 1 : back);
      s.noDownUntil = s.clock + s.downBackoff; s.downBackoff = Math.min(BACKOFF_MAX, s.downBackoff * 2);
    } else s.downBackoff = BACKOFF;   // it paid: the next honest step down is not held back
    return s.cur;
  }
  if (s.upPending && s.clock - s.upAt >= UP_PROBATION) { s.upPending = false; s.upBackoff = UP_BACKOFF; }   // the last step up held
  if (avg > SLOW_FRAME) { s.slow++; s.fast = 0; } else if (avg < FAST_FRAME) { s.fast++; s.slow = 0; } else { s.slow = 0; s.fast = 0; }
  if (s.slow >= DOWN_AFTER && i > 0 && s.clock >= s.noDownUntil) {
    // slow right after a step up: that step is what cost the frames — take it back, and wait longer before the next try
    if (s.upPending && s.clock - s.upAt < UP_PROBATION) { s.upPending = false; s.noUpUntil = s.clock + s.upBackoff; s.upBackoff = Math.min(BACKOFF_MAX, s.upBackoff * 2); go(i - 1); return s.cur; }
    s.trial = { from: s.cur, before: avg, left: TRIAL_SECONDS, sum: 0, n: 0 };
    go(i - 1);
  } else if (s.fast >= UP_AFTER && i < steps.length - 1 && s.clock >= s.noUpUntil) {
    s.upAt = s.clock; s.upPending = true; go(i + 1);
  }
  return s.cur;
}
