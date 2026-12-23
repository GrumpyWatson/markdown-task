export interface Link { label: string; url: string }

/** Web pages, mail and the programs a note may point to. Nothing that could open a file or run something. The same list is in `main.rs`. */
const SCHEMES = ['https', 'http', 'mailto', 'message', 'msteams', 'slack', 'obsidian', 'notion', 'raycast-notes', 'things', 'ms-outlook', 'onenote', 'zoommtg', 'tel'];
const URL_TEXT = new RegExp(`(?<![\\p{L}\\p{N}])(?:${SCHEMES.join('|')}):[^\\s<>"'\`]+|(?<![\\p{L}\\p{N}@/.])www\\.[^\\s<>"'\`]+`, 'giu');

const trim = (url: string) => {
  let u = url.replace(/[.,;:!?…“”*_]+$/, '');
  // A closing bracket belongs to the address only if it was opened there.
  while (/[)\]}]$/.test(u) && u.split(u.at(-1)!).length > u.split({ ')': '(', ']': '[', '}': '{' }[u.at(-1)!]!).length) u = u.slice(0, -1).replace(/[.,;:!?]+$/, '');
  return u;
};
const short = (url: string) => {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return decodeURIComponent(url.replace(/^mailto:/i, '').replace(/\?.*$/, '')).slice(0, 60);
    const path = u.pathname.replace(/\/$/, '');
    return (u.host.replace(/^www\./, '') + (path.length > 28 ? `${path.slice(0, 27)}…` : path)).slice(0, 60);
  } catch { return url.slice(0, 60); }
};

/** Every address in a text once, a Markdown link with its own words and where it leads. */
export function findLinks(text: string): Link[] {
  const found: Link[] = [];
  const add = (raw: string, label?: string) => {
    const url = /^www\./i.test(raw) ? `https://${raw}` : raw;
    if (/^[a-z-]+:(\/\/)?$/i.test(url) || found.some((l) => l.url === url)) return;
    found.push({ url, label: label?.trim() && label.trim() !== raw ? `${label.trim()} (${short(url)})` : short(url) });
  };
  const rest = text.replace(/\[([^\]\n]{1,200})\]\(<?([^\s)<>]+(?:\([^\s)<>]*\)[^\s)<>]*)?)>?(?:\s"[^"\n]*")?\)/g, (all, label: string, url: string) => {
    if (!new RegExp(`^(?:${SCHEMES.join('|')}):`, 'i').test(url)) return all;
    add(url, label);
    return ' ';
  });
  for (const m of rest.matchAll(URL_TEXT)) add(trim(m[0]));
  return found;
}
