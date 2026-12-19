import { defineConfig } from 'vitest/config';

// Unit tests for engine-free code (simulation, networking, perf stats).
// Kept separate from vite.config.ts so the IWSDK dev plugin doesn't start.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Vitest's default is 5 s. The geometry checks (ray casts against the whole hull, the interior's clearances,
    // the map paths) take 1 to 2.5 s here and over 5 s on a busy CI runner: quick failed eight times on that
    // alone (compass, turret, ambush; 2026-11-25 to 12-06). A test that hangs still fails, at 30 s.
    testTimeout: 30000,
  },
});
