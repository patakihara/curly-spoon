/**
 * What the comments of schema/src say, for the document: a `/** … *\/` on a schema describes it, and one on a field
 * the field. That is the one place either is explained; what only this repo's own readers need is a `//` comment
 * there. A field with no comment of its own has that of the unnamed schema it is made with (`Fraction`, `ArtUrl`),
 * and one spread in from another schema has what it has there.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export type Fields = ReadonlyMap<string, string>;

export interface Comments {
  /** By a component's name: what it is, and its fields. */
  components: ReadonlyMap<string, { text: string | undefined; fields: Fields }>;
  /** By a route's `operationId`: what its path and query parameters are. */
  parameters: ReadonlyMap<string, Fields>;
}

interface Const {
  file: string;
  text: string | undefined;
  value: ts.Expression;
}

/** A comment's own words, each paragraph on one line; the lines of a list or a table stay lines. */
function wordsOf(node: ts.Node, source: ts.SourceFile): string | undefined {
  const range = ts
    .getLeadingCommentRanges(source.text, node.getFullStart())
    ?.findLast(({ pos }) => source.text.startsWith('/**', pos));
  if (range === undefined) return undefined;
  return source.text
    .slice(range.pos + 3, range.end - 2)
    .split('\n')
    .map((line) => line.replace(/^\s*\* ?/, '').trimEnd())
    .join('\n')
    .trim()
    .replace(/(?<!\n)\n(?!\n|\||- )/g, ' ')
    .replace(/ {2,}/g, ' ');
}

/** The call a chain of them begins with: `z.object({ … })` of `z.object({ … }).openapi('Name')`. */
function* chain(value: ts.Expression): Generator<ts.Expression> {
  yield value;
  if (ts.isCallExpression(value)) yield* chain(value.expression);
  else if (ts.isPropertyAccessExpression(value)) yield* chain(value.expression);
  else if (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))
    yield* chain(value.expression);
}

const isCallOf = (node: ts.Expression, method: string): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  node.expression.name.text === method;

/** The name `.openapi('Name')` gives, if it is given one. */
function componentName(value: ts.Expression): string | undefined {
  const [name] = [...chain(value)].find((call) => isCallOf(call, 'openapi'))?.arguments ?? [];
  return name !== undefined && ts.isStringLiteral(name) ? name.text : undefined;
}

/** The object a schema is made of, or a plain object of fields other schemas spread. */
function objectOf(value: ts.Expression): ts.ObjectLiteralExpression | undefined {
  for (const node of chain(value)) {
    if (ts.isObjectLiteralExpression(node)) return node;
    const [fields] = isCallOf(node, 'object') ? node.arguments : [];
    if (fields !== undefined && ts.isObjectLiteralExpression(fields)) return fields;
  }
  return undefined;
}

export function readComments(src: string): Comments {
  const consts = new Map<string, Const[]>();
  for (const file of readdirSync(src).filter((name) => name.endsWith('.ts'))) {
    const text = readFileSync(join(src, file), 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const statement of source.statements.filter(ts.isVariableStatement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (!ts.isIdentifier(name) || initializer === undefined) continue;
        const one = { file, text: wordsOf(statement, source), value: initializer };
        consts.set(name.text, [...(consts.get(name.text) ?? []), one]);
      }
    }
  }

  /** The constant `node` is made with, as `file` names it: its own, or the one it imports. */
  const madeWith = (node: ts.Expression, file: string): Const | undefined => {
    const root = [...chain(node)].at(-1)!;
    const all = ts.isIdentifier(root) ? (consts.get(root.text) ?? []) : [];
    const own = all.find((one) => one.file === file);
    if (own === undefined && all.length > 1)
      throw new Error(`${file}: ${root.getText()} is a constant of more than one file`);
    return own ?? all[0];
  };

  const fieldsOf = ({ value, file }: Const): Map<string, string> => {
    const fields = new Map<string, string>();
    for (const property of objectOf(value)?.properties ?? []) {
      if (ts.isSpreadAssignment(property)) {
        const from = madeWith(property.expression, file);
        if (from !== undefined) for (const [name, text] of fieldsOf(from)) fields.set(name, text);
      } else if (ts.isPropertyAssignment(property)) {
        const made = madeWith(property.initializer, file);
        const shared = made && componentName(made.value) === undefined ? made.text : undefined;
        const text = wordsOf(property, property.getSourceFile()) ?? shared;
        const name = property.name.getText();
        if (text === undefined) fields.delete(name);
        else fields.set(name, text);
      }
    }
    return fields;
  };

  const components = new Map<string, { text: string | undefined; fields: Fields }>();
  const parameters = new Map<string, Fields>();
  for (const one of [...consts.values()].flat()) {
    const name = componentName(one.value);
    if (name !== undefined) components.set(name, { text: one.text, fields: fieldsOf(one) });
    const said = new Map(
      (objectOf(one.value)?.properties ?? []).flatMap((property) =>
        ts.isPropertyAssignment(property)
          ? [[property.name.getText(), property.initializer] as const]
          : [],
      ),
    );
    const id = said.get('operationId');
    if (id === undefined || !ts.isStringLiteral(id)) continue;
    const asked = [said.get('params'), said.get('query')].flatMap((schema) => {
      const made = schema && madeWith(schema, one.file);
      return made === undefined ? [] : [...fieldsOf(made)];
    });
    parameters.set(id.text, new Map(asked));
  }
  return { components, parameters };
}
