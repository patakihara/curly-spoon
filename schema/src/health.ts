import { z } from './zod.js';

/** A full commit id, as `git rev-parse HEAD` prints it. */
export const CommitId = z.string().regex(/^[0-9a-f]{40}$/, 'a full 40-character commit id');

export const Version = z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/, 'a release, such as 0.22.0');

/** The server that answers: which one it is, and what it has. */
export const HealthResponse = z
  .object({
    /** Always `ok`: a server that is not up does not answer. */
    status: z.literal('ok'),
    /** The commit the server was built from; null for one that was not built into an image. */
    commit: CommitId.nullable(),
    /**
     * The release the server is, such as `0.22.0`; left out on one that is none, such as each build of `main`.
     * A client that knows since which version a thing is there knows whether this server has it.
     */
    version: Version.optional(),
    /** Whether the server has a household sign-on. Without one nobody can sign in. */
    signOn: z.boolean(),
    /**
     * True while the library index holds other numbers of albums or songs than Jellyfin does; else left out.
     */
    libraryDiffers: z.boolean().optional(),
    /**
     * True where an `add` may start the radio of an episode or a podcast (`AddedOf`); left out where only a song
     * has one.
     */
    episodeRadio: z.boolean().optional(),
  })
  .openapi('HealthResponse');

export type HealthResponse = z.infer<typeof HealthResponse>;
