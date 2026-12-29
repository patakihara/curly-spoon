/**
 * Each route declares what it may refuse with (`errors` in schema/src/routes.ts), which is what the OpenAPI document
 * says of it. A refusal is thrown from any depth, so types cannot hold a route to that: this follows each route's
 * handler through all of the server it may reach, and fails on a code found there that the route does not declare, and
 * on one declared that nothing there throws. What the framework around a handler refuses is told by the route's own
 * shape (`impliedErrors`), and is not looked for.
 */
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as schema from '../../schema/src/index.ts';

/** What the code can reach by its types and never does, by route, and why. */
const NEVER = [
  {
    why: 'their own account gone from its service, which is no answer about what was asked',
    codes: ['not_found'],
    routes: [
      'listLists',
      'importList',
      'importSpotifyFile',
      'getFeed',
      'getFeedHome',
      'getArtists',
      'listBookmarks',
      'putYoutubeAccount',
    ],
  },
  {
    why: 'Auralis itself writes In Progress there, by the names a change by hand goes by',
    codes: ['fixed_list'],
    routes: ['listLists', 'getList', 'playList'],
  },
  { why: 'its commands name no person', codes: ['other_person'], routes: ['playList'] },
];

const SERVER = fileURLToPath(new URL('../../server/', import.meta.url));

const config = ts.getParsedCommandLineOfConfigFile(
  `${SERVER}tsconfig.json`,
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: ({ messageText }) => {
      throw new Error(String(messageText));
    },
  },
);
const files = config.fileNames.filter((name) => !name.includes('.test.'));
const program = ts.createProgram(files, config.options);
const checker = program.getTypeChecker();

/** `{ askFor }` names a property and what it holds: the latter's own declarations. */
const held = (declaration) =>
  ts.isShorthandPropertyAssignment(declaration)
    ? (checker.getShorthandAssignmentValueSymbol(declaration)?.declarations ?? [])
    : [declaration];

/** Where what an identifier names is declared: through its import, and in an object it is taken out of. */
function declared(id) {
  const symbol = checker.getSymbolAtLocation(id);
  const own =
    symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return (own?.declarations ?? []).flatMap((declaration) => {
    if (!ts.isBindingElement(declaration) || !ts.isObjectBindingPattern(declaration.parent))
      return held(declaration);
    const { name, propertyName, parent } = declaration;
    const taken = checker.getTypeAtLocation(parent).getProperty((propertyName ?? name).getText());
    return (taken?.declarations ?? []).flatMap(held);
  });
}

/** The code that runs, or may, where `declaration` is named. */
function codeOf(declaration) {
  if (ts.isFunctionLike(declaration)) return declaration.body ? [declaration] : [];
  if (ts.isClassDeclaration(declaration))
    return declaration.members.filter(
      (member) => ts.isConstructorDeclaration(member) || ts.isPropertyDeclaration(member),
    );
  return declaration.initializer ? [declaration.initializer] : [];
}

const read = new Map();

/** The codes `node` itself refuses with, and the code it names. */
function reads(node) {
  const known = read.get(node);
  if (known !== undefined) return known;
  const found = { codes: new Set(), next: new Set() };
  read.set(node, found);
  const visit = (at) => {
    if (ts.isNewExpression(at) && at.expression.getText() === 'Refusal') {
      const type = checker.getTypeAtLocation(at.arguments[0]);
      for (const one of type.isUnion() ? type.types : [type]) found.codes.add(one.value);
    }
    if (ts.isIdentifier(at)) {
      for (const declaration of declared(at)) {
        const isOurs = declaration.getSourceFile().fileName.startsWith(`${SERVER}src/`);
        if (isOurs && declaration !== at.parent)
          codeOf(declaration).forEach((c) => found.next.add(c));
      }
    }
    ts.forEachChild(at, visit);
  };
  visit(node);
  return found;
}

/** Every code a handler can come to. */
function refusedBy(handler) {
  const seen = new Set([handler]);
  const codes = new Set();
  for (const node of seen) {
    const { codes: own, next } = reads(node);
    own.forEach((code) => codes.add(code));
    next.forEach((one) => seen.add(one));
  }
  return codes;
}

const errors = [];
const served = new Set();

function check(route, handler) {
  served.add(route);
  const { operationId } = route;
  const implied = new Set(schema.IMPLIED_ERRORS);
  const never = NEVER.filter(({ routes }) => routes.includes(operationId)).flatMap((n) => n.codes);
  const thrown = [...refusedBy(handler)].filter((code) => !implied.has(code));
  for (const code of thrown)
    if (!route.errors.includes(code) && !never.includes(code))
      errors.push(`${operationId} may refuse with ${code}, and does not declare it.`);
  for (const code of [...route.errors, ...never])
    if (!thrown.includes(code)) errors.push(`${operationId} never refuses with ${code}.`);
}

for (const file of program.getSourceFiles()) {
  if (!file.fileName.startsWith(`${SERVER}src/`)) continue;
  ts.forEachChild(file, function visit(node) {
    if (ts.isCallExpression(node) && /^serve(?:Stream)?$/.test(node.expression.getText())) {
      const [, route, handler] = node.arguments;
      check(schema[declared(route)[0].name.text], handler);
    }
    ts.forEachChild(node, visit);
  });
}
for (const route of schema.routes)
  if (!served.has(route)) errors.push(`${route.operationId} is declared and not served.`);
for (const route of served)
  if (!schema.routes.includes(route))
    errors.push(`${route.operationId} is served and not in \`routes\`, so the document lacks it.`);

for (const error of errors) console.error(error);
console.log(`refusals: ${served.size} routes, ${errors.length} error(s)`);
process.exitCode = errors.length > 0 ? 1 : 0;
