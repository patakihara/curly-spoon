/** Writes the recorded cases (`cases.ts`) to `schema/cases/queue.json`; run by `pnpm gen`. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { casesFile } from './cases.js';

const file = fileURLToPath(new URL('../../../schema/cases/queue.json', import.meta.url));
mkdirSync(fileURLToPath(new URL('.', `file://${file}`)), { recursive: true });
writeFileSync(file, casesFile());
