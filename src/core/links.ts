export interface Link { label: string; url: string }

/** Web pages, mail and the programs a note may point to. Nothing that could open a file or run something. `main.rs` holds the same list. */
const SCHEMES = ['https', 'http', 'mailto', 'message', 'msteams', 'slack', 'obsidian', 'notion', 'raycast-notes', 'things', 'ms-outlook', 'onenote', 'zoommtg', 'tel'].join('|');
const ALLOWED = new RegExp(`^(?:${SCHEMES}):`, 'i');
const ADDRESS = new RegExp(`(?<![\\p{L}\\p{N}])(?:${SCHEMES}):[^\\s<>"'\`]+|(?<![\\p{L}\\p{N}@/.])www\\.[^\\s<>"'\`]+`, 'giu');
/** `[words](address "title")`, where the address may hold one pair of brackets. */
const MARKDOWN = /\[([^\]\n]{1,200})\]\(<?([^\s)<>]+(?:\([^\s)<>]*\)[^\s)<>]*)?)>?(?:\s"[^"\n]*")?\)/g;
const OPENING: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const count = (s: string, c: string) => s.split(c).length - 1;
/** Without the punctuation of the sentence around it. */
function trim(address: string): string {
  let url = address.replace(/[.,;:!?…“”*_]+$/, '');
  for (;;) {
    const last = url.at(-1) ?? '';
    const opening = OPENING[last];
    // A closing bracket belongs to the address only if it was opened there.
    if (!opening || count(url, last) <= count(url, opening)) return url;
    url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
  }
}

function shorten(url: string): string {
  try {
    const { protocol, host, pathname } = new URL(url);
    if (protocol !== 'https:' && protocol !== 'http:') return decodeURIComponent(url.replace(/^mailto:/i, '').replace(/\?.*$/, '')).slice(0, 60);
    const path = pathname.replace(/\/$/, '');
    return `${host.replace(/^www\./, '')}${path.length > 28 ? `${path.slice(0, 27)}…` : path}`.slice(0, 60);
  } catch { return url.slice(0, 60); }
}

/** Every address in a text once. A Markdown link shows its own words and where it leads. */
export function findLinks(text: string): Link[] {
  const found = new Map<string, Link>();
  const add = (address: string, words = '') => {
    const url = /^www\./i.test(address) ? `https://${address}` : address;
    if (/^[a-z-]+:(?:\/\/)?$/i.test(url) || found.has(url)) return;
    const own = words.trim();
    found.set(url, { url, label: own && own !== address ? `${own} (${shorten(url)})` : shorten(url) });
  };
  const rest = text.replace(MARKDOWN, (all, words: string, url: string) => {
    if (!ALLOWED.test(url)) return all;
    add(url, words);
    return ' ';
  });
  for (const [address] of rest.matchAll(ADDRESS)) add(trim(address));
  return [...found.values()];
}
