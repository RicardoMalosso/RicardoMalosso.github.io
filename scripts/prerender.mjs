import fs from 'node:fs';
import path from 'node:path';
import { serializeSnapshot } from './html-snapshot.mjs';
import { render, routes, routeMetadata, publicPath, alternatePath, siteUrl, content } from '../.ssr/entry-server.js';
const template = fs.readFileSync('dist/index.html', 'utf8');
const escape = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const absolute = route => siteUrl + publicPath(route);
function page(route, notFound = false) {
  const [locale, section, slug] = route.split('/').filter(Boolean);
  const entry = content.find(e => e.locale === locale && e.section === section && e.slug === slug);
  const assets = {};
  for (const file of Object.values(entry?.player?.subtitles ?? {})) {
    const releaseFile = path.join('.content-release', file);
    assets[file] = fs.readFileSync(fs.existsSync(releaseFile) ? releaseFile : path.join('public',file),'utf8');
  }
  // JSON is inert; escape '<' so user text cannot terminate the script element.
  const snapshot = Object.keys(assets).length ? `<script id="content-lyrics-snapshot" type="application/json">${serializeSnapshot(assets)}</script>` : '';
  const meta = routeMetadata(route);
  const alternates = ['pt-br', 'en'].map(locale => ({ locale, route: route === '/' ? `/${locale}/` : alternatePath(route, locale).split('?')[0] }));
  const seo = `${notFound ? '<meta name="robots" content="noindex"/>' : `<link rel="canonical" href="${absolute(route)}"/>`}<meta property="og:type" content="website"/><meta property="og:title" content="${escape(meta.title)}"/><meta property="og:description" content="${escape(meta.description)}"/><meta property="og:url" content="${absolute(route)}"/>` + alternates.map(x => `<link rel="alternate" hreflang="${x.locale === 'en' ? 'en' : 'pt-BR'}" href="${absolute(x.route)}"/>`).join('');
  return template.replace('<body>', notFound ? '<body data-not-found>' : '<body>').replace('__LANG__', meta.locale === 'en' ? 'en' : 'pt-BR').replace('__TITLE__', () => escape(meta.title)).replace('__DESCRIPTION__', () => escape(meta.description)).replace('__SEO__', () => seo).replace('</head>', () => snapshot + '</head>').replace('<!--app-html-->', () => render(route, assets));
}
for (const route of routes) {
  const output = path.join('dist', route, 'index.html');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, page(route));
}
const legacyRedirect = String.raw`<script>if (/^\/pacblog(?:\/|$)/i.test(location.pathname)) location.replace(location.pathname.replace(/^\/pacblog(?=\/|$)/i, '').replace(/^$/, '/') + location.search + location.hash);</script>`;
fs.writeFileSync('dist/404.html', page('/pt-br/page-not-found/', true).replace('<head>', '<head>' + legacyRedirect));
function writeRedirect(from, route) {
  const target = publicPath(route);
  const output = path.join('dist', from, 'index.html');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<title>Page moved</title>
<link rel="canonical" href="${escape(absolute(route))}"/>
<meta name="robots" content="noindex"/>
<script>location.replace(${JSON.stringify(target)} + location.search + location.hash);</script>
<noscript><meta http-equiv="refresh" content="0;url=${escape(target)}"/></noscript>
</head><body><p>This page has moved. <a href="${escape(target)}">Continue to the page</a>.</p></body></html>`);
}
for (const route of routes) {
  writeRedirect('/PacBlog' + route, route);
  if (/^\/(en|pt-br)\/experiments\//.test(route)) {
    writeRedirect(route.replace('/experiments/', '/examples/'), route);
  }
}
fs.writeFileSync('dist/.nojekyll', '');
fs.writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${routes.map(route => `<url><loc>${absolute(route)}</loc></url>`).join('')}</urlset>`);
fs.writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\nSitemap: ${absolute('/sitemap.xml')}\n`);
console.log(`Prerendered ${routes.length} pages + 404, sitemap, and robots.txt.`);

// Public login shell only; protected data is fetched after server authorization.
fs.mkdirSync('dist/admin', {recursive:true});
fs.writeFileSync('dist/admin/index.html', template.replace('__LANG__','en').replace('__TITLE__','content studio · ricardo malosso').replace('__DESCRIPTION__','Private content management').replace('__SEO__','<meta name="robots" content="noindex,nofollow"/>').replace('<!--app-html-->',''));

if(fs.existsSync('.content-release/publication.json')) {
 fs.rmSync('dist/lyrics',{recursive:true,force:true});
 fs.cpSync('.content-release/lyrics','dist/lyrics',{recursive:true});
 fs.copyFileSync('.content-release/publication.json','dist/publication.json');
}
