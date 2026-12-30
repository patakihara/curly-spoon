// Generated from errorState.json by design/build.js — edit the .json, not this file.
import type { EmptyStateProps, EmptyStateVisuals } from '../emptyState/emptyState';

/** A failed load: a short message, plus retry when the error is retryable.
 *  Extends emptyState. */
export interface ErrorStateProps extends EmptyStateProps {
  text: string;
}

/** Its sizes and colours. */
export interface ErrorStateVisuals extends EmptyStateVisuals {
}
