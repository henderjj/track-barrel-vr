import { describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';
import { chapterLabel, findChapters, replayClock } from '../src/sim/replay.js';
import { SampleRace } from '../src/sim/replay-sample.js';

useMap(BIATHLON);

describe('scratch', () => {
  it('sample', () => {
    const t0 = performance.now();
    const r = new SampleRace();
    while (!r.step(10));
    console.log('ms', performance.now() - t0, 'samples', r.tape.count, replayClock(r.tape.end));
    for (const e of r.tape.events) console.log(replayClock(e.t), e.text, e.tone);
    for (const c of findChapters(r.tape)) console.log(c.lap, chapterLabel(c), replayClock(c.from), replayClock(c.enter), replayClock(c.leave), c.events.map((e) => e.text).join('; '));
  }, 60000);
});
