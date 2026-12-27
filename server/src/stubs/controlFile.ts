/** Small JSON notes a pass keeps in `/control` between runs, read as nothing when missing or broken. */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

export function readNotes(file: string): Record<string, unknown> {
  try {
    const read: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return typeof read === 'object' && read !== null ? { ...read } : {};
  } catch {
    return {};
  }
}

export function writeNotes(file: string, notes: Readonly<Record<string, unknown>>): void {
  writeFileSync(`${file}.tmp`, `${JSON.stringify(notes, null, 1)}\n`);
  renameSync(`${file}.tmp`, file);
}
