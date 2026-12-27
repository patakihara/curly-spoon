/**
 * Who is signed in, passed between this browser's tabs: they share one sign-in, so once one tab hears
 * from the server that it is another person's, every other stops showing and playing the last one's.
 */
import { browserStorage } from './log';

export const PERSON_KEY = 'auralis.person';

export interface People {
  /** Tells the other tabs whose the sign-in is, by their Auralis id. */
  tell(person: string): void;
  /** Calls `told` with whose another tab says it is, each time that changes. */
  onTold(told: (person: string) => void): void;
}

export const browserPeople = (): People => ({
  tell(person) {
    try {
      browserStorage()?.setItem(PERSON_KEY, person);
    } catch {
      // Refused: each tab finds out from the server itself.
    }
  },
  onTold(told) {
    if (typeof window === 'undefined') return;
    // The browser fires it in the other tabs alone, and only when the value changes.
    window.addEventListener('storage', ({ key, newValue }) => {
      if (key === PERSON_KEY && newValue !== null) told(newValue);
    });
  },
});
