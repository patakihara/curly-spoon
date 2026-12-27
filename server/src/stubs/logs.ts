/**
 * What a log line may carry of an address: its scheme and host. A premium feed's token can sit in
 * the query, in the path or in its last part, so none of them is ever printed.
 */
export function hostForLog(url: string): string {
  try {
    const { protocol, host } = new URL(url);
    return `${protocol}//${host}`;
  } catch {
    return '<unparsed url>';
  }
}

/** An error's message with every address in it cut to its host. */
export function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/https?:\/\/[^\s"'<>]+/gi, hostForLog);
}
