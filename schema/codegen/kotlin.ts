/**
 * OpenAPI 3.1 components to kotlinx.serialization data classes, a union told apart by `type` to a
 * sealed interface its choices implement. Refuses what it cannot map.
 */

interface SchemaObject {
  $ref?: string;
  description?: string;
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  items?: SchemaObject;
  properties?: Record<string, SchemaObject>;
  required?: string[];
  allOf?: SchemaObject[];
  anyOf?: SchemaObject[];
  oneOf?: SchemaObject[];
  const?: unknown;
  discriminator?: { propertyName: string };
}

export interface OpenApiDocument {
  components?: { schemas?: Record<string, SchemaObject> };
}

export const KOTLIN_KEYWORDS = new Set([
  'as',
  'break',
  'class',
  'continue',
  'do',
  'else',
  'false',
  'for',
  'fun',
  'if',
  'in',
  'interface',
  'is',
  'null',
  'object',
  'package',
  'return',
  'super',
  'this',
  'throw',
  'true',
  'try',
  'typealias',
  'typeof',
  'val',
  'var',
  'when',
  'while',
]);
const PROPERTY_NAME = /^[a-z][A-Za-z0-9]*$/;
const TYPE_NAME = /^[A-Z][A-Za-z0-9]*$/;

/** A companion that only says "or null", as zod emits beside a `$ref` for `.nullable()`. */
function isNullCompanion(schema: SchemaObject): boolean {
  if (Object.keys(schema).some((key) => key !== 'type')) return false;
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  return types.includes('null') && types.filter((t) => t !== 'null').length <= 1;
}

/** The `$ref` of a composition that is exactly one reference plus a null type, else undefined. */
function nullableRef(schema: SchemaObject): SchemaObject | undefined {
  const keys = Object.keys(schema).filter((key) => key !== 'description');
  if (keys.length !== 1) return undefined;
  const parts = schema.allOf ?? schema.anyOf ?? schema.oneOf;
  if (parts === undefined || parts.length !== 2) return undefined;
  const refs = parts.filter((part) => part.$ref !== undefined && Object.keys(part).length === 1);
  const nulls = parts.filter(isNullCompanion);
  return refs.length === 1 && nulls.length === 1 ? refs[0] : undefined;
}

const pascal = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function enumConstant(value: string, where: string): string {
  const name = value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  if (name === '')
    throw new Error(`${where}: enum value ${JSON.stringify(value)} has no usable name`);
  return /^[0-9]/.test(name) ? `_${name}` : name;
}

function enumClass(name: string, values: unknown[], where: string): string {
  const seen = new Set<string>();
  const lines = values.map((value) => {
    if (typeof value !== 'string') throw new Error(`${where}: only string enums are supported`);
    const constant = enumConstant(value, where);
    if (seen.has(constant)) throw new Error(`${where}: two enum values map to ${constant}`);
    seen.add(constant);
    return `    @SerialName(${JSON.stringify(value)})\n    ${constant},`;
  });
  return `@Serializable\nenum class ${name} {\n${lines.join('\n')}\n}\n`;
}

/** The property kotlinx.serialization tells a sealed type's classes apart by, as it comes. */
const DISCRIMINATOR = 'type';

const componentName = (ref: string) => ref.replace(/^#\/components\/schemas\//, '');

/** A class of a sealed interface: the interface, and the `type` that names the class. */
interface Member {
  union: string;
  type: string;
}

/**
 * Each component that is one choice of a union told apart by `type`, by name. A choice is an object
 * component of that union alone, whose `type` is one string.
 */
function unionMembers(schemas: Record<string, SchemaObject>): Map<string, Member> {
  const members = new Map<string, Member>();
  for (const [union, { oneOf, discriminator }] of Object.entries(schemas)) {
    if (oneOf === undefined || discriminator === undefined) continue;
    if (discriminator.propertyName !== DISCRIMINATOR)
      throw new Error(`${union}: a union is told apart by ${DISCRIMINATOR} only`);
    for (const { $ref } of oneOf) {
      const name = componentName($ref ?? '');
      const property = schemas[name]?.properties?.[DISCRIMINATOR];
      const types = property?.const === undefined ? property?.enum : [property.const];
      const [type] = types ?? [];
      if (types?.length !== 1 || typeof type !== 'string')
        throw new Error(`${union}: each choice is a component with one ${DISCRIMINATOR}`);
      if (members.has(name)) throw new Error(`${name}: a choice of one union only`);
      members.set(name, { union, type });
    }
  }
  return members;
}

export function generateKotlin(doc: OpenApiDocument, packageName: string): string {
  const schemas = doc.components?.schemas ?? {};
  const members = unionMembers(schemas);
  const blocks: string[] = [];
  const classNames = new Set(Object.keys(schemas));
  let usesSerialName = false;

  /**
   * The Kotlin type for one schema; an inline enum becomes the class `<Owner><Property>`, which
   * must not already name a component or another inline enum.
   */
  function typeOf(
    schema: SchemaObject,
    owner: string,
    where: string,
  ): { type: string; nullable: boolean } {
    const ref = nullableRef(schema);
    if (ref !== undefined) return { type: typeOf(ref, owner, where).type, nullable: true };
    if (schema.$ref !== undefined) {
      const name = componentName(schema.$ref);
      if (name === schema.$ref || !(name in schemas)) {
        throw new Error(`${where}: unresolvable $ref ${schema.$ref}`);
      }
      return { type: name, nullable: false };
    }
    const types = Array.isArray(schema.type)
      ? schema.type
      : schema.type === undefined
        ? []
        : [schema.type];
    const nonNull = types.filter((t) => t !== 'null');
    const nullable = nonNull.length !== types.length;
    if (nonNull.length !== 1)
      throw new Error(`${where}: unsupported type ${JSON.stringify(schema.type)}`);
    const [type] = nonNull;
    if (schema.enum !== undefined) {
      if (type !== 'string') throw new Error(`${where}: only string enums are supported`);
      if (classNames.has(owner)) {
        throw new Error(`${where}: the inline enum's class name ${owner} is already taken`);
      }
      classNames.add(owner);
      blocks.push(enumClass(owner, schema.enum, where));
      usesSerialName = true;
      return { type: owner, nullable };
    }
    switch (type) {
      case 'string':
        return { type: 'String', nullable };
      case 'boolean':
        return { type: 'Boolean', nullable };
      case 'number':
        return { type: 'Double', nullable };
      case 'integer':
        return { type: schema.format === 'int32' ? 'Int' : 'Long', nullable };
      case 'array': {
        if (schema.items === undefined) throw new Error(`${where}: array without items`);
        const item = typeOf(schema.items, `${owner}Item`, `${where}[]`);
        return { type: `List<${item.type}${item.nullable ? '?' : ''}>`, nullable };
      }
      default:
        throw new Error(`${where}: unsupported type ${JSON.stringify(schema.type)}`);
    }
  }

  for (const name of Object.keys(schemas).sort()) {
    const schema = schemas[name]!;
    if (!TYPE_NAME.test(name)) throw new Error(`${name}: not a Kotlin type name`);
    if (schema.const !== undefined) {
      if (typeof schema.const !== 'string')
        throw new Error(`${name}: only string constants are supported`);
      blocks.push(`const val ${enumConstant(name, name)} = ${JSON.stringify(schema.const)}\n`);
      continue;
    }
    if (schema.enum !== undefined) {
      if (schema.type !== 'string') throw new Error(`${name}: only string enums are supported`);
      blocks.push(enumClass(name, schema.enum, name));
      usesSerialName = true;
      continue;
    }
    if (schema.oneOf !== undefined && schema.discriminator !== undefined) {
      blocks.push(`@Serializable\nsealed interface ${name}\n`);
      continue;
    }
    if (schema.type !== 'object' || schema.properties === undefined) {
      throw new Error(`${name}: only objects with properties and string enums are supported`);
    }
    const required = new Set(schema.required ?? []);
    const at = blocks.length;
    const member = members.get(name);
    // kotlinx.serialization writes a choice's `type` itself, from its serial name.
    const own = Object.entries(schema.properties).filter(
      ([prop]) => member === undefined || prop !== DISCRIMINATOR,
    );
    const props = own.map(([prop, propSchema]) => {
      const where = `${name}.${prop}`;
      if (!PROPERTY_NAME.test(prop) || KOTLIN_KEYWORDS.has(prop)) {
        throw new Error(`${where}: not a Kotlin property name`);
      }
      const { type, nullable } = typeOf(propSchema, `${name}${pascal(prop)}`, where);
      if (!required.has(prop)) return `    val ${prop}: ${type}? = null,`;
      return `    val ${prop}: ${type}${nullable ? '?' : ''},`;
    });
    // The class goes before any inline enums its properties just emitted.
    const serial = member === undefined ? '' : `@SerialName(${JSON.stringify(member.type)})\n`;
    const implemented = member === undefined ? '' : ` : ${member.union}`;
    if (member !== undefined) usesSerialName = true;
    blocks.splice(
      at,
      0,
      `@Serializable\n${serial}data class ${name}(\n${props.join('\n')}\n)${implemented}\n`,
    );
  }

  const imports = [
    ...(usesSerialName ? ['import kotlinx.serialization.SerialName'] : []),
    'import kotlinx.serialization.Serializable',
  ];
  return [
    '// Generated by `pnpm gen` from schema/src. Do not edit.',
    `package ${packageName}`,
    '',
    imports.join('\n'),
    '',
    blocks.join('\n'),
  ].join('\n');
}
