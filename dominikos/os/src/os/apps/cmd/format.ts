// Turns the files the desktop ships into plain console text. Pure.

export interface Job { year: string; org?: string; role: string; body: string; kind?: string; live?: string }

const plainPunctuation = (s: string): string =>
  s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...').replace(/ ?↗/g, '');

/** The Experience app's own data, newest first. */
export function formatCv(json: string): string[] {
  const jobs = JSON.parse(json) as Job[];
  const out = ['Dominik Machowiak', 'Experience, newest first', ''];
  for (const j of [...jobs].reverse()) {
    out.push(`${j.year}  ${j.role}${j.org ? `, ${j.org}` : ''}`);
    out.push(j.body);
    if (j.live) out.push(j.live);
    out.push('');
  }
  out.push('The CV itself: start cv');
  return out.map(plainPunctuation);
}

function frontmatter(source: string): { head: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  return m ? { head: m[1], body: source.slice(m[0].length) } : { head: '', body: source };
}

function headLines(head: string): string[] {
  const out: string[] = [];
  let list: { label: string; items: string[] } | null = null;
  const flush = () => {
    if (list?.items.length) out.push(`${list.label}: ${list.items.join(', ')}`);
    list = null;
  };
  for (const line of head.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      list?.items.push(item[1]);
      continue;
    }
    flush();
    const [, key, value] = /^(\w+):\s*(.*)$/.exec(line) ?? [];
    if (!key) continue;
    if (!value) list = { label: key === 'certs' ? 'Certificates' : 'Skills', items: [] };
    else if (key === 'title') out.push(value);
    else if (key === 'role') out.push(`Role: ${value}`);
    else if (key === 'tech') out.push(`Built with: ${value.replace(/^\[|\]$/g, '')}`);
    else if (key === 'live') out.push(`Live: ${value}`);
    else if (key === 'badge') out.push(`Status: ${value}`);
  }
  flush();
  return out;
}

/** A markdown page from the desktop, without its markup. */
export function formatPage(source: string): string[] {
  const { head, body } = frontmatter(source);
  const paragraphs = body.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean)
    // rules, and the trademark notice that belongs to the About window
    .filter((p) => !/^-{3,}$/.test(p) && !/^\*[^*][\s\S]*trademark/i.test(p))
    .map((p) => p
      .replace(/\s*\r?\n\s*/g, ' ')
      .replace(/^#{1,6}\s+/, '')
      .replace(/\[[^\]]*\]\(([^)]*)\)/g, '$1')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/\*([^*]+)\*/g, '$1'));
  const top = headLines(head);
  const out = [...top, ...(top.length && paragraphs.length ? [''] : [])];
  paragraphs.forEach((p, i) => out.push(...(i ? ['', p] : [p])));
  return out.map(plainPunctuation);
}
