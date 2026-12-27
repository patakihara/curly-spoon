/**
 * A browser's YouTube sign-in as text, read into the cookies `https://www.youtube.com` is sent, and
 * kept as YouTube changes them. Each keeps to its own domain: one set for that host alone goes nowhere
 * else, one set for all of youtube.com goes to its other hosts too. No other site's cookie is kept, nor
 * another subdomain's.
 */
import { z } from 'zod';

const NAME = /^[\w!#$%&'*+.^`|~-]+$/;
/** Printable ASCII but a space and a semicolon, so a value cannot say more than itself in a header. */
const VALUE = /^[\x21-\x3a\x3c-\x7e]*$/;

/** The cookies by name: when each expires (ms, null where it names no time) and whether it is www's alone. */
export const cookiesSchema = z.record(
  z.string().regex(NAME),
  z.object({
    value: z.string().regex(VALUE),
    expires: z.number().nullable(),
    wwwOnly: z.boolean(),
  }),
);
export type Cookies = z.infer<typeof cookiesSchema>;

/** The cookies a signed-in call is signed with; a sign-in has at least one. */
export const SIGNING = ['SAPISID', '__Secure-3PAPISID'] as const;

const WWW = 'www.youtube.com';
const EVERYWHERE = '.youtube.com';

/** Cookies YouTube sets for every host of its own, for a header, which names no domain. */
const SET_EVERYWHERE = /^(?:[SH]SID|SID(?:CC)?|S?APISID|LOGIN_INFO|__Secure-.+)$/;

/** A `cookies.txt` line. Its tabs may have become spaces on the way here. */
const NETSCAPE =
  /^(?:#HttpOnly_)?([^\s#]\S*)\s+(?:TRUE|FALSE)\s+(\/\S*)\s+(?:TRUE|FALSE)\s+(-?\d+)(?:\.\d+)?\s+(\S+)(?:\s+(\S*))?$/i;

/** The YouTube cookies in a `cookies.txt` or a `Cookie` header; null when they are no sign-in. */
export function readCookies(text: string, now: number): Cookies | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const listed = lines.flatMap((line) => {
    const [, domain, path, expires, name, value] = NETSCAPE.exec(line) ?? [];
    return domain === undefined ? [] : [{ domain, path, expires: Number(expires), name, value }];
  });
  const cookies: Cookies = {};
  const keep = (name: string, value: string, expires: number | null, wwwOnly: boolean) => {
    if (NAME.test(name) && VALUE.test(value) && (expires === null || expires > now)) {
      cookies[name] = { value, expires, wwwOnly };
    }
  };
  if (listed.length > 0) {
    for (const { domain, path, expires, name, value } of listed) {
      const host = domain.toLowerCase();
      const wwwOnly = host.replace(/^\./, '') === WWW;
      if ((wwwOnly || host === EVERYWHERE) && path === '/') {
        keep(name ?? '', value ?? '', expires > 0 ? expires * 1000 : null, wwwOnly);
      }
    }
  } else {
    const header = lines.join(' ').replace(/^cookie:\s*/i, '');
    for (const pair of header.split(';')) {
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      if (at > 0) keep(name, pair.slice(at + 1).trim(), null, !SET_EVERYWHERE.test(name));
    }
  }
  return SIGNING.some((name) => cookies[name] !== undefined) ? cookies : null;
}

/** The `Cookie` header these make now for `host`, one of YouTube's. */
export const cookieHeader = (cookies: Cookies, host: string, now: number): string =>
  Object.entries(cookies)
    .filter(([, { expires }]) => expires === null || expires > now)
    .filter(([, { wwwOnly }]) => !wwwOnly || host === WWW)
    .map(([name, { value }]) => `${name}=${value}`)
    .join('; ');

/** `cookies` after the `Set-Cookie` headers of `host`; the same object when they change nothing. */
export function afterSetCookie(
  cookies: Cookies,
  set: readonly string[],
  host: string,
  now: number,
): Cookies {
  let after = cookies;
  for (const line of set) {
    const [pair = '', ...rest] = line.split(';').map((part) => part.trim());
    const at = pair.indexOf('=');
    const [name, value] = [pair.slice(0, at), pair.slice(at + 1)];
    if (at < 1 || !NAME.test(name) || !VALUE.test(value)) continue;
    const attributes = new Map(
      rest.map((part) => {
        const eq = part.indexOf('=');
        return eq === -1
          ? [part.toLowerCase(), '']
          : [part.slice(0, eq).toLowerCase(), part.slice(eq + 1)];
      }),
    );
    const domain = (attributes.get('domain') || host).toLowerCase().replace(/^\./, '');
    const wwwOnly = domain === WWW;
    if (!wwwOnly && domain !== 'youtube.com') continue;
    if ((attributes.get('path') ?? '/') !== '/') continue;
    const age = attributes.get('max-age');
    const until =
      age !== undefined ? now + Number(age) * 1000 : Date.parse(attributes.get('expires') ?? '');
    const expires = Number.isFinite(until) ? until : null;
    const gone = expires !== null && expires <= now;
    if (gone && after[name] === undefined) continue;
    if (
      after[name]?.value === value &&
      after[name].expires === expires &&
      after[name].wwwOnly === wwwOnly
    )
      continue;
    after = { ...after };
    if (gone) delete after[name];
    else after[name] = { value, expires, wwwOnly };
  }
  return after;
}
