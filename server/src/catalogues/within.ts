/** A search's wait for one catalogue: only up to a limit, and only while its asker waits. */

/** Resolves to `fallback` once `ms` pass or `gone` aborts, whichever is first. */
export async function within<T>(
  work: Promise<T>,
  ms: number,
  gone: AbortSignal,
  fallback: T,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let stop: () => void = () => undefined;
  // The injected fetch may ignore every signal, so the limit is held here as well.
  const stopped = new Promise<T>((resolve) => {
    stop = () => resolve(fallback);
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
