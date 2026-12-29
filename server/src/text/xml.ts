/** Text written into XML and HTML: escaped, and without the characters XML cannot hold. */

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Text as XML may hold it, in an element or an attribute. */
export const xml = (text: string): string =>
  text
    .replace(/\p{Cs}/gu, '')
    // eslint-disable-next-line no-control-regex -- these are what XML 1.0 forbids
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"']/g, (c) => ENTITIES[c]!);

/** A video's description as HTML, in the paragraphs and lines it was written in. */
export const notesOf = (text: string): string => xml(text).replace(/\r?\n/g, '<br/>');
