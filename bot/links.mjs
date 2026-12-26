// Looks at every website somebody links to.
//   smite: it's on a public list of gambling, malware or adware sites
//   no:    it isn't on a list, but it looks like one
//   look:  the bot can't tell, so the owner has to
import dns from 'node:dns/promises';
import net from 'node:net';

const LISTS = {
  gambling: process.env.QUACK_GAMBLING || 'https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/gambling-only/hosts',
  'malware or adware': process.env.QUACK_MALWARE || 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
};
// Big companies have ad servers on those lists. Linking one isn't a crime.
const BIG = /(^|\.)(google|youtube|facebook|instagram|twitter|x|microsoft|apple|amazon|yahoo|reddit|github|mozilla|linkedin|tiktok|discord|spotify|steampowered|wikipedia)\.com$|(^|\.)wikipedia\.org$/;
const SMELLS = [
  [/\b(online casino|casino bonus|free spins|sports ?book|sports betting|place (?:a|your) bets?|betting odds|slot (?:games|machines)|live dealer|jackpot|no deposit bonus|bonus code|wagering|roulette|blackjack|baccarat|online poker|real money)\b/gi, 3, 'a gambling site'],
  [/\b(your (?:computer|device|phone|pc) (?:is|has been|may be) (?:infected|blocked|locked)|virus(?:es)? (?:detected|found)|call (?:microsoft|apple|windows) support|(?:press|click) allow to (?:continue|verify|watch)|press windows ?(?:key)? ?\+ ?r|claim your (?:prize|reward|gift)|you(?:'ve| have) won|download manager to continue|disable your antivirus|connect your wallet|seed phrase)\b/gi, 1, 'a scam or adware site'],
];

const got = {};
async function list(name) {
  return got[name] ??= fetch(LISTS[name], { signal: AbortSignal.timeout(30000) }).then(async r => {
    if (!r.ok) throw new Error(`the ${name} list said ${r.status}`);
    const s = new Set((await r.text()).split('\n').map(l => /^0\.0\.0\.0\s+(\S+)/.exec(l)?.[1]).filter(Boolean));
    if (s.size < (process.env.QUACK_GAMBLING ? 1 : 1000)) throw new Error(`the ${name} list looks wrong`);
    return s;
  });
}

async function listed(host) {
  const up = host.split('.').map((_, i, a) => a.slice(i).join('.')).filter(h => h.includes('.'));
  for (const name of Object.keys(LISTS)) {
    const s = await list(name);
    const same = h => s.has(h) || s.has('www.' + h) || (h.startsWith('www.') && s.has(h.slice(4)));
    if (same(host)) return BIG.test(host) ? { no: `${host} is on a list of ${name} sites.` } : { smite: `${host} is on a list of ${name} sites.` };
    // Only the site above it is listed: could be somebody innocent on shared hosting.
    if (up.slice(1).some(h => s.has(h))) return { no: `${host} belongs to a site on a list of ${name} sites.` };
  }
  return null;
}

/** The bot never goes knocking on private addresses. */
export function inside(ip) {
  if (net.isIPv6(ip)) {
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    return m ? inside(m[1]) : !/^[23]/.test(ip);
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 168 && b === 63) || (a === 198 && (b === 18 || b === 19));
}

const base = h => h.split('.').slice(-2).join('.');

export async function scan(link) {
  let u;
  try { u = new URL(link); } catch { return { no: 'That link is broken.' }; }
  const first = u.hostname;
  for (let hop = 0; ; hop++) {
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (u.protocol !== 'https:' || u.username || u.port) return { no: `${link} isn't a normal https link.` };
    if (net.isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.')) return { no: `${host} isn't a real website.` };
    const l = await listed(host);
    if (l) return l;
    if (/\.(exe|msi|scr|bat|cmd|ps1|vbs|jar|apk|dmg|pkg|iso|zip|rar|7z)$/i.test(u.pathname)) return { look: `${link} downloads a file` };
    if (hop >= 5) return { no: `${link} keeps sending people somewhere else.` };
    let r;
    try {
      if (!process.env.QUACK_TEST_SITE && (await dns.lookup(host, { all: true })).some(x => inside(x.address))) return { no: `${host} isn't a real website.` };
      r = await fetch(process.env.QUACK_TEST_SITE ? `${process.env.QUACK_TEST_SITE}/${host}${u.pathname}` : u, {
        redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; Quackipedia link check)', accept: 'text/html' },
      });
    } catch { return { look: `I couldn't open ${host}` }; }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      await r.body?.cancel();
      try { u = new URL(r.headers.get('location'), u); } catch { return { no: 'That link is broken.' }; }
      continue;
    }
    if (!r.ok) { await r.body?.cancel(); return { look: `${host} didn't let me look (${r.status})` }; }
    if (!/text\/html/i.test(r.headers.get('content-type') || '')) { await r.body?.cancel(); return { look: `${link} isn't a normal page` }; }
    let html = '';
    const dec = new TextDecoder();
    try { for await (const c of r.body) { html += dec.decode(c, { stream: true }); if (html.length > 6e5) break; } } catch { /* what came is enough */ }
    const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;|&rsquo;|’/g, "'").replace(/\s+/g, ' ');
    for (const [re, enough, what] of SMELLS) {
      if (new Set((text.match(re) || []).map(x => x.toLowerCase())).size >= enough) return { no: `${host} looks like ${what}.` };
    }
    // A short link can be pointed somewhere else tomorrow.
    if (base(host) !== base(first)) return { look: `${first} sends people to ${host}` };
    return {};
  }
}
