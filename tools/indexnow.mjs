/**
 * IndexNow: meldet alle URLs der Live-Sitemap an Bing, DuckDuckGo, Ecosia u. a.
 * Der Schlüssel steht als Dateiname (<schluessel>.txt, Inhalt = Schlüssel) in public/.
 * Nach einem Deploy mit geänderten Texten ausführen: npm run indexnow
 */
import fs from 'node:fs';
import path from 'node:path';

const HOST = 'floppa3d.de';
const SITEMAP = `https://${HOST}/sitemap.xml`;
const PUBLIC = path.join(import.meta.dirname, '..', 'public');

const datei = fs.readdirSync(PUBLIC).find((n) => /^[0-9a-f]{32}\.txt$/.test(n));
if (!datei) {
  console.error('✗ Keine Schlüsseldatei <32 Hex-Zeichen>.txt in public/ gefunden.');
  process.exit(1);
}
const key = datei.replace(/\.txt$/, '');
if (fs.readFileSync(path.join(PUBLIC, datei), 'utf8').trim() !== key) {
  console.error(`✗ Inhalt von public/${datei} stimmt nicht mit dem Dateinamen überein.`);
  process.exit(1);
}

const res = await fetch(SITEMAP);
if (!res.ok) {
  console.error(`✗ Sitemap nicht lesbar: ${res.status}`);
  process.exit(1);
}
const urlList = [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
if (!urlList.length) {
  console.error('✗ Sitemap enthält keine URLs.');
  process.exit(1);
}

const antwort = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${datei}`, urlList }),
});
// 200/202 = angenommen; 403 = Schlüsseldatei live noch nicht erreichbar; 422 = URLs passen nicht zum Host
console.log(`${antwort.ok ? '✓' : '✗'} IndexNow: ${urlList.length} URLs gesendet, Antwort ${antwort.status} ${antwort.statusText}`);
process.exit(antwort.ok ? 0 : 1);
