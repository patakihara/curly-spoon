import { defineConfig } from 'vitest/config';
import testLimit from './scripts/guards/test-limit.mjs';

export default defineConfig({
  // web's tests render JSX; this keeps the transform independent of which tsconfig esbuild finds.
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['{schema,server,web,design-codegen}/**/*.test.{ts,tsx}'],
    environment: 'node',
    globals: false,
    reporters: ['default', testLimit],
  },
});
