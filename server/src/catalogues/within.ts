/** A search's wait for one catalogue: only up to a limit, and only while its asker waits. */

/** Called when a source a search asks does not answer it, or not in time: rows may be missing. */
export type Failed = () => void;

/** No rows, as a source did not answer. */
export const noneOf = (failed: Failed) => (): never[] => {
  failed();
  return [];
};

/** Resolves to what `late` gives once `ms` pass or `gone` aborts, whichever is first. */
export async function within<T>(
  work: Promise<T>,
  ms: number,
  gone: AbortSignal,
  late: () => T,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let stop: () => void = () => undefined;
  // The injected fetch may ignore every signal, so the limit is held here as well.
  const stopped = new Promise<T>((resolve) => {
    stop = () => resolve(late());
    timer = setTimeout(stop, ms);
    gone.addEventListener('abort', stop, { once: true });
  });
  try {
    return await Promise.race([work, stopped]);
  } finally {
    clearTimeout(timer);
    gone.removeEventListener('abort', stop);
  }
}
