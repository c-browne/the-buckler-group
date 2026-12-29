// Static SEO regression tests: metadata, canonicals, sitemap, robots, JSON-LD and internal links.
// Reads files only. No network access, form submissions or payments.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ORIGIN = 'https://thebucklergroup.com';
const SKIP = new Set(['node_modules', '.netlify', '.git', 'emails']); // emails/ holds templates, not pages
// Public but deliberately not promoted: a direct-link checkout page.
const INDEXABLE_NOT_IN_SITEMAP = new Set(['closed-session-access/index.html']);
// application-security.test.js requires every inline script on this form page to be JavaScript.
const NO_JSONLD = new Set(['participation.html']);

function walk(dir = '') {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(d => {
    if (SKIP.has(d.name)) return [];
    const rel = path.posix.join(dir, d.name);
    return d.isDirectory() ? walk(rel) : rel.endsWith('.html') ? [rel] : [];
  });
}
const pages = walk().map(file => {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  return { file, html, noindex: /<meta name="robots" content="noindex/.test(html) };
});
const indexable = pages.filter(p => !p.noindex);
const all = (html, re) => [...html.matchAll(re)].map(m => m[1]);
const urlFor = file => ORIGIN + '/' + file.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');
const sitemap = all(fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8'), /<loc>([^<]+)<\/loc>/g);
const jsonld = html => all(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g).map(s => JSON.parse(s));

function resolve(pathname) {
  const p = decodeURIComponent(pathname).replace(/^\//, '');
  return [p, p + '.html', path.posix.join(p, 'index.html')].find(c => {
    const full = path.join(ROOT, c);
    return c && fs.existsSync(full) && fs.statSync(full).isFile();
  });
}

test('each indexable page has one complete, self-consistent set of metadata', () => {
  for (const { file, html } of indexable) {
    for (const [name, re] of Object.entries({
      title: /<title>([^<]+)<\/title>/g, description: /<meta name="description" content="([^"]+)"/g,
      canonical: /<link rel="canonical" href="([^"]+)"/g, robots: /<meta name="robots" content="([^"]+)"/g,
      'og:title': /<meta property="og:title" content="([^"]+)"/g, 'og:url': /<meta property="og:url" content="([^"]+)"/g,
      'og:image': /<meta property="og:image" content="([^"]+)"/g, 'twitter:card': /<meta name="twitter:card" content="([^"]+)"/g,
      'twitter:image': /<meta name="twitter:image" content="([^"]+)"/g
    })) assert.equal(all(html, re).length, 1, `${file}: expected exactly one ${name}`);
    const url = urlFor(file);
    assert.equal(all(html, /rel="canonical" href="([^"]+)"/g)[0], url, file);
    assert.equal(all(html, /og:url" content="([^"]+)"/g)[0], url, file);
    const image = all(html, /og:image" content="([^"]+)"/g)[0];
    assert.ok(image.startsWith(ORIGIN) && resolve(image.slice(ORIGIN.length)), `${file}: ${image}`);
    const description = all(html, /name="description" content="([^"]+)"/g)[0];
    assert.ok(description.length >= 100 && description.length <= 175, `${file}: description is ${description.length} characters`);
    assert.equal((html.replace(/<template[\s\S]*?<\/template>/g, '').match(/<h1[\s>]/g) || []).length, 1, `${file}: h1`);
  }
});

test('titles and descriptions are unique across indexable pages', () => {
  for (const re of [/<title>([^<]+)<\/title>/g, /name="description" content="([^"]+)"/g]) {
    const values = indexable.map(p => all(p.html, re)[0]);
    assert.equal(new Set(values).size, values.length);
  }
});

test('the sitemap lists exactly the promoted indexable canonicals', () => {
  assert.equal(new Set(sitemap).size, sitemap.length);
  assert.deepEqual([...sitemap].sort(), indexable.filter(p => !INDEXABLE_NOT_IN_SITEMAP.has(p.file)).map(p => urlFor(p.file)).sort());
});

test('confirmation, survey, preview and legacy pages stay out of search', () => {
  for (const file of ['thank-you/index.html', 'inquiry-thank-you.html', 'assessment-thank-you.html', 'executive-assessment-thank-you.html',
    'grenada-post-session-survey.html', 'grenada-post-session-thank-you.html', 'grenada-post-session-email-preview.html',
    'assessment.html', 'TBG_Closed_Executive_Session_Consideration_Form.html', 'index-v8.html', 'institutional-preview.html',
    'curacao-participation/index.html', 'closed-session-access/success/index.html', 'closed-session-access/cancel/index.html'])
    assert.ok(pages.find(p => p.file === file)?.noindex, file);
});

test('robots.txt allows search discovery and does not block noindexed pages', () => {
  const robots = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.match(robots, /^User-agent: OAI-SearchBot$/m);
  assert.match(robots, /^Sitemap: https:\/\/thebucklergroup\.com\/sitemap\.xml$/m);
  assert.deepEqual(all(robots, /^Disallow: (.*)$/gm), ['/.netlify/functions/']);
  assert.doesNotMatch(robots, /^User-agent: (GPTBot|Google-Extended|CCBot|ClaudeBot)/m);
});

test('JSON-LD parses, resolves its references and matches visible content', () => {
  const defined = new Set(), used = [];
  for (const { file, html } of indexable) {
    const blocks = jsonld(html);
    if (NO_JSONLD.has(file)) { assert.equal(blocks.length, 0, file); continue; }
    assert.equal(blocks.length, 1, file);
    const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    const visit = node => {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node || typeof node !== 'object') return;
      if (node['@id']) Object.keys(node).length > 1 ? defined.add(node['@id']) : used.push([file, node['@id']]);
      Object.values(node).forEach(visit);
    };
    visit(blocks[0]['@graph']);
    for (const node of blocks[0]['@graph']) {
      const types = [].concat(node['@type']);
      if (types.includes('Article')) {
        const month = new Date(node.datePublished + '-15').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        assert.ok(text.includes(month), `${file}: ${month} is not visible`);
        assert.ok(text.includes(node.author['@id'].endsWith('browne') ? 'Christopher A. Browne' : 'The Buckler Group'), file);
      }
      if (types.includes('BreadcrumbList')) {
        assert.match(html, /aria-label="Breadcrumb"/, file);
        for (const item of node.itemListElement) assert.ok(resolve(new URL(item.item).pathname) || item.item === ORIGIN + '/', item.item);
      }
    }
  }
  for (const [file, id] of used) assert.ok(defined.has(id), `${file}: unresolved ${id}`);
});

test('Event markup covers only completed sessions and matches the session registry', () => {
  const { sessions } = require('../shared/session-registry.js');
  const events = indexable.flatMap(p => (jsonld(p.html)[0]?.['@graph'] || []).filter(n => n['@type'] === 'Event'));
  assert.equal(events.length, 2);
  for (const event of events) {
    const session = sessions.find(s => event.startDate.startsWith(s.date));
    assert.equal(session?.status, 'completed', event.name);
    assert.equal(event.about.name, session.name);
  }
});

test('internal links and assets resolve, and indexable pages link to extensionless URLs', () => {
  for (const { file, html } of pages) {
    for (const raw of all(html.replace(/<script(?! src)[\s\S]*?<\/script>/g, ''), /\s(?:href|src)="([^"]+)"/g)) {
      const url = new URL(raw.replace(/&amp;/g, '&'), urlFor(file));
      if (url.origin !== ORIGIN || url.pathname === '/' || url.pathname.startsWith('/.netlify/')) {
        if (url.origin === ORIGIN && url.pathname === '/' && url.hash)
          assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), new RegExp(`id="?${url.hash.slice(1)}["\\s>]`), `${file} -> ${raw}`);
        continue;
      }
      const target = resolve(url.pathname);
      assert.ok(target, `${file} -> ${raw}`);
      if (url.hash && target.endsWith('.html')) assert.ok(fs.readFileSync(path.join(ROOT, target), 'utf8').includes(`id="${url.hash.slice(1)}"`), `${file} -> ${raw}`);
    }
  }
  for (const { file, html } of indexable) assert.deepEqual(
    all(html, /<a\b[^>]*href="((?:https:\/\/thebucklergroup\.com)?\/[^"]*\.html[^"]*)"/g).filter(h => !/grenada-post-session/.test(h)), [], file);
});

test('conversion hooks make no requests and store or read no personal data', () => {
  const js = fs.readFileSync(path.join(ROOT, 'assets/tbg-events.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(js, /fetch|XMLHttpRequest|sendBeacon|cookie|localStorage|sessionStorage|\.value|location\.(search|href)|FormData|new Image/);
});
