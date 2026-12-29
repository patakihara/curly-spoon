/**
 * Refuses a document someone could not write a client from: a route with no summary, a component with no description, a
 * field or parameter with none, or one that may be null and does not say when.
 */

/** Fields whose name says all there is to say, wherever they are. */
const SELF_EVIDENT = new Set(['id', 'kind', 'name', 'ok', 'ref', 'title', 'type']);

interface Schema {
  $ref?: string;
  description?: string;
  type?: string | string[];
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
}

interface Operation {
  operationId?: string;
  summary?: string;
  parameters?: { name: string; description?: string }[];
}

const mayBeNull = ({ type, anyOf }: Schema): boolean =>
  type === 'null' ||
  (Array.isArray(type) && type.includes('null')) ||
  (anyOf ?? []).some(mayBeNull);

/** What a field lacks. One that is another component whole is described there. */
function lacks(name: string, schema: Schema): string | undefined {
  if (mayBeNull(schema) && !/\bnull\b/i.test(schema.description ?? '')) return 'when it is null';
  const isSaid = schema.description !== undefined || schema.$ref !== undefined;
  return isSaid || SELF_EVIDENT.has(name) ? undefined : 'a description';
}

export function assertDescribed(doc: {
  paths?: Record<string, object>;
  components?: { schemas?: Record<string, object> };
}): void {
  const missing: string[] = [];
  for (const operation of Object.values(doc.paths ?? {}).flatMap((path) => Object.values(path))) {
    const { operationId, summary, parameters = [] } = operation as Operation;
    if (!summary) missing.push(`${operationId}: a summary`);
    for (const { name, description } of parameters)
      if (!description) missing.push(`${operationId}, ${name}: a description`);
  }
  for (const [name, schema] of Object.entries(doc.components?.schemas ?? {})) {
    const { description, properties = {} } = schema as Schema;
    if (!description) missing.push(`${name}: a description`);
    for (const [field, one] of Object.entries(properties)) {
      const lack = lacks(field, one);
      if (lack !== undefined) missing.push(`${name}.${field}: ${lack}`);
    }
  }
  if (missing.length > 0) throw new Error(`The document lacks\n  ${missing.join('\n  ')}`);
}
