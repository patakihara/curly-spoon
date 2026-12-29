import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type ResponseConfig,
} from '@asteasolutions/zod-to-openapi';
import type { z } from 'zod';
import { SESSION_COOKIE } from '../src/auth.js';
import { type ErrorCode, ERRORS } from '../src/errors.js';
import { refusalsOf, type Route } from '../src/routes.js';
import type { Comments, Fields } from './comments.js';

const SESSION_SCHEME = 'session';
const BEARER_SCHEME = 'bearer';

const isZod = (value: unknown): value is z.ZodTypeAny =>
  typeof value === 'object' && value !== null && '_def' in value && 'safeParse' in value;

/** The schemas a schema holds: an object's fields, an array's items, what a wrapper wraps. */
function children(schema: z.ZodTypeAny): z.ZodTypeAny[] {
  const def = schema._def as Record<string, unknown>;
  const shape = typeof def.shape === 'function' ? Object.values((def.shape as () => object)()) : [];
  const options = Array.isArray(def.options) ? def.options : [];
  const items = Array.isArray(def.items) ? def.items : [];
  return [
    ...shape,
    ...options,
    ...items,
    def.type,
    def.innerType,
    def.schema,
    def.left,
    def.right,
    def.keyType,
    def.valueType,
  ].filter(isZod);
}

const refIdOf = (schema: z.ZodTypeAny): string | undefined =>
  (schema._def as { openapi?: { _internal?: { refId?: string } } }).openapi?._internal?.refId;

/**
 * The named schemas `schema` reaches as `.nullable()`, by name, each after any such schema it
 * holds. zod-to-openapi 7 makes a component nullable when the first place it meets it is
 * `.nullable()` (and then drops the null where it was asked for); registering these before
 * anything that holds them keeps every component as it is written.
 */
function nullableNamed(
  schema: z.ZodTypeAny,
  found: Map<string, z.ZodTypeAny>,
  seen = new Set<z.ZodTypeAny>(),
) {
  if (seen.has(schema)) return;
  seen.add(schema);
  for (const child of children(schema)) nullableNamed(child, found, seen);
  const def = schema._def as { typeName?: string; innerType?: z.ZodTypeAny };
  const inner = def.typeName === 'ZodNullable' ? def.innerType : undefined;
  const refId = inner === undefined ? undefined : refIdOf(inner);
  if (inner !== undefined && refId !== undefined && !found.has(refId)) found.set(refId, inner);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A schema that lets null through: of type null among others, or null as one of its options. */
function allowsNull(schema: unknown): boolean {
  if (!isObject(schema)) return false;
  const { type, anyOf, oneOf } = schema;
  if (type === 'null' || (Array.isArray(type) && type.includes('null'))) return true;
  return [anyOf, oneOf].some((parts) => Array.isArray(parts) && parts.some(allowsNull));
}

/** `{ $ref }` alone. */
const isRef = (value: unknown) =>
  isObject(value) && Object.keys(value).length === 1 && typeof value.$ref === 'string';

/**
 * zod-to-openapi 7 writes a named schema reached as `.nullable()` as `allOf: [{ $ref }, companion]`,
 * the companion repeating the schema's type or options with null added, and holding whatever else
 * was said there (a description, a default). Null never passes it: `allOf` needs both, and the
 * component itself is not null. Each, anywhere in `node`, becomes
 * `anyOf: [{ $ref }, { type: 'null' }]` in the key's own place, with what else the companion said
 * beside it.
 */
function letNullThrough(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(letNullThrough);
  if (!isObject(node)) return node;
  return Object.fromEntries(
    Object.entries(node).flatMap(([key, value]) => {
      const [ref, companion] = Array.isArray(value) ? value : [];
      const nullableRef =
        key === 'allOf' &&
        Array.isArray(value) &&
        value.length === 2 &&
        isRef(ref) &&
        isObject(companion) &&
        allowsNull(companion);
      if (!nullableRef) return [[key, letNullThrough(value)]];
      const { type: _type, anyOf: _anyOf, oneOf: _oneOf, ...said } = companion;
      return [['anyOf', [ref, { type: 'null' }]], ...Object.entries(said)];
    }),
  );
}

const meaning = (code: ErrorCode) => `\`${code}\`: ${ERRORS[code].means}`;

/** What a route may be refused with, by status, each with its codes and what they mean. */
function refusals(route: Route, error: z.ZodTypeAny) {
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of refusalsOf(route)) {
    const { status } = ERRORS[code];
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  const content = { 'application/json': { schema: error } };
  const said = [...byStatus].map(([status, codes]) => {
    const [only, ...more] = codes.map(meaning);
    const description =
      more.length === 0 ? only! : [only, ...more].map((one) => `- ${one}`).join('\n');
    return [status, { description, content }] as const;
  });
  const others = 'Any other failure, such as 500 `internal`: a status and a code not listed here.';
  return { ...Object.fromEntries(said), default: { description: others, content } };
}

/** What a route answers when it does what was asked. */
function successes({
  redirect,
  stream,
  response,
  responseDescription: description,
}: Route): Record<number, ResponseConfig> {
  if (redirect) {
    const headers = { Location: { schema: { type: 'string' as const } } };
    return { 302: { description, headers } };
  }
  const type = stream === undefined ? 'application/json' : `${stream}/*`;
  const content = { [type]: { schema: response } };
  const whole = { 200: { description, content } };
  if (stream !== 'audio') return whole;
  return { ...whole, 206: { description: 'The range the request asked for.', content } };
}

/** Puts what each field means on it, beside whatever else is said of it. */
function describe(fields: Fields, properties: Record<string, { description?: string }>) {
  for (const [name, property] of Object.entries(properties)) {
    const text = fields.get(name);
    if (text !== undefined) property.description = text;
  }
}

interface Said {
  /** What the API is and how a client goes about it: `info.description`. */
  guide: string;
  comments: Comments;
  /** Refused with, as `{ error }`. */
  error: z.ZodTypeAny;
  /** Each a component whether or not a route has it. */
  named: Readonly<Record<string, z.ZodTypeAny>>;
  /** One literal value each, which both clients name, marked `const`. */
  constants: Readonly<Record<string, z.ZodTypeAny>>;
}

type Document = ReturnType<OpenApiGeneratorV31['generateDocument']>;

/**
 * The OpenAPI 3.1 document for these routes; every `.openapi('Name')` schema becomes a component. A named
 * schema reached as `.nullable()` is that schema or null.
 * A route that is not public asks for the session cookie or an app's bearer token. A streamed audio one answers
 * audio, and 206 to a range; a streamed image one answers the image whole; both answer HEAD with the same
 * answers and no body. What each refuses with is `refusalsOf` it.
 */
export function buildOpenApiDocument(
  routes: readonly Route[],
  { guide, comments, error, named, constants }: Said,
): Document {
  const registry = new OpenAPIRegistry();
  for (const [name, schema] of Object.entries({ ...constants, ...named }))
    registry.register(name, schema);
  const components = new Map<string, z.ZodTypeAny>();
  for (const route of routes) {
    for (const schema of [route.params, route.query, route.body, route.response]) {
      if (schema !== undefined) nullableNamed(schema, components);
    }
  }
  for (const [name, schema] of components) {
    if (!(name in constants)) registry.register(name, schema);
  }
  registry.registerComponent('securitySchemes', SESSION_SCHEME, {
    type: 'apiKey',
    in: 'cookie',
    name: SESSION_COOKIE,
    description: 'A browser’s, set as it signs in.',
  });
  registry.registerComponent('securitySchemes', BEARER_SCHEME, {
    type: 'http',
    scheme: 'bearer',
    description: 'An app’s, from `POST /api/auth/token`.',
  });
  const security: Record<string, string[]>[] = [{ [SESSION_SCHEME]: [] }, { [BEARER_SCHEME]: [] }];
  for (const route of routes) {
    const { params, query, body } = route;
    const request = {
      ...(params && { params }),
      ...(query && { query }),
      ...(body && {
        body: {
          content: { 'application/json': { schema: body } },
          required: !body.isOptional(),
        },
      }),
    };
    const responses = { ...successes(route), ...refusals(route, error) };
    const operation = {
      path: route.path,
      summary: route.summary,
      ...(route.description && { description: route.description }),
      ...(Object.keys(request).length === 0 ? {} : { request }),
      ...(route.access === 'public' ? {} : { security }),
    };
    registry.registerPath({
      ...operation,
      method: route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete',
      operationId: route.operationId,
      responses,
    });
    if (route.stream) {
      registry.registerPath({
        ...operation,
        method: 'head',
        operationId: `${route.operationId}Head`,
        responses: Object.fromEntries(
          Object.entries(responses).map(([status, { description }]) => [status, { description }]),
        ),
      });
    }
  }
  const doc = letNullThrough(
    new OpenApiGeneratorV31(registry.definitions).generateDocument({
      openapi: '3.1.0',
      info: { title: 'Auralis API', version: '0.0.0', description: guide },
    }),
  ) as Document;
  for (const [name, schema] of Object.entries(doc.components?.schemas ?? {})) {
    const { text, fields } = comments.components.get(name) ?? {};
    if (text !== undefined) schema.description = text;
    if (fields !== undefined && 'properties' in schema) describe(fields, schema.properties ?? {});
  }
  for (const path of Object.values(doc.paths ?? {})) {
    for (const { operationId, parameters } of Object.values(path)) {
      const fields = comments.parameters.get(operationId.replace(/Head$/, ''));
      const byName = (parameters ?? []).map((one: { name: string }) => [one.name, one]);
      if (fields !== undefined) describe(fields, Object.fromEntries(byName));
    }
  }
  const codes = doc.components!.schemas!.ErrorCode!;
  codes.description += `\n\n${Object.entries(ERRORS)
    .map(([code, { status }]) => `- ${status} ${meaning(code as ErrorCode)}`)
    .join('\n')}`;
  for (const name of Object.keys(constants)) {
    const schema = doc.components?.schemas?.[name];
    if (!schema || !('enum' in schema) || schema.enum?.length !== 1) {
      throw new Error(`${name}: a constant is one literal value`);
    }
    schema.const = schema.enum[0];
  }
  return doc;
}
