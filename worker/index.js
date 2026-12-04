/**
 * Worker für floppa3d.de: nimmt das Kontaktformular (POST /api/kontakt) an und schickt es per SMTP
 * an das IONOS-Postfach. Alles andere liefert Cloudflare direkt aus den statischen Dateien aus
 * (run_worker_first nur für /api/*).
 *
 * Datenschutz: Es wird nichts gespeichert und nichts mit Formularinhalten, Namen, Adressen oder
 * IPs geloggt. Fehlermeldungen enthalten nur Schritt und Statuscode.
 */
import { connect } from 'cloudflare:sockets';

const MAX_BODY = 20 * 1024;
const GESAMT_ZEITLIMIT_MS = 10000;
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const enc = new TextEncoder();
const dec = new TextDecoder();

function weiter(ziel) {
  return new Response(null, { status: 303, headers: { Location: ziel, 'Cache-Control': 'no-store' } });
}
const fehler = (grund) => weiter(`/kontakt-fehler.html?grund=${grund}`);

/** Steuerzeichen (CR, LF, NUL, ...) entfernen, damit nichts in Kopfzeilen einbrechen kann. */
const ohneSteuerzeichen = (s) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();

function base64Utf8(text) {
  const bytes = enc.encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** RFC 2047 "encoded-word"; lange Texte werden auf mehrere Wörter à höchstens ~45 Byte verteilt. */
function kopfzeilenText(text) {
  const zeichen = Array.from(text);
  const teile = [];
  let aktuell = '';
  let bytes = 0;
  for (const z of zeichen) {
    const n = enc.encode(z).length;
    if (bytes + n > 45) { teile.push(aktuell); aktuell = ''; bytes = 0; }
    aktuell += z;
    bytes += n;
  }
  if (aktuell) teile.push(aktuell);
  return teile.map((t) => `=?UTF-8?B?${base64Utf8(t)}?=`).join('\r\n ');
}

function umbrechen76(b64) {
  return b64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

function baueNachricht({ von, an, name, email, subject, message }) {
  const jetzt = new Date();
  const zeitpunkt = jetzt.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'full', timeStyle: 'medium' });
  const koerper = [
    `Name: ${name}`,
    `E-Mail: ${email}`,
    `Betreff: ${subject}`,
    '',
    'Nachricht:',
    message,
    '',
    `Gesendet über das Kontaktformular am ${zeitpunkt} (Europe/Berlin)`,
  ].join('\r\n');
  const id = `${Date.now().toString(36)}.${crypto.randomUUID()}@floppa3d.de`;
  const kopf = [
    `From: ${kopfzeilenText('Floppa3D Kontaktformular')} <${von}>`,
    `To: <${an}>`,
    `Reply-To: ${kopfzeilenText(name)} <${email}>`,
    `Subject: ${kopfzeilenText('[Kontakt] ' + subject)}`,
    `Date: ${jetzt.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ].join('\r\n');
  return `${kopf}\r\n\r\n${umbrechen76(base64Utf8(koerper))}\r\n`;
}

class SmtpFehler extends Error {}

/** Minimaler SMTP-Client über cloudflare:sockets. */
async function sendeMail(env, nachricht, absender, empfaenger) {
  const host = env.SMTP_HOST || 'smtp.ionos.de';
  const port = Number(env.SMTP_PORT) || 465;
  const sicher = (env.SMTP_SECURE || 'on') !== 'off';
  const socket = connect({ hostname: host, port }, { secureTransport: sicher ? 'on' : 'off', allowHalfOpen: false });
  let zeitgeber;
  const zeitlimit = new Promise((_, reject) => {
    zeitgeber = setTimeout(() => reject(new SmtpFehler('SMTP-Zeitüberschreitung')), GESAMT_ZEITLIMIT_MS);
  });

  const lauf = async () => {
    const writer = socket.writable.getWriter();
    const reader = socket.readable.getReader();
    let puffer = '';

    /** Liest eine vollständige (ggf. mehrzeilige) Antwort und gibt den Code zurück. */
    const antwort = async () => {
      for (;;) {
        const zeilen = puffer.split('\r\n');
        // letzte Zeile unvollständig, falls kein CRLF am Ende
        const fertig = zeilen.slice(0, -1);
        const idx = fertig.findIndex((z) => /^\d{3} ?/.test(z) && (z.length === 3 || z[3] === ' '));
        if (idx !== -1) {
          const code = Number(fertig[idx].slice(0, 3));
          puffer = zeilen.slice(idx + 1).join('\r\n');
          return code;
        }
        const { value, done } = await reader.read();
        if (done) throw new SmtpFehler('SMTP-Verbindung vorzeitig beendet');
        puffer += dec.decode(value, { stream: true });
      }
    };
    const sende = (text) => writer.write(enc.encode(text + '\r\n'));
    const schritt = async (name, befehl, erwartet) => {
      if (befehl !== null) await sende(befehl);
      const code = await antwort();
      if (code !== erwartet) throw new SmtpFehler(`SMTP-Fehler beim Schritt ${name}, Code ${code}`);
    };

    await schritt('Begrüßung', null, 220);
    await schritt('EHLO', 'EHLO floppa3d.de', 250);
    await schritt('AUTH', 'AUTH LOGIN', 334);
    await schritt('Benutzer', base64Utf8(env.SMTP_USER), 334);
    await schritt('Passwort', base64Utf8(env.SMTP_PASS), 235);
    await schritt('MAIL FROM', `MAIL FROM:<${absender}>`, 250);
    await schritt('RCPT TO', `RCPT TO:<${empfaenger}>`, 250);
    await schritt('DATA', 'DATA', 354);
    // Zeilen, die mit "." beginnen, verdoppeln (Dot-Stuffing); Base64 enthält keine, aber sicher ist sicher
    const daten = nachricht.replace(/^\./gm, '..');
    await sende(daten + '.');
    const code = await antwort();
    if (code !== 250) throw new SmtpFehler(`SMTP-Fehler beim Schritt Senden, Code ${code}`);
    try { await sende('QUIT'); } catch { /* egal */ }
  };

  try {
    await Promise.race([lauf(), zeitlimit]);
  } finally {
    clearTimeout(zeitgeber);
    try { await socket.close(); } catch { /* egal */ }
  }
}

async function kontakt(request, env) {
  // Herkunft prüfen
  const erlaubt = new Set(['https://floppa3d.de']);
  for (const o of (env.ERLAUBTE_ORIGINS || '').split(',')) if (o.trim()) erlaubt.add(o.trim());
  if (!erlaubt.has(request.headers.get('Origin') || '')) return new Response('Herkunft nicht erlaubt', { status: 403 });

  const typ = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (typ !== 'application/x-www-form-urlencoded') return new Response('Inhaltstyp nicht erlaubt', { status: 415 });
  const laenge = Number(request.headers.get('Content-Length'));
  if (laenge > MAX_BODY) return fehler('eingabe');

  // Anfragen pro IP begrenzen (Binding fehlt lokal: weitermachen)
  if (env.KONTAKT_LIMIT) {
    try {
      const { success } = await env.KONTAKT_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unbekannt' });
      if (!success) return fehler('limit');
    } catch { /* Begrenzung nicht verfügbar: weitermachen */ }
  }

  // Body mit hartem Limit lesen (Content-Length kann fehlen oder lügen)
  let roh = '';
  try {
    const reader = request.body.getReader();
    let summe = 0;
    const teile = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      summe += value.length;
      if (summe > MAX_BODY) { await reader.cancel(); return fehler('eingabe'); }
      teile.push(value);
    }
    const alle = new Uint8Array(summe);
    let pos = 0;
    for (const t of teile) { alle.set(t, pos); pos += t.length; }
    roh = dec.decode(alle);
  } catch {
    return fehler('eingabe');
  }
  const form = new URLSearchParams(roh);
  const feld = (n) => (form.get(n) ?? '').trim();

  // Honeypot: Bots sehen "Erfolg", es wird nichts gesendet
  if (feld('f3d_leer') !== '') return weiter('/kontakt-gesendet.html');

  const name = ohneSteuerzeichen(feld('name'));
  const email = ohneSteuerzeichen(feld('email'));
  const subject = ohneSteuerzeichen(feld('subject'));
  const message = feld('message').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\n/g, '\r\n');
  const [nameL, subjectL, messageL] = [Array.from(name).length, Array.from(subject).length, Array.from(message).length];
  if (nameL < 1 || nameL > 100 || subjectL < 1 || subjectL > 150 || messageL < 1 || messageL > 5000
    || email.length > 254 || !EMAIL_RE.test(email)) return fehler('eingabe');

  if (!env.SMTP_USER || !env.SMTP_PASS) {
    console.error('Kontaktformular: SMTP-Zugangsdaten nicht gesetzt');
    return fehler('versand');
  }
  const empfaenger = env.KONTAKT_EMPFAENGER || 'management@floppa3d.de';
  try {
    const mail = baueNachricht({ von: env.SMTP_USER, an: empfaenger, name, email, subject, message });
    await sendeMail(env, mail, env.SMTP_USER, empfaenger);
  } catch (e) {
    // nur feste Meldungen (Schritt, Code), nie Serverantworten oder Formulardaten
    console.error(e instanceof SmtpFehler ? e.message : 'SMTP-Verbindungsfehler');
    return fehler('versand');
  }
  return weiter('/kontakt-gesendet.html');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/kontakt') {
      if (request.method !== 'POST') return new Response('Methode nicht erlaubt', { status: 405, headers: { Allow: 'POST' } });
      return kontakt(request, env);
    }
    if (url.pathname.startsWith('/api/')) return new Response('Nicht gefunden', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
