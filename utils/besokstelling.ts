/**
 * Teller alle besøk — også dem som sier nei til informasjonskapsler.
 *
 * Google Analytics og Meta lastes bare etter «Godta», så tallene der blir
 * alltid for lave. Her brukes Vercel Web Analytics, som ikke setter
 * informasjonskapsler og ikke lagrer noe på enheten. Vercel teller sider,
 * henvisende nettsted, land og mobil/PC, og kjenner igjen en besøkende i
 * inntil et døgn ut fra en hash av forespørselen. Ingen følges fra dag til
 * dag eller til andre nettsteder.
 *
 * Tre regler som gjelder alt som sendes herfra:
 *
 *  1. Aldri noe fra spørredelen i adressen. Velkomstsidene har navn der
 *     (?barn=, ?foresatt=), så hele spørredelen kuttes før noe sendes.
 *  2. Aldri navn, e-post, telefon eller opplysninger om barn. Hendelsene
 *     inneholder bare kursnavn og hvor besøket kom fra.
 *  3. Ingenting lagres i nettleseren. Hvor besøket kom fra huskes bare så
 *     lenge siden står åpen.
 *
 * Begrensninger det er greit å kjenne til når tallene leses:
 *
 *  - Kilden følger med til en søknad bare når den sendes i samme besøk.
 *    Kommer noen tilbake dagen etter og søker, står kilden som «direkte».
 *  - Annonseblokkere stopper noen besøk. Tallet er derfor litt for lavt,
 *    men det gjelder alle kilder likt.
 *  - Vercel viser ikke utm-parametere uten et tilleggskjøp. Derfor sender
 *    vi kilde og kampanje selv, i hendelsen «ankomst».
 */

import { inject, track, type BeforeSendEvent } from '@vercel/analytics';
import { erVelkomstside } from './samtykke';

let startet = false;
let kilde = 'direkte';
let kampanje = '';

/**
 * Gjør en verdi fra adressen trygg å sende: små bokstaver, bare ufarlige
 * tegn, og kort. Ser den ut som en e-postadresse eller et telefonnummer,
 * forkastes den helt — en kampanjelenke skal aldri kunne bære en person.
 */
function trygg(verdi: string | null, maks = 40): string {
    if (!verdi) return '';
    if (/@|\d{6,}/.test(verdi)) return 'ukjent';
    return verdi.toLowerCase().replace(/[^a-z0-9æøå_\-./:() ]/g, '').trim().slice(0, maks);
}

/** Hvor besøket kom fra, lest av henvisende nettsted. */
function fraHenviser(henviser: string): string {
    if (!henviser) return 'direkte';
    let vert = '';
    try {
        vert = new URL(henviser).hostname.replace(/^www\./, '');
    } catch {
        return 'direkte';
    }
    if (vert === window.location.hostname.replace(/^www\./, '')) return 'direkte';
    if (/(^|\.)google\./.test(vert)) return 'google-søk';
    if (/(^|\.)bing\.com$/.test(vert)) return 'bing-søk';
    if (/(^|\.)duckduckgo\.com$/.test(vert)) return 'duckduckgo-søk';
    if (/instagram\.com$/.test(vert)) return 'instagram';
    if (/facebook\.com$|(^|\.)fb\.(com|me)$/.test(vert)) return 'facebook';
    if (/idrettsbarna-portal|portal\.idrettsbarna/.test(vert)) return 'portalen';
    return trygg(vert);
}

/**
 * Bestemmer kilden én gang, når siden lastes.
 *
 * Rekkefølgen er valgt slik at det vi selv har merket vinner: utm-merking
 * først, så Googles og Metas klikk-id, og til slutt henvisende nettsted.
 * Et klikk på en Google-annonse og et vanlig Google-søk har samme
 * henviser — det er bare gclid som skiller dem.
 */
function finnKilde(): void {
    const p = new URLSearchParams(window.location.search);
    kampanje = trygg(p.get('utm_campaign'));
    const utmKilde = trygg(p.get('utm_source'));
    const utmMedium = trygg(p.get('utm_medium'));

    if (utmKilde) {
        kilde = utmMedium ? `${utmKilde}/${utmMedium}`.slice(0, 40) : utmKilde;
    } else if (p.has('gclid') || p.has('gbraid') || p.has('wbraid')) {
        kilde = 'google-annonse';
    } else if (p.has('fbclid')) {
        // fbclid henger på alle lenker ut fra Facebook og Instagram, både
        // annonser og vanlige innlegg. Annonser skilles ut med utm-merking.
        kilde = /instagram/.test(document.referrer) ? 'instagram' : 'facebook';
    } else {
        kilde = fraHenviser(document.referrer);
    }
}

/** Kutter spørredelen. Bare stien sendes til Vercel. */
function rens(hendelse: BeforeSendEvent): BeforeSendEvent | null {
    try {
        const u = new URL(hendelse.url, window.location.origin);
        return { ...hendelse, url: u.origin + u.pathname };
    } catch {
        // Kan vi ikke lese adressen, sender vi heller ingenting.
        return null;
    }
}

/** Kjøres én gang ved oppstart, fra index.tsx. Bare i nettleseren. */
export function startBesokstelling(): void {
    if (startet || typeof window === 'undefined') return;
    startet = true;

    finnKilde();
    inject({
        beforeSend: rens,
        mode: import.meta.env.DEV ? 'development' : 'production',
        debug: import.meta.env.DEV,
    });

    // Velkomstsidene leses av kunder som alt har plass. De telles som
    // sidevisninger, men ikke som ankomster — ellers drukner kildene til
    // nye besøkende i lenker fra våre egne e-poster.
    if (!erVelkomstside()) {
        track('ankomst', { kilde, kampanje: kampanje || 'ingen' });
    }
}

/** Hvor dette besøket kom fra. Brukes av skjemaene. */
export function hentKilde(): string {
    return kilde;
}

/** Noen åpnet påmeldingsskjemaet. */
export function tellSkjemaApnet(kurs: string): void {
    if (!startet) return;
    track('skjema_apnet', { kurs: trygg(kurs, 60) || 'ukjent', kilde });
}

/** En søknad ble sendt og lagret. */
export function tellSoknadSendt(kurs: string): void {
    if (!startet) return;
    track('soknad_sendt', { kurs: trygg(kurs, 60) || 'ukjent', kilde });
}

/** Kontaktskjemaet ble sendt. */
export function tellKontaktSendt(): void {
    if (!startet) return;
    track('kontakt_sendt', { kilde });
}
