import { z } from './zod.js';

/** A full commit id, as `git rev-parse HEAD` prints it. */
export const CommitId = z.string().regex(/^[0-9a-f]{40}$/, 'a full 40-character commit id');

export const Version = z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/, 'a release, such as 0.22.0');

/**
 * What GET /api/health answers while the server is up. Routes and fields are only ever added, so a client that
 * knows since which `version` a thing is there knows whether this server has it; a route the server does not
 * have answers 404 `no_such_route`.
 */
export const HealthResponse = z
  .object({
    status: z.literal('ok'),
    /** The commit the running image was built from; null for a server not built into an image. */
    commit: CommitId.nullable(),
    /** The release the image is; left out on one that is none, such as each build of `main`. */
    version: Version.optional(),
    /**
     * Whether the server has a household sign-on: with one, a signed-out visitor goes to sign in;
     * with none, nobody can sign in, and the web app draws the canvas's placeholders.
     */
    signOn: z.boolean(),
    /** True while the library index holds other numbers of albums or songs than its source; else left out. */
    libraryDiffers: z.boolean().optional(),
    /** Whether an `add` of a radio may name an episode or a show (`AddedOf`); left out where only a song can be. */
    episodeRadio: z.boolean().optional(),
  })
  .openapi('HealthResponse');

export type HealthResponse = z.infer<typeof HealthResponse>;
