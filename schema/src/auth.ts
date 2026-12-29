import { z } from './zod.js';

/** The session cookie: an opaque pointer to a session row. */
export const SESSION_COOKIE = 'auralis_session';
/** Which device this browser is, so signing in again reuses it. HttpOnly, not a credential. */
export const DEVICE_COOKIE = 'auralis_device';
/** Binds a web sign-in in flight to the browser that started it. HttpOnly, ten minutes. */
export const LOGIN_COOKIE = 'auralis_login';

/** An admin sets the server up and sees its jobs and users; a member listens and asks for things. */
export const Role = z.enum(['admin', 'member']).openapi('Role');
export type Role = z.infer<typeof Role>;

/** The join key with the household sign-on, so it keeps that account name's shape. */
export const Username = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

/** Whether the server has been set up. */
export const SetupStatus = z
  .object({
    /** Whether somebody is admin yet. Until then, the first to give the setup code becomes it. */
    configured: z.boolean(),
  })
  .openapi('SetupStatus');
export type SetupStatus = z.infer<typeof SetupStatus>;

/** Who becomes an admin. */
export const SetupBody = z
  .object({
    /** The one-time setup code, needed while nobody is admin, and left out once somebody is. */
    code: z.string().min(1).max(256).optional(),
    /** Their username at the household sign-on. */
    username: Username,
  })
  .openapi('SetupBody');
export type SetupBody = z.infer<typeof SetupBody>;

/** A person, by the username they sign in with. */
export const Me = z
  .object({
    /** Their username at the household sign-on. */
    username: z.string(),
    role: Role,
  })
  .openapi('Me');
export type Me = z.infer<typeof Me>;

/** Everyone who has signed in, or was made an admin. */
export const UserList = z
  .object({
    /** By username. */
    users: z.array(Me),
  })
  .openapi('UserList');
export type UserList = z.infer<typeof UserList>;

/** It is done. Whether it was is said by the status, so `ok` is always true. */
export const Ok = z.object({ ok: z.boolean() }).openapi('Ok');
export type Ok = z.infer<typeof Ok>;

/**
 * A service that holds media and has an account for each person: `abs`, Audiobookshelf (books and podcasts), or
 * `jellyfin` (music).
 */
export const Service = z.enum(['abs', 'jellyfin']).openapi('Service');
export type Service = z.infer<typeof Service>;

/**
 * How a link stands: `linked`; `unlinked`, with no account of theirs found; `stale`, when the service no longer
 * takes what Auralis signs in there with; or `error`, when the service failed. Auralis links them again as they
 * sign in.
 */
export const LinkState = z.enum(['linked', 'unlinked', 'stale', 'error']).openapi('LinkState');
export type LinkState = z.infer<typeof LinkState>;

/**
 * Whether the person's own account on a service is linked. Without one they still play all the household holds,
 * where the server has an account of its own there.
 */
export const LinkStatus = z
  .object({
    service: Service,
    state: LinkState,
    /**
     * Why it is not linked, a word or a few for whoever keeps the server; null when it is, or nothing is known.
     */
    detail: z.string().nullable(),
  })
  .openapi('LinkStatus');
export type LinkStatus = z.infer<typeof LinkStatus>;

/** Who is signed in, on which device, and their accounts on the services behind the server. */
export const Account = z
  .object({
    /** Their username at the household sign-on. */
    username: z.string(),
    role: Role,
    /** This device, as `GET /api/devices` lists it. */
    deviceId: z.string(),
    /** One for each `Service`. */
    links: z.array(LinkStatus),
  })
  .openapi('Account');
export type Account = z.infer<typeof Account>;

/**
 * `web`, a browser, signed in with a cookie; or `android`, an app, whatever device it is on, signed in with a
 * bearer token.
 */
export const ClientKind = z.enum(['web', 'android']).openapi('ClientKind');
export type ClientKind = z.infer<typeof ClientKind>;

/**
 * What signs in. Each has one address its sign-in comes back to, which no request can change.
 *
 * - `web`: a page of this server's own, back to `return_to`.
 * - `android`: the Auralis app, or one with no id of its own yet, back to `auralis://auth/callback`.
 * - `airwyrm`: Airwyrm, back to `airwyrm://auth/callback`.
 */
export const ClientId = z.enum(['web', 'android', 'airwyrm']).openapi('ClientId');
export type ClientId = z.infer<typeof ClientId>;

/** 43 to 128 characters of base64url. */
const Pkce = z
  .string()
  .min(43)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

/** Where a sign-in starts. */
export const LoginQuery = z.object({
  /** What signs in. Only an app uses the parameters below but `return_to`. */
  client: ClientId.default('web'),
  /**
   * For `web`: the path on this server to come back to, `/` unless given. Any other address counts as `/`.
   */
  return_to: z.string().max(2048).optional(),
  /**
   * The PKCE challenge, S256, of a verifier the app makes and keeps: 43 to 128 characters of base64url. An
   * app must send it.
   */
  code_challenge: Pkce.optional(),
  /**
   * What the app is to be handed back as `state` with its code, so that it takes only the sign-in it started:
   * 16 to 128 characters of base64url.
   */
  app_state: z
    .string()
    .min(16)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  /** The device the app was, from an earlier sign-in, so that it is the same one again, with its queues. */
  device_id: z.string().max(64).optional(),
});

/** What the household sign-on sends the browser back with. */
export const CallbackQuery = z.object({
  /** The sign-on's own one-time code. */
  code: z.string().max(4096).optional(),
  /** Which sign-in this is. */
  state: z.string().max(256).optional(),
  /** Why the sign-on let nobody in, instead of a `code`. */
  error: z.string().max(256).optional(),
});

/** What an app swaps for its token. */
export const TokenBody = z
  .object({
    /** The `code` it was sent back with. It works once, for a minute. */
    code: z.string().min(1).max(256),
    /** The PKCE verifier behind the `code_challenge` it started with. */
    codeVerifier: Pkce,
  })
  .openapi('TokenBody');
export type TokenBody = z.infer<typeof TokenBody>;

/** An app's sign-in. */
export const AppToken = z
  .object({
    /** Sent as `Authorization: Bearer <token>`. It is not shown again. */
    token: z.string(),
    /** The device the app is from now on; send it as `device_id` when signing in again. */
    deviceId: z.string(),
    /**
     * When the token stops working if it is not used until then, in milliseconds since the epoch: 90 days on.
     * Each use puts it off.
     */
    expiresAt: z.number().int(),
  })
  .openapi('AppToken');
export type AppToken = z.infer<typeof AppToken>;

/** A redirect's target; the server answers 302 with it as the Location. */
export const Redirect = z.object({ location: z.string() });
export type Redirect = z.infer<typeof Redirect>;

/** A browser or an app somebody signed in with. Each has a session of its own. */
export const Device = z
  .object({
    id: z.string(),
    kind: ClientKind,
    /**
     * What the app it last signed in with is called, or `Web browser`. Of an app from before the server knew
     * them apart, it is `Android`.
     */
    client: z.string(),
    /** What it is called: a default name, until the person gives another. */
    name: z.string(),
    /** When it first signed in, in milliseconds since the epoch. */
    createdAt: z.number().int(),
    /** When it was last used, in milliseconds since the epoch. */
    lastSeenAt: z.number().int(),
    /** Whether it is the one asking. */
    current: z.boolean(),
  })
  .openapi('Device');
export type Device = z.infer<typeof Device>;

/** The person's devices. */
export const DeviceList = z
  .object({
    /** Every device they have signed in from and not removed. */
    devices: z.array(Device),
  })
  .openapi('DeviceList');
export type DeviceList = z.infer<typeof DeviceList>;

/** One device. */
export const DeviceParams = z.object({
  /** A device's `id`, as `GET /api/devices` lists it. */
  id: z.string().min(1).max(64),
});

/** A device's new name. */
export const RenameDeviceBody = z
  .object({
    /** 1 to 64 characters, without the spaces around them. */
    name: z.string().trim().min(1).max(64),
  })
  .openapi('RenameDeviceBody');
export type RenameDeviceBody = z.infer<typeof RenameDeviceBody>;
