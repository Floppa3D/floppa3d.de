// Konstanten der Seite — eine Quelle für Layout, Sitemap und JSON-LD.
export const SITE_URL = 'https://floppa3d.de';
// Standard-Vorschaubild (1200×630) und quadratisches Logo für die Organisation getrennt.
export const DEFAULT_OG_IMAGE = `${SITE_URL}/assets/og/home.png`;
export const DEFAULT_OG_ALT = 'Floppa3D – 3D-gedruckte Deko & Auftragsdruck, Made in Bavaria';
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const LOGO_URL = `${SITE_URL}/assets/logos/icon-512.png`;

// Hauptnavigation (Header, Desktop und Drawer)
export const NAV = [
  { href: '/shop.html', label: 'Shop' },
  { href: '/auftragsdruck.html', label: 'Auftragsdruck' },
  { href: '/about.html', label: 'Über uns' },
  { href: '/faq.html', label: 'FAQ' },
  { href: '/kontakt.html', label: 'Kontakt' },
];

// Google-Unternehmensprofil über die feste Knowledge-Graph-Kennung (share.google-Links leiten nur weiter).
export const GOOGLE_PROFIL_URL = 'https://www.google.com/search?kgmid=/g/11zy5234dy';
// Direktlink zum Bewertungsfenster (g.page/r/…/review). Noch leer: bis dahin führt der Knopf auf /hallo.html zum Profil.
export const GOOGLE_BEWERTUNG_URL = 'https://g.page/r/CTAi0v8Zl2KTEBM/review';

// Versandkosten inkl. USt, z. B. '4,90 €'. Leer = der Betrag steht nur im Etsy-Angebot;
// dann wird „zzgl. Versandkosten" als Link dorthin angezeigt. Gesetzt: „zzgl. 4,90 € Versand".
export const VERSANDKOSTEN = '';
