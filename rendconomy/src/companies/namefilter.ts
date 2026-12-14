// Read the Room: an automatic check on new company names. A clean name opens for business at once; a name
// the check flags waits for a moderator, the way every name did before. The check is deliberately cautious:
// when in doubt it flags, and a person decides.
//
// The word list is base64-encoded so the source stays readable; decode it to review or extend it.
const WORDS: string[] = Buffer.from('ZnVjayxzaGl0LGJpdGNoLGN1bnQsZGljayxjb2NrLHB1c3N5LGFzc2hvbGUsYmFzdGFyZCx3aG9yZSxzbHV0LHBvcm4sc2V4LG5hemksaGl0bGVyLHJhcGUsbmlnZ2VyLG5pZ2dhLGZhZ2dvdCxmYWcscmV0YXJkLHRyYW5ueSxjaGluayxzcGljLGtpa2Usd2V0YmFjayxkeWtlLGNvb24sZ29vayxiZWFuZXIsY3VtLHBlbmlzLHZhZ2luYSxib29iLHRpdHMsYW5hbCxkaWxkbyxqaXp6LHR3YXQsd2FuayxwaXNzLGtrayxpc2lzLHBlZG8sbW9sZXN0LGZ1ayxmY2sscGh1Y2ssZnVxLGJpYXRjaCxheno=', 'base64').toString('utf8').split(',');
/** Words that only count on their own (so "Essex Foods" and "Dickens Books" pass). Others also count at the start of a word, and long ones anywhere. */
const WHOLE_ONLY = new Set(['sex', 'cum', 'fag', 'anal', 'dick', 'cock', 'coon', 'piss', 'kkk', 'isis', 'twat', 'tits', 'boob', 'spic', 'gook', 'dyke']);
/** Names that would pass for the game's own people and places. */
const OFFICIAL = ['rendconomy', 'render vision', 'rendervision', 'marquez', 'todd', 'mr glaz', 'chuck alfrey', 'bank of render', 'city hall', 'anthropic', 'discord'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '+': 't' };
const squash = (s: string): string => s.toLowerCase().split('').map((c) => LEET[c] ?? c).join('');

/** Why a company name or ticker needs a person to look at it. Empty means it's clean. */
export function nameFlags(name: string, ticker = ''): string[] {
  const out: string[] = [];
  const plain = squash(`${name} ${ticker}`);
  const joined = plain.replace(/[^a-z]/g, '');
  const tokens = plain.split(/[^a-z]+/).filter(Boolean);
  const spaced = tokens.length > 2 && tokens.filter((t) => t.length === 1).length >= tokens.length - 1;   // "f u c k"
  const hit = (w: string, t: string): boolean => t === w || t === `${w}s` || (!WHOLE_ONLY.has(w) && (t.startsWith(w) || (w.length >= 5 && t.includes(w))));
  const bad = WORDS.find((w) => tokens.some((t) => hit(w, t)) || (spaced && joined.includes(w)) || (w.length >= 5 && joined.includes(w)));
  if (bad) out.push('a word on the blocked list');
  if (/https?:|www\.|discord\.gg|\.(com|gg|net|org|io|xyz)\b/i.test(name)) out.push('a link');
  if (/<@|<#|@everyone|@here/i.test(name)) out.push('a mention');
  if (OFFICIAL.some((o) => plain.replace(/[^a-z ]/g, '').includes(o))) out.push('the name of the game\'s own people or places');
  const letters = name.replace(/[^\p{L}]/gu, '').length;
  if (letters < Math.ceil(name.replace(/\s/g, '').length / 2)) out.push('more symbols than letters');
  if (/(.)\1{3,}/.test(name)) out.push('a character repeated over and over');
  return out;
}
