import { ErrorResponse, HealthResponse } from '@auralis/schema';
import createClient, { type Client } from 'openapi-fetch';
import { type paths } from '../generated/api/schema';

export type ApiClient = Client<paths>;

/** The typed API client. Same origin by default; tests inject `fetch` and a base URL. */
export function createApiClient(
  options: { baseUrl?: string; fetch?: (request: Request) => Promise<Response> } = {},
): ApiClient {
  return createClient<paths>({ baseUrl: options.baseUrl ?? '', fetch: options.fetch });
}

/** Statuses a proxy answers with in the server's place, as well as the server's own. */
const GATEWAY: ReadonlySet<number> = new Set([502, 503, 504]);

/**
 * Whether the server itself answered. A request that failed got no answer (null), and nor did one a
 * proxy answered because the server behind it is down: the server's own errors say what is wrong.
 */
export const reached = <A extends { response: Response; error?: unknown }>(
  answered: A | null,
): answered is A =>
  answered !== null &&
  !(GATEWAY.has(answered.response.status) && !ErrorResponse.safeParse(answered.error).success);

/** The server's health answer; throws on a failed request or an answer that does not parse. */
export async function fetchHealth(client: ApiClient): Promise<HealthResponse> {
  const { data, response } = await client.GET('/api/health');
  if (data === undefined) throw new Error(`GET /api/health answered ${response.status}`);
  return HealthResponse.parse(data);
}
