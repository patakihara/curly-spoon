/**
 * What may sign in, and where each app's sign-in is sent back to. A sign-in names its client by its id alone, and the
 * address is only ever read from here: no request says any part of it, so a code cannot be sent anywhere else. An
 * app's address should be one that no other registers on a device; where two do, the PKCE challenge still keeps the
 * code from the one that did not ask.
 */
import type { ClientId } from '@auralis/schema';
import type { DeviceKind } from '../store/devices.js';

export interface Client {
  id: ClientId;
  /** What it is called, and a device of it until the person gives that another name. */
  name: string;
  kind: DeviceKind;
  /** Where an app takes its one-time code, exactly; null for a page of this server's own, which gets a cookie. */
  returnTo: string | null;
}

export const CLIENTS: { readonly [Id in ClientId]: Client & { id: Id } } = {
  web: { id: 'web', name: 'Web browser', kind: 'web', returnTo: null },
  android: {
    id: 'android',
    name: 'Android',
    kind: 'android',
    returnTo: 'auralis://auth/callback',
  },
  airwyrm: {
    id: 'airwyrm',
    name: 'Airwyrm',
    kind: 'android',
    returnTo: 'airwyrm://auth/callback',
  },
};
