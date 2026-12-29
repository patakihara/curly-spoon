/** An account as an upstream lists it, for `upstream/mapping.ts` to find a person's own among them. */
export interface UpstreamCandidate {
  id: string;
  username: string;
  /** Audiobookshelf's root account, for which the provisioning key cannot mint. */
  root?: boolean;
  /** Switched off upstream: never linked, and it still stops an account being created. */
  disabled?: boolean;
}
