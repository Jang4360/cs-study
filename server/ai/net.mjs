// Outbound fetch for the batch and the admin generator (OCI-1 only).
// Guards (NEON review 2026-11-25): https only; refuse hosts that resolve to loopback / private / link-local /
// CGNAT (Tailscale 100.64.0.0/10) / metadata addresses; follow redirects by hand and re-check every hop;
// cap the body size. A feed item can therefore never make the admin read an internal page into an article.
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function ipv4ToInt(ip) {
  return ip.split('.').reduce((n, x) => (n << 8) + Number(x), 0) >>> 0;
}
const V4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0]);

export function isPublicAddress(ip) {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return !V4_BLOCKS.some(([base, mask]) => ((n & mask) >>> 0) === base);
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === '::' || s === '::1') return false;
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    // WHATWG URL writes [::ffff:127.0.0.1] as ::ffff:7f00:1 (NEON review 2026-11-25): decode the two hextets
    const hex = s.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const n = (parseInt(hex[1], 16) << 16 | parseInt(hex[2], 16)) >>> 0;
      return isPublicAddress([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
    }
    // other v4-embedding / special prefixes: any ::ffff: form left, NAT64 64:ff9b::/96, discard 100::/64, docs 2001:db8::/32
    if (/^::ffff:/.test(s) || /^64:ff9b:/.test(s) || /^100::/.test(s) || /^100:0:0:0:/.test(s) || /^2001:db8:/.test(s)) return false;
    return !/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s);
  }
  return false;
}

async function assertPublicHttps(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`bad url: ${raw}`);
  }
  if (u.protocol !== 'https:') throw new Error(`only https is fetched: ${u.protocol}`);
  if (u.username || u.password) throw new Error('credentials in url refused');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.length === 0 || !addrs.every((a) => isPublicAddress(a.address))) throw new Error(`refused non-public host: ${host}`);
  return u;
}

async function readCapped(res, max) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error(`response larger than ${max} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** @returns {Promise<{ status: number, body: string, url: string }>} */
export async function safeFetchText(url, { userAgent = 'cs-study-insights-batch/1.0', timeoutMs = 20000, maxBytes = MAX_BYTES } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const u = await assertPublicHttps(current);
      const res = await fetch(u, { headers: { 'User-Agent': userAgent, Accept: '*/*' }, redirect: 'manual', signal: ctl.signal });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        await res.body?.cancel();
        current = new URL(res.headers.get('location'), u).toString();
        continue;
      }
      return { status: res.status, body: await readCapped(res, maxBytes), url: u.toString() };
    }
    throw new Error('too many redirects');
  } finally {
    clearTimeout(t);
  }
}
