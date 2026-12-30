/**
 * A canvas page, `design/app/pages/<id>.page.jsx`: one default-exported function returning Sonora
 * components with literal props, `data` paths and, for a prop that takes an element, one Sonora
 * element (a slot, `back={<BackLayer …/>}`), plus `<Each of as>` and `<When state>`. A handler
 * prop may open another page, `onClick={<Open page="album" ref={release.ref} />}` (or `page={item.page}`, each
 * item naming its own): the page's id
 * in nav.json and each of its route's parameters bound to a data path; or request an item,
 * `onRequest={<Request ref={book.ref} />}`, its ref bound the same way; or play one on the queue it
 * names, `onPlay={<Play ref={episode.ref} queue="spoken" />}` (or `queue={item.queue}`, each item
 * naming its own), `next` for Play next, `source` for a list played on its own; or start signing
 * in, `onClick={<SignIn />}`; or hold the search query a field types and submits,
 * `onChange={<Query />}`; or do a menu's chosen verb to the item its ref binds,
 * `onSelect={<Choose ref={data.ref} />}`, a `ButtonGroup`'s on its `onChange`; or do a request's verb to the request its ref binds,
 * `onClick={<Act ref={request.id} verb={request.verb} />}`; or set a setting from a switch,
 * `onChange={<Toggle setting="showEveryonesLibrary" />}`; or import the Spotify playlist a link names,
 * `onClick={<Import from={playlist.from} />}`; or follow or unfollow the podcast its ref binds, from a
 * subscribe control, `onChange={<Follow ref={data.ref} />}`. An Open may also bind any of its route's query names,
 * `<Open page="search" q={s.query} />`. It is read into a page
 * tree, never run, so both platforms can generate from the same file: the web as a navigation to
 * the route, Android as one to the nav graph's destination with the same arguments.
 */
import { parse } from '@babel/parser';
import type * as t from '@babel/types';
import { componentName } from './nav.js';

export type PropValue =
  | { kind: 'literal'; value: string | number | boolean | null }
  | { kind: 'binding'; path: string[] }
  /** One Sonora element given to a prop that takes an element: `back={<BackLayer />}`. */
  | { kind: 'slot'; tree: PageTree }
  /**
   * A handler that opens a page of nav.json, each route parameter bound to a data path. The page
   * is its id, or `{ path }`, bound to the item's data, for a list of items of several kinds.
   */
  | { kind: 'open'; page: string | { path: string[] }; params: Record<string, string[]> }
  /** A handler that requests the item its `ref` binds, such as a book you don't own. */
  | { kind: 'request'; params: Record<string, string[]> }
  /**
   * A handler that plays the item its `ref` binds, now or next, on the spoken or the music queue,
   * or `{ path }`, the queue each item's data names; `source` plays a list as its own source,
   * leaving the queue as it is (docs/plan/04-play.md).
   */
  | {
      kind: 'play';
      queue: Queue | { path: string[] };
      next: boolean;
      source: boolean;
      params: Record<string, string[]>;
    }
  /** A handler that starts signing in through the household sign-on: the app's own sign-in. */
  | { kind: 'signIn' }
  /** A field's handler holding the search query: what it types, on `onChange`, and submits. */
  | { kind: 'query' }
  /** A control's handler asking again for what the page failed to load. */
  | { kind: 'retry' }
  /** A control's handler importing the outside playlist its `from` binds, a Spotify link. */
  | { kind: 'import'; params: Record<string, string[]> }
  /** A subscribe control's handler following or unfollowing the podcast its `ref` binds. */
  | { kind: 'follow'; params: Record<string, string[]> }
  /** A menu's handler doing its chosen verb, by its key, to the item its `ref` binds. */
  | { kind: 'choose'; params: Record<string, string[]> }
  /**
   * A handler doing a request's verb to the request its `ref` binds; the verb is one of `ACT_VERBS`,
   * or `{ path }`, the one each item's data names. `candidate` binds the release chosen.
   */
  | { kind: 'act'; verb: ActVerb | { path: string[] }; params: Record<string, string[]> }
  /** A switch's handler setting a setting, one of `TOGGLE_SETTINGS`, to what the switch says. */
  | { kind: 'toggle'; setting: ToggleSetting };

/** The handler props a `<Toggle />` goes on: a switch's change. */
export const TOGGLE_PROPS = ['onChange'] as const;

/** The settings a switch can set, as schema's `Settings` names them. */
export const TOGGLE_SETTINGS = ['showEveryonesLibrary'] as const;
export type ToggleSetting = (typeof TOGGLE_SETTINGS)[number];

/** The handler props an `<Act />` goes on: a row's art, and a control's or a row's tap. */
export const ACT_PROPS = ['onAction', 'onClick'] as const;

/** What can be done to a request (docs/plan/06-get.md), as schema's `RequestVerb` names them. */
export const ACT_VERBS = ['retry', 'cancel', 'choose', 'pickAnother'] as const;
export type ActVerb = (typeof ACT_VERBS)[number];

/** The handler prop a `<Choose />` goes on: a menu's choice, or the one made in a `ButtonGroup`. */
export const chooseProp = (component: string) =>
  component === 'ButtonGroup' ? 'onChange' : 'onSelect';

/** The handler props a `<Query />` goes on: a text field's typing and its submitting. */
export const QUERY_PROPS = ['onChange', 'onSubmit'] as const;

/** The queues an item plays on: spoken word (books and episodes) or music (docs/plan/04-play.md). */
export const QUEUES = ['spoken', 'music'] as const;
export type Queue = (typeof QUEUES)[number];

export type PageTree =
  | {
      kind: 'element';
      component: string;
      line: number;
      props: Record<string, PropValue>;
      children: PageTree[];
    }
  | { kind: 'each'; line: number; of: string[]; as: string; children: PageTree[] }
  | { kind: 'when'; line: number; state: string; children: PageTree[] }
  | { kind: 'text'; value: string }
  | { kind: 'binding'; line: number; path: string[] }
  /** Several elements given as one: never in a page file, only in the shell's own trees. */
  | { kind: 'fragment'; children: PageTree[] };

const lineOf = (node: t.Node) => node.loc?.start.line ?? 0;
const fail = (node: t.Node, message: string): never => {
  throw new Error(`line ${lineOf(node)}: ${message}`);
};

/** A name the canvas keeps for itself: an element built per item, `$s3`, or a list, `$l1`. */
const own = (node: t.Node, name: string) =>
  name.startsWith('$') ? fail(node, `${name}: a name starting with $ is the canvas's own`) : name;

/** `data.a.b` as `['data', 'a', 'b']`; anything else is refused. */
function memberPath(node: t.Node): string[] {
  if (node.type === 'Identifier') return [own(node, node.name)];
  if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
    return [...memberPath(node.object), own(node, node.property.name)];
  }
  return fail(node, `${node.type} is not allowed: only literals and data paths`);
}

/**
 * The names a page's scope already holds, on the canvas board and in the generated web page, so
 * an Each item or a When state never takes one.
 */
const TAKEN = new Set([
  // The canvas board's.
  ...['data', 'shell', 'slots', 'lists', 'when', 'chrome', 'platform', 'state', 'placeholder'],
  'choose',
  ...['i', 'layout', 'detected', 'given'],
  // The web page's: what it declares, the hooks it imports, what its handlers take, globals it reads.
  ...['frame', 'routes', 'generatePath', 'navigate', 'query', 'play', 'playing', 'queued', 'go'],
  ...['inPanel'],
  ...['context', 'leading', 'key', 'tab', 'window', 'undefined'],
  ...[
    'useContext',
    'useLayout',
    'useNavigate',
    'usePlay',
    'usePlaying',
    'useQueued',
    'useQuery',
    'useShellNav',
  ],
  ...['useChoose', 'act', 'useAct', 'askFor', 'useRequest'],
  ...['toggle', 'useToggle', 'retry', 'useRetry', 'importFrom', 'useImport', 'follow', 'useFollow'],
]);

/** `value`, if it is a plain lower-case name a page may give an Each item or a When state. */
function plainName(value: string, what: string, node: t.Node): string {
  let reserved = false;
  try {
    new Function(value, '');
  } catch {
    reserved = true;
  }
  if (!/^[a-z][A-Za-z0-9]*$/.test(value) || reserved || TAKEN.has(value)) {
    return fail(node, `${what} must be a plain name, not ${JSON.stringify(value)}`);
  }
  return value;
}

function propValue(value: t.JSXAttribute['value']): PropValue {
  if (value === null || value === undefined) return { kind: 'literal', value: true };
  if (value.type === 'StringLiteral') return { kind: 'literal', value: value.value };
  if (value.type !== 'JSXExpressionContainer') {
    return fail(value, `${value.type} is not allowed: only literals and data paths`);
  }
  const e = value.expression;
  if (e.type === 'NumericLiteral' || e.type === 'StringLiteral' || e.type === 'BooleanLiteral') {
    return { kind: 'literal', value: e.value };
  }
  if (e.type === 'NullLiteral') return { kind: 'literal', value: null };
  if (e.type === 'JSXEmptyExpression') return fail(value, 'an empty expression is not allowed');
  if (e.type === 'JSXElement') {
    const name = e.openingElement.name;
    if (name.type === 'JSXIdentifier' && name.name === 'Open') return open(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Request') return request(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Play') return play(e);
    if (name.type === 'JSXIdentifier' && name.name === 'SignIn') return signIn(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Query') return query(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Retry') return retry(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Choose') return choose(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Act') return act(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Toggle') return toggle(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Import') return importer(e);
    if (name.type === 'JSXIdentifier' && name.name === 'Follow') return follow(e);
    const tree = element(e);
    if (tree.kind !== 'element') return fail(e, 'Each and When go in children, not in a prop');
    return { kind: 'slot', tree };
  }
  if (e.type === 'JSXFragment') {
    return fail(e, 'a fragment is not allowed: only literals, data paths and one Sonora element');
  }
  return { kind: 'binding', path: memberPath(e) };
}

/**
 * A handler's attributes: `page`, a string literal or data path only an Open takes; a Play's
 * `queue`, a string literal or a data path, and `next`, a bare flag; and bound parameters.
 */
function handlerAttrs(node: t.JSXElement, what: string) {
  if (node.children.length > 0) return fail(node, `${what} takes no children`);
  let page: string | { path: string[] } | undefined;
  let queue: string | { path: string[] } | undefined;
  let verb: string | { path: string[] } | undefined;
  let next = false;
  let source = false;
  const params: Record<string, string[]> = {};
  for (const attr of node.openingElement.attributes) {
    if (attr.type === 'JSXSpreadAttribute') return fail(attr, 'spread props are not allowed');
    if (attr.name.type !== 'JSXIdentifier') return fail(attr, 'namespaced props are not allowed');
    const name = attr.name.name;
    const value = attr.value;
    if (what === 'Choose' && name !== 'ref') return fail(attr, `Choose takes ref, not ${name}`);
    if (what === 'Import' && name !== 'from') return fail(attr, `Import takes from, not ${name}`);
    if (what === 'Follow' && name !== 'ref') return fail(attr, `Follow takes ref, not ${name}`);
    if (what === 'Act' && !['ref', 'verb', 'candidate'].includes(name)) {
      return fail(attr, `Act takes ref, verb and candidate, not ${name}`);
    }
    if (what === 'Act' && name === 'verb') {
      if (value?.type === 'StringLiteral') verb = value.value;
      else if (
        value?.type === 'JSXExpressionContainer' &&
        (value.expression.type === 'Identifier' || value.expression.type === 'MemberExpression')
      ) {
        verb = { path: memberPath(value.expression) };
      } else {
        return fail(
          attr,
          `Act's verb is written verb="retry", or bound from the data, verb={item.verb}, not as an expression`,
        );
      }
      continue;
    }
    if (what === 'Play' && !['ref', 'queue', 'next', 'source'].includes(name)) {
      return fail(attr, `Play takes ref, queue, next and source, not ${name}`);
    }
    if (what === 'Play' && name === 'queue') {
      if (value?.type === 'StringLiteral') queue = value.value;
      else if (
        value?.type === 'JSXExpressionContainer' &&
        (value.expression.type === 'Identifier' || value.expression.type === 'MemberExpression')
      ) {
        queue = { path: memberPath(value.expression) };
      } else {
        return fail(
          attr,
          `Play's queue is written queue="spoken" or queue="music", or bound from the data, queue={item.queue}, not as an expression`,
        );
      }
      continue;
    }
    if (what === 'Play' && name === 'next') {
      if (value !== null && value !== undefined) return fail(attr, "Play's next is a bare flag");
      next = true;
      continue;
    }
    if (what === 'Play' && name === 'source') {
      if (value !== null && value !== undefined) return fail(attr, "Play's source is a bare flag");
      source = true;
      continue;
    }
    if (name === 'page' && what === 'Open') {
      if (value?.type === 'StringLiteral') page = value.value;
      else if (
        value?.type === 'JSXExpressionContainer' &&
        value.expression.type !== 'JSXEmptyExpression'
      ) {
        page = { path: memberPath(value.expression) };
      } else return fail(attr, "Open's page must be a page id or a data path");
      continue;
    }
    const e = value?.type === 'JSXExpressionContainer' ? value.expression : undefined;
    if (e === undefined || e.type === 'JSXEmptyExpression' || e.type.endsWith('Literal')) {
      return fail(attr, `${what}'s ${name} must be a data path: a parameter is always bound`);
    }
    params[name] = memberPath(e as t.Expression);
  }
  return { page, queue, verb, next, source, params };
}

/**
 * `<Open page="album" ref={release.ref} />`: the page it opens, and its parameters' bindings; or
 * `<Open page={item.page} ref={item.ref} />`, the page named by each item's data.
 */
function open(node: t.JSXElement): PropValue {
  const { page, params } = handlerAttrs(node, 'Open');
  if (page === undefined) return fail(node, 'Open needs page="<page id>" or page={item.page}');
  return { kind: 'open', page, params };
}

/** `<Request ref={book.ref} />`: a request for the item its ref binds. */
function request(node: t.JSXElement): PropValue {
  return { kind: 'request', params: handlerAttrs(node, 'Request').params };
}

/**
 * `<Play ref={episode.ref} queue="spoken" next />`: playing the item its ref binds, on the queue it
 * names or, `queue={item.queue}`, the one each item's data names. `source` plays a list on its own,
 * so it never takes over the queue; played next, a list joins the queue instead.
 */
function play(node: t.JSXElement): PropValue {
  const { queue, next, source, params } = handlerAttrs(node, 'Play');
  if (typeof queue !== 'object' && !QUEUES.includes(queue as Queue)) {
    return fail(node, 'Play needs queue="spoken" or queue="music"');
  }
  if (next && source) return fail(node, 'Play is next or source, not both');
  return { kind: 'play', queue: queue as Queue | { path: string[] }, next, source, params };
}

/** `<Choose ref={data.ref} />`: a menu's chosen verb, by its key, done to the item its ref binds. */
function choose(node: t.JSXElement): PropValue {
  return { kind: 'choose', params: handlerAttrs(node, 'Choose').params };
}

/**
 * `<Act ref={request.id} verb="retry" />`: a request's verb, done to the request its ref binds. The
 * verb is one of `ACT_VERBS`, or `verb={item.verb}`, the one each item's data names; `candidate`
 * binds the release a choice takes.
 */
function act(node: t.JSXElement): PropValue {
  const { verb, params } = handlerAttrs(node, 'Act');
  if (typeof verb !== 'object' && !ACT_VERBS.includes(verb as ActVerb)) {
    return fail(node, `Act needs verb=${listed([...ACT_VERBS])}, or one bound from the data`);
  }
  return { kind: 'act', verb: verb as ActVerb | { path: string[] }, params };
}

/**
 * `<Import from={playlist.from} />`: importing the outside playlist its `from` binds, a Spotify
 * link, as one of your lists. Each app knows how, and opens the list it makes.
 */
function importer(node: t.JSXElement): PropValue {
  return { kind: 'import', params: handlerAttrs(node, 'Import').params };
}

/**
 * `<Follow ref={data.ref} />`: following or unfollowing the podcast its `ref` binds, by the state a
 * `FollowButton` hands its `onChange`. Each app knows how.
 */
function follow(node: t.JSXElement): PropValue {
  return { kind: 'follow', params: handlerAttrs(node, 'Follow').params };
}

/**
 * `<Toggle setting="showEveryonesLibrary" />`: sets a setting, one of `TOGGLE_SETTINGS`, to what the
 * switch says. It is always written, never bound, so the check knows every setting a page can set.
 */
function toggle(node: t.JSXElement): PropValue {
  if (node.children.length > 0) return fail(node, 'Toggle takes no children');
  const attrs = node.openingElement.attributes;
  const attr = attrs[0];
  if (
    attrs.length !== 1 ||
    attr?.type !== 'JSXAttribute' ||
    attr.name.name !== 'setting' ||
    attr.value?.type !== 'StringLiteral'
  ) {
    return fail(node, 'Toggle takes one setting, written setting="showEveryonesLibrary"');
  }
  const setting = attr.value.value;
  if (!(TOGGLE_SETTINGS as readonly string[]).includes(setting)) {
    return fail(node, `Toggle needs setting=${listed([...TOGGLE_SETTINGS])}`);
  }
  return { kind: 'toggle', setting: setting as ToggleSetting };
}

/** A handler that takes nothing, `<SignIn />` or `<Query />`: each app knows what it does. */
function bare(node: t.JSXElement, what: string) {
  if (node.children.length > 0) return fail(node, `${what} takes no children`);
  const [attr] = node.openingElement.attributes;
  if (attr !== undefined) {
    const name = attr.type === 'JSXAttribute' ? String(attr.name.name) : 'a spread';
    return fail(attr, `${what} takes nothing, not ${name}`);
  }
}

/** `<Retry />`: asking again for what the page failed to load. Each app knows how, so it takes nothing. */
function retry(node: t.JSXElement): PropValue {
  bare(node, 'Retry');
  return { kind: 'retry' };
}

/** `<SignIn />`: starting sign-in. Each app knows its own way in, so it takes nothing. */
function signIn(node: t.JSXElement): PropValue {
  bare(node, 'SignIn');
  return { kind: 'signIn' };
}

/**
 * `<Query />`: the search query a field holds, typed on its `onChange` and run on its `onSubmit`.
 * The app holds the draft, so it takes nothing.
 */
function query(node: t.JSXElement): PropValue {
  bare(node, 'Query');
  return { kind: 'query' };
}

function literalString(props: Record<string, PropValue>, name: string, node: t.Node): string {
  const value = props[name];
  if (value?.kind !== 'literal' || typeof value.value !== 'string') {
    return fail(node, `${name} must be a string literal`);
  }
  return value.value;
}

function children(nodes: t.JSXElement['children']): PageTree[] {
  const out: PageTree[] = [];
  for (const node of nodes) {
    if (node.type === 'JSXText') {
      const value = node.value.replace(/\s+/g, ' ').trim();
      if (value !== '') out.push({ kind: 'text', value });
    } else if (node.type === 'JSXElement') {
      out.push(element(node));
    } else if (node.type === 'JSXExpressionContainer') {
      if (node.expression.type === 'JSXEmptyExpression') continue;
      out.push({ kind: 'binding', line: lineOf(node), path: memberPath(node.expression) });
    } else {
      fail(node, `${node.type} is not allowed`);
    }
  }
  return out;
}

function element(node: t.JSXElement): PageTree {
  const name = node.openingElement.name;
  if (name.type !== 'JSXIdentifier') return fail(node, 'only plain component names are allowed');
  if (!/^[A-Z]/.test(name.name)) return fail(node, `<${name.name}> is not a Sonora component`);
  if (name.name === 'Open') return fail(node, 'Open goes in a handler prop, onClick={<Open … />}');
  if (name.name === 'Request') {
    return fail(node, 'Request goes in a handler prop, onRequest or onClick={<Request … />}');
  }
  if (name.name === 'Play') return fail(node, 'Play goes in a handler prop, onPlay={<Play … />}');
  if (name.name === 'SignIn')
    return fail(node, 'SignIn goes in a handler prop, onClick={<SignIn />}');
  if (name.name === 'Query')
    return fail(node, 'Query goes in a handler prop, onChange={<Query />}');
  if (name.name === 'Choose')
    return fail(node, 'Choose goes in a handler prop, onSelect={<Choose … />}');
  if (name.name === 'Act') return fail(node, 'Act goes in a handler prop, onClick={<Act … />}');
  if (name.name === 'Retry') return fail(node, 'Retry goes in a handler prop, onClick={<Retry />}');
  if (name.name === 'Toggle') {
    return fail(node, 'Toggle goes in a handler prop, onChange={<Toggle … />}');
  }
  if (name.name === 'Import') {
    return fail(node, 'Import goes in a handler prop, onClick={<Import from={…} />}');
  }
  if (name.name === 'Follow') {
    return fail(node, 'Follow goes in a handler prop, onChange={<Follow ref={…} />}');
  }
  const props: Record<string, PropValue> = {};
  for (const attr of node.openingElement.attributes) {
    if (attr.type === 'JSXSpreadAttribute') return fail(attr, 'spread props are not allowed');
    if (attr.name.type !== 'JSXIdentifier') return fail(attr, 'namespaced props are not allowed');
    const prop = attr.name.name;
    if (prop === 'style' || prop === 'className' || prop === 'key' || prop === 'ref') {
      return fail(attr, `${prop} is not allowed: the canvas never styles`);
    }
    props[prop] = propValue(attr.value);
  }
  const kids = children(node.children);
  const line = lineOf(node);
  if (name.name === 'Each') {
    const of = props.of;
    if (of?.kind !== 'binding') return fail(node, 'Each needs of={data path}');
    return {
      kind: 'each',
      line,
      of: of.path,
      as: plainName(literalString(props, 'as', node), "Each's as", node),
      children: kids,
    };
  }
  if (name.name === 'When') {
    const state = plainName(literalString(props, 'state', node), "When's state", node);
    return { kind: 'when', line, state, children: kids };
  }
  return { kind: 'element', component: name.name, line, props, children: kids };
}

/** Reads a page file into its tree, refusing anything but the page format, with a line number. */
export function parsePage(source: string, id: string): PageTree {
  const file = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const [first, ...rest] = file.program.body;
  if (first === undefined) throw new Error('a page must default-export its function');
  for (const statement of file.program.body) {
    if (statement.type === 'ImportDeclaration') fail(statement, 'imports are not allowed');
  }
  if (rest.length > 0) fail(rest[0]!, 'a page holds only its one function');
  if (
    first.type !== 'ExportDefaultDeclaration' ||
    first.declaration.type !== 'FunctionDeclaration'
  ) {
    return fail(first, 'a page must default-export its function');
  }
  const fn = first.declaration;
  const expected = componentName(id);
  if (fn.id?.name !== expected) fail(fn, `the function must be named ${expected}`);
  const [statement, ...more] = fn.body.body;
  if (statement === undefined || statement.type !== 'ReturnStatement' || more.length > 0) {
    return fail(statement ?? fn, 'the function holds only return (<…/>)');
  }
  const returned = statement.argument;
  if (returned?.type !== 'JSXElement') return fail(statement, 'the function returns one element');
  return element(returned);
}

type Json = unknown;

/** The words a prop takes one of, and whether it also takes null. */
export interface Choice {
  words: string[];
  nullable: boolean;
}

/** Each component's props that take one of a fixed set of words. */
export type Choices = Map<string, Map<string, Choice>>;

/** What an `<Open>` is checked against: the pages, the page's own links and the handler props. */
export interface Opens {
  /** Each page of nav.json by id, with its route's parameter names. */
  pages: Map<string, string[]>;
  /**
   * Each page's query names (`/search?q`), which an Open naming that page may bind or leave out.
   * An Open whose page is bound from data takes its route's parameters alone.
   */
  query?: Map<string, string[]>;
  /** The page's structure `links`: the only other pages it may open. */
  links: string[];
  /**
   * The page's own id: it may open another item of its own kind, a book's other narration, which
   * its links leave out since a page never links to itself.
   */
  self?: string;
  /** Each component's props that take a handler, `() => void`. */
  handlers: Map<string, Set<string>>;
  /**
   * Each text field's props a `<Query />` may go on: an `onChange` or `onSubmit` whose handler is
   * handed the typed text. Without it, any such prop may hold the query.
   */
  fields?: Map<string, Set<string>>;
}

const listed = (words: string[]) =>
  words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} or ${words.at(-1)!}`;

/** The value at `path` below `value`, or undefined. */
function resolve(value: Json, path: string[]): Json {
  let at = value;
  for (const key of path) {
    if (at === null || typeof at !== 'object' || Array.isArray(at) || !Object.hasOwn(at, key))
      return undefined;
    at = (at as Record<string, Json>)[key];
  }
  return at;
}

/**
 * The problems in a page tree, empty when there are none: every binding must resolve in the
 * placeholder (inside `<Each>`, in each item) or, as `shell.…`, in what the shell shows, and every
 * component and prop must be Sonora's. `props` maps each component to the prop names its `.d.ts`
 * declares, `slots` to those of them that take an element; without `slots`, any declared prop may
 * take one. A prop in `choices` takes one of its words (or null, where it takes null), given in
 * the page or bound, in every item a binding resolves to. A list must hold something, but where
 * `mayBeEmpty`, a page's other sample, which leaves out what its kind has none of.
 */
export function checkPage(
  tree: PageTree,
  placeholder: Json,
  props: Map<string, Set<string>>,
  slots?: Map<string, Set<string>>,
  shell?: Json,
  choices?: Choices,
  opens?: Opens,
  mayBeEmpty = false,
): string[] {
  const errors: string[] = [];
  const checkOpen = (
    line: number,
    component: string,
    prop: string,
    value: Extract<PropValue, { kind: 'open' }>,
    check: (line: number, path: string[]) => Json[],
  ) => {
    const at = `line ${line}: ${component}.${prop}`;
    const named = typeof value.page === 'string' ? value.page : `{${value.page.path.join('.')}}`;
    if (opens === undefined) {
      errors.push(`${at} opens ${named}, and no navigation map was given to check it`);
      return;
    }
    const handlers = opens.handlers.get(component);
    if (handlers !== undefined && !handlers.has(prop)) {
      errors.push(`${at} takes no handler, so it cannot open a page`);
    }
    // A bound page opens, for each item, the page its data names: every one is checked.
    let targets: string[];
    if (typeof value.page === 'string') targets = [value.page];
    else {
      targets = [];
      for (const v of check(line, value.page.path)) {
        if (typeof v !== 'string' || v === '') {
          errors.push(`${at}: the page (${value.page.path.join('.')}) is not a page id`);
        } else if (!targets.includes(v)) targets.push(v);
      }
    }
    for (const page of targets) {
      const params = opens.pages.get(page);
      if (params === undefined) {
        errors.push(`${at} opens ${page}, which is not a page in nav.json`);
        continue;
      }
      if (!opens.links.includes(page) && page !== opens.self) {
        errors.push(`${at} opens ${page}, which is not in this page's structure links`);
      }
      const given = Object.keys(value.params);
      const query = typeof value.page === 'string' ? (opens.query?.get(page) ?? []) : [];
      const asked = given.filter((name) => !query.includes(name));
      if ([...asked].sort().join() !== [...params].sort().join()) {
        const also = query.length > 0 ? ` and the query [${query}]` : '';
        // A name some route takes as its query: a bound page could have taken it if named.
        const queried = [...(opens.query?.values() ?? [])].flat();
        const why =
          typeof value.page !== 'string' &&
          given.some((name) => !params.includes(name) && queried.includes(name))
            ? ': a page bound from data takes its route parameters alone, never a query name'
            : '';
        errors.push(`${at} gives ${page} [${given}], and its route takes [${params}]${also}${why}`);
      }
    }
    for (const [name, path] of Object.entries(value.params)) {
      for (const v of check(line, path)) {
        if (typeof v !== 'string' || v === '') {
          errors.push(`${at}: ${named}'s ${name} (${path.join('.')}) is not a non-empty string`);
        }
      }
    }
  };
  /** A request's verb: on a handler prop that acts, its ref and any candidate bound, its verb known. */
  const checkAct = (
    line: number,
    component: string,
    prop: string,
    value: Extract<PropValue, { kind: 'act' }>,
    check: (line: number, path: string[]) => Json[],
  ) => {
    const at = `line ${line}: ${component}.${prop}`;
    const handlers = opens?.handlers.get(component);
    if (
      (handlers !== undefined && !handlers.has(prop)) ||
      !(ACT_PROPS as readonly string[]).includes(prop)
    ) {
      errors.push(`${at} cannot act on a request: Act goes on ${listed([...ACT_PROPS])}`);
    }
    const given = Object.keys(value.params).sort();
    if (given.join() !== 'ref' && given.join() !== 'candidate,ref') {
      errors.push(`${at} gives an act [${given}], and an act takes [ref] and perhaps [candidate]`);
      return;
    }
    for (const [name, path] of Object.entries(value.params)) {
      for (const v of check(line, path)) {
        if (typeof v !== 'string' || v === '') {
          errors.push(`${at}: the act's ${name} (${path.join('.')}) is not a non-empty string`);
        }
      }
    }
    if (typeof value.verb === 'string') return;
    const verb = value.verb.path;
    if (check(line, verb).some((v) => !ACT_VERBS.includes(v as ActVerb))) {
      errors.push(`${at}: the act's verb (${verb.join('.')}) is not ${listed([...ACT_VERBS])}`);
    }
  };
  /** A Request, a Play or a Choose: a handler prop, its one parameter a bound ref. */
  const checkItem = (
    line: number,
    component: string,
    prop: string,
    value: Extract<PropValue, { kind: 'request' | 'play' | 'choose' }>,
    check: (line: number, path: string[]) => Json[],
  ) => {
    const at = `line ${line}: ${component}.${prop}`;
    const [noun, verb] =
      value.kind === 'play'
        ? ['play', 'play']
        : value.kind === 'choose'
          ? ['choice', 'act on']
          : ['request', 'request'];
    const handlers = opens?.handlers.get(component);
    if (handlers !== undefined && !handlers.has(prop)) {
      errors.push(`${at} takes no handler, so it cannot ${verb} an item`);
    } else if (value.kind === 'choose' && prop !== chooseProp(component)) {
      errors.push(`${at} cannot take a menu's choice: Choose goes on ${chooseProp(component)}`);
    }
    const given = Object.keys(value.params);
    if (given.join() !== 'ref') {
      errors.push(`${at} gives a ${noun} [${given}], and a ${noun} takes [ref]`);
      return;
    }
    const path = value.params.ref!;
    for (const v of check(line, path)) {
      if (typeof v !== 'string' || v === '') {
        errors.push(`${at}: the ${noun}'s ref (${path.join('.')}) is not a non-empty string`);
      }
    }
    if (value.kind !== 'play' || typeof value.queue === 'string') return;
    const queue = value.queue.path;
    if (check(line, queue).some((v) => !QUEUES.includes(v as Queue))) {
      errors.push(`${at}: the play's queue (${queue.join('.')}) is not ${listed([...QUEUES])}`);
    }
  };
  const walk = (node: PageTree, scope: Map<string, Json[]>) => {
    const check = (line: number, path: string[]): Json[] => {
      const [root, ...rest] = path;
      const values =
        root === 'data'
          ? [placeholder]
          : root === 'shell' && shell !== undefined
            ? [shell]
            : scope.get(root ?? '');
      if (values === undefined) {
        errors.push(`line ${line}: ${root} is neither data, the shell nor an Each item`);
        return [];
      }
      const found = values.map((v) => resolve(v, rest));
      if (found.some((v) => v === undefined)) {
        const where = root === 'shell' ? 'the shell' : 'the placeholder';
        errors.push(`line ${line}: ${path.join('.')} is not in ${where}`);
        return [];
      }
      return found;
    };
    switch (node.kind) {
      case 'text':
        return;
      case 'binding':
        check(node.line, node.path);
        return;
      case 'when':
      case 'fragment':
        node.children.forEach((child) => walk(child, scope));
        return;
      case 'each': {
        const lists = check(node.line, node.of);
        if (lists.length === 0) return;
        if (mayBeEmpty && lists.every((l) => Array.isArray(l) && l.length === 0)) return;
        // A list inside an item may be empty for some items: it says which row an item draws.
        if (!lists.every(Array.isArray) || !lists.some((l) => (l as Json[]).length > 0)) {
          errors.push(`line ${node.line}: ${node.of.join('.')} is not a non-empty list`);
          return;
        }
        if (scope.has(node.as)) {
          errors.push(`line ${node.line}: Each item ${node.as} hides the outer one of that name`);
        }
        const inner = new Map(scope).set(node.as, (lists as Json[][]).flat());
        node.children.forEach((child) => walk(child, inner));
        return;
      }
      case 'element': {
        const declared = props.get(node.component);
        if (declared === undefined) {
          errors.push(`line ${node.line}: ${node.component} is not a Sonora component`);
        } else {
          for (const prop of Object.keys(node.props)) {
            if (!declared.has(prop))
              errors.push(`line ${node.line}: ${node.component} has no prop ${prop}`);
          }
          if (node.children.length > 0 && !declared.has('children')) {
            errors.push(`line ${node.line}: ${node.component} takes no children`);
          }
          const open = node.props['open'];
          if (declared.has('onOpenChange') && open?.kind === 'literal' && open.value === true) {
            errors.push(
              `line ${node.line}: ${node.component} is drawn open; a page starts with its menus closed, and the canvas shows the first open on the page's phone-menu artboard`,
            );
          }
        }
        for (const [prop, value] of Object.entries(node.props)) {
          const found = value.kind === 'binding' ? check(node.line, value.path) : [];
          const choice = choices?.get(node.component)?.get(prop);
          if (value.kind === 'open') {
            checkOpen(node.line, node.component, prop, value, check);
            continue;
          }
          if (value.kind === 'request' || value.kind === 'play' || value.kind === 'choose') {
            checkItem(node.line, node.component, prop, value, check);
            continue;
          }
          if (value.kind === 'act') {
            checkAct(node.line, node.component, prop, value, check);
            continue;
          }
          if (value.kind === 'toggle') {
            const at = `line ${node.line}: ${node.component}.${prop}`;
            if (
              (opens?.handlers.get(node.component)?.has(prop) ?? true) === false ||
              !(TOGGLE_PROPS as readonly string[]).includes(prop)
            ) {
              errors.push(
                `${at} cannot set a setting: Toggle goes on ${listed([...TOGGLE_PROPS])}`,
              );
            }
            continue;
          }
          if (value.kind === 'query') {
            const at = `line ${node.line}: ${node.component}.${prop}`;
            if (!(opens?.handlers.get(node.component)?.has(prop) ?? true)) {
              errors.push(`${at} takes no handler, so it cannot hold the query`);
            } else if (!(QUERY_PROPS as readonly string[]).includes(prop)) {
              errors.push(
                `${at} cannot hold the query: Query goes on a text field's ${listed([...QUERY_PROPS])}`,
              );
            } else if (
              opens?.fields !== undefined &&
              !opens.fields.get(node.component)?.has(prop)
            ) {
              const fields = [...opens.fields].flatMap(([c, ps]) =>
                [...ps].map((p) => `${c}.${p}`),
              );
              errors.push(
                `${at} cannot hold the query: ${node.component} is not a text field. Query goes on a text field, ${listed(fields.sort())}, whose handler is handed the typed text`,
              );
            }
            continue;
          }
          if (value.kind === 'import') {
            const at = `line ${node.line}: ${node.component}.${prop}`;
            if (!(opens?.handlers.get(node.component)?.has(prop) ?? true)) {
              errors.push(`${at} takes no handler, so it cannot import a playlist`);
            }
            const given = Object.keys(value.params);
            if (given.join() !== 'from') {
              errors.push(`${at} gives an import [${given}], and an import takes [from]`);
              continue;
            }
            for (const v of check(node.line, value.params.from!)) {
              if (typeof v !== 'string' || v === '') {
                errors.push(
                  `${at}: the import's from (${value.params.from!.join('.')}) is not a non-empty string`,
                );
              }
            }
            continue;
          }
          if (value.kind === 'follow') {
            const at = `line ${node.line}: ${node.component}.${prop}`;
            if (node.component !== 'FollowButton' || prop !== 'onChange') {
              errors.push(
                `${at} cannot follow a podcast: Follow goes on a FollowButton's onChange`,
              );
              continue;
            }
            const given = Object.keys(value.params);
            if (given.join() !== 'ref') {
              errors.push(`${at} gives a follow [${given}], and a follow takes [ref]`);
              continue;
            }
            for (const v of check(node.line, value.params.ref!)) {
              if (typeof v !== 'string' || v === '') {
                errors.push(
                  `${at}: the follow's ref (${value.params.ref!.join('.')}) is not a non-empty string`,
                );
              }
            }
            continue;
          }
          if (value.kind === 'retry') {
            if (!(opens?.handlers.get(node.component)?.has(prop) ?? true)) {
              errors.push(
                `line ${node.line}: ${node.component}.${prop} takes no handler, so it cannot ask again`,
              );
            }
            continue;
          }
          if (value.kind === 'signIn') {
            if (!(opens?.handlers.get(node.component)?.has(prop) ?? true)) {
              errors.push(
                `line ${node.line}: ${node.component}.${prop} takes no handler, so it cannot start sign-in`,
              );
            }
            continue;
          }
          if (choice !== undefined && value.kind !== 'slot') {
            const given = value.kind === 'literal' ? [value.value] : found;
            const from = value.kind === 'binding' ? ` (${value.path.join('.')})` : '';
            for (const v of given) {
              const fits =
                (typeof v === 'string' && choice.words.includes(v)) ||
                (v === null && choice.nullable);
              if (!fits) {
                errors.push(
                  `line ${node.line}: ${node.component}.${prop} takes ${listed(choice.words)}, not ${JSON.stringify(v)}${from}`,
                );
              }
            }
          }
          if (value.kind !== 'slot') continue;
          const takes = slots?.get(node.component);
          if (declared?.has(prop) && takes !== undefined && !takes.has(prop)) {
            errors.push(`line ${node.line}: ${node.component}.${prop} takes no element`);
          }
          walk(value.tree, scope);
        }
        node.children.forEach((child) => walk(child, scope));
        return;
      }
    }
  };
  walk(tree, new Map());
  return errors;
}
