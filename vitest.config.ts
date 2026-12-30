import { defineConfig } from 'vitest/config';

// Node 24.15 on Windows intermittently crashes its worker process (0xC0000409,
// surfaced as tinypool ERR_IPC_CHANNEL_CLOSED) while running JIT-compiled tests.
// Running the single test fork with V8 JIT disabled keeps `npm test` deterministic.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true, execArgv: ['--jitless'] } },
  },
});
