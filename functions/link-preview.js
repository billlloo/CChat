// Hyperlink 預覽：攞 Open Graph 資料。防 SSRF：只准 http/https、
// 擋 localhost/私有 IP（DNS 解析後逐個檢查）、轉址上限、大小上限、timeout。
const dns = require('dns').promises;
const net = require('net');

function extractFirstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  return m[0].replace(/[)\].,，。；;：:！!？?]+$/u, '');
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0
      || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)
      || (p[0] === 192 && p[1] === 168)
      || (p[0] === 169 && p[1] === 254)
      || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
      || p[0] >= 224;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    return v === '::1' || v === '::' || v.startsWith('fe8') || v.startsWith('fe9')
      || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('fc') || v.startsWith('fd')
      || v.startsWith('::ffff:127.') || v.startsWith('::ffff:10.') || v.startsWith('::ffff:192.168.');
  }
  return true; // 唔識嘅格式當唔安全
}

async function assertSafeUrl(urlStr) {
  const url = new URL(urlStr);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('bad protocol');
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('blocked host');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('private ip');
    return url;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) throw new Error('private ip');
  return url;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/\s+/g, ' ').trim();
}

function parseOpenGraph(html, baseUrl) {
  const meta = {};
  const re = /<meta\s+[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const key = (tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const content = (tag.match(/content\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (key && content !== undefined && !(key.toLowerCase() in meta)) {
      meta[key.toLowerCase()] = decodeEntities(content);
    }
  }
  const titleTag = decodeEntities((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '');
  let image = meta['og:image'] || meta['twitter:image'] || '';
  if (image) {
    try {
      const resolved = new URL(image, baseUrl);
      image = resolved.protocol === 'https:' ? resolved.href : '';
    } catch { image = ''; }
  }
  const title = (meta['og:title'] || meta['twitter:title'] || titleTag || '').slice(0, 200);
  const description = (meta['og:description'] || meta['twitter:description'] || meta.description || '').slice(0, 300);
  return { title, description, image };
}

async function fetchPreview(urlStr) {
  let current = urlStr;
  for (let hop = 0; hop <= 3; hop += 1) {
    const url = await assertSafeUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res;
    try {
      res = await fetch(url.href, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CChatLinkPreview/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
    } finally { clearTimeout(timer); }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc || hop === 3) throw new Error('redirect');
      current = new URL(loc, url.href).href;
      continue;
    }
    if (!res.ok) throw new Error('http ' + res.status);
    const type = res.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml/i.test(type)) throw new Error('not html');
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 512 * 1024) { await reader.cancel(); break; }
      chunks.push(value);
    }
    const html = Buffer.concat(chunks).toString('utf8');
    const og = parseOpenGraph(html, url.href);
    if (!og.title && !og.description && !og.image) throw new Error('no og');
    return {
      status: 'ok',
      url: urlStr,
      domain: url.hostname.replace(/^www\./, ''),
      title: og.title || url.hostname,
      description: og.description,
      image: og.image,
    };
  }
  throw new Error('redirect');
}

module.exports = { extractFirstUrl, isPrivateIp, assertSafeUrl, parseOpenGraph, fetchPreview };
