// The API page as Markdown, made from the page itself, so the two say the same. The drawings of single objects are left out: they show
// what each schema's From<…> paths say. The big drawings become their words, in order.
const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const bare = s => un(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const inline = s => {
  const kept = [], keep = t => '\u0001' + (kept.push(t) - 1) + '\u0002';
  const t = s.replace(/<br>/g, ', ').replace(/<code>([\s\S]*?)<\/code>/g, (_, c) => keep('`' + bare(c) + '`')).replace(/<b>([\s\S]*?)<\/b>/g, (_, c) => '**' + c + '** ').replace(/<span[^>]*>/g, ': ');
  return bare(t).replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]).replace(/ +/g, ' ').replace(/ ([:,.])/g, '$1').replace(/^: /, '');
};
export function markdown(html) {
  const blocks = [], hold = t => '\u0003' + (blocks.push(t) - 1) + '\u0003';
  let h = html.slice(html.indexOf('<header>'), html.lastIndexOf('</main>')).replace(/<nav[\s\S]*?<\/nav>/g, '').replace(/<ul class="key">[\s\S]*?<\/ul>/, '').replace(/<p>In each drawing,[\s\S]*?<\/p>/, '');
  h = h.replace(/<pre>([\s\S]*?)<\/pre>/g, (_, c) => hold('```ts\n' + un(c.replace(/<[^>]+>/g, '')).trimEnd() + '\n```'));
  h = h.replace(/<svg class="big"[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/svg>/g, (_, label, body) => hold('Drawing: ' + un(label) + '.\n\n' + [...body.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => '- ' + bare(m[1])).join('\n')));
  h = h.replace(/<svg[\s\S]*?<\/svg>/g, '');
  h = h.replace(/<h1>([\s\S]*?)<\/h1>/g, (_, c) => hold('# ' + inline(c))).replace(/<div class="group"><h2>([\s\S]*?)<\/h2>/g, (_, c) => hold('### ' + inline(c)) + '<div>').replace(/<h2>([\s\S]*?)<\/h2>/g, (_, c) => hold('## ' + inline(c)));
  h = h.replace(/<article[^>]*>([\s\S]*?)<\/article>/g, (_, a) => a.replace(/<h3>([\s\S]*?)<\/h3>/g, (_, c) => hold('#### ' + inline(c))).replace(/<h4>([\s\S]*?)<\/h4>/g, (_, c) => hold(inline(c) + ':')));
  h = h.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/g, (_, c) => hold('### ' + inline(c))).replace(/<summary>([\s\S]*?)<\/summary>/g, (_, c) => hold(inline(c) + ':'));
  h = h.replace(/<ol>([\s\S]*?)<\/ol>/g, (_, l) => hold([...l.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m, i) => (i + 1) + '. ' + inline(m[1])).join('\n')));
  h = h.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/g, (_, l) => hold([...l.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => '- ' + inline(m[1])).join('\n'))).replace(/<p[^>]*>([\s\S]*?)<\/p>/g, (_, c) => hold(inline(c)));
  const left = bare(h.replace(/\u0003\d+\u0003/g, ''));
  if (left) throw new Error('markdown.mjs leaves out: ' + left.slice(0, 200));
  return [...h.matchAll(/\u0003(\d+)\u0003/g)].map(m => blocks[m[1]]).join('\n\n') + '\n';
}
