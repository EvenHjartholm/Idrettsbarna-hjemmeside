/**
 * Samtykke til sporing.
 *
 * Google Analytics, Google Ads og Meta-pikselen lå før som faste skript i
 * index.html. De lastet ved hver sidelasting, før noen hadde sagt ja. Etter
 * ekomloven må slike informasjonskapsler ha samtykke først.
 *
 * Nå ligger de her, og lastes bare når noen har sagt ja. Sier de nei, eller
 * ikke noe i det hele tatt, kjøres ingenting — og da finnes verken gtag eller
 * fbq i nettleseren. Sporingskallene rundt i koden sjekker at funksjonen
 * finnes før de brukes, så de blir stille av seg selv.
 *
 * Valget huskes i localStorage. Det er per nettleser, ikke per person, og det
 * er riktig her: samtykket gjelder akkurat den enheten kapslene settes på.
 */

/**
 * 'ja' og 'nei' gjelder alt. 'statistikk' og 'annonser' kommer fra «Tilpass»
 * i banneret (31.12.2026): da er bare den ene delen godtatt.
 *   statistikk → Google Analytics
 *   annonser   → Google Ads og Meta-pikselen
 */
export type Samtykke = 'ja' | 'nei' | 'statistikk' | 'annonser';

const NOKKEL = 'idrettsbarna_samtykke';

/** Målinger som lastes når noen har sagt ja. */
const GA_ID = 'G-ZS8S8BG927';
const GOOGLE_ADS_ID = 'AW-876796903';
const META_PIKSEL_ID = '275364239776475';

/** Under prerendering finnes ingen nettleser. Da skal ingenting skje. */
const iNettleser = () => typeof window !== 'undefined' && typeof document !== 'undefined';

/**
 * Velkomstsidene har navn i adressen: ?barn=, ?foresatt=, kurs, dag og tid.
 * De kommer fra lenker i e-postene våre. Google og Meta leser hele adressen
 * av seg selv, så her lastes de ikke i det hele tatt, og det sendes ingen
 * sidevisning — heller ikke når noen har sagt ja.
 */
export function erVelkomstside(sti?: string): boolean {
    if (!iNettleser() && sti === undefined) return false;
    return (sti ?? window.location.pathname).startsWith('/velkommen');
}

/**
 * Det eneste fra adressen som får følge med til Google: hvilken annonse
 * eller kampanje noen kom fra. Alt annet i spørredelen kuttes, så et navn
 * eller en e-postadresse i en lenke aldri havner i en måling.
 */
const TILLATTE_PARAMETERE = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id',
    'gclid', 'gbraid', 'wbraid', 'fbclid',
];

/** Adressen slik den sendes i målinger: sti pluss kampanjemerking. */
export function renAdresse(): { adresse: string; sti: string } {
    const inn = new URLSearchParams(window.location.search);
    const ut = new URLSearchParams();
    for (const n of TILLATTE_PARAMETERE) {
        const v = inn.get(n);
        if (v) ut.set(n, v);
    }
    const q = ut.toString();
    const sti = window.location.pathname + (q ? '?' + q : '');
    return { adresse: window.location.origin + sti, sti };
}

/**
 * Hva brukeren har svart, eller null om de ikke har tatt stilling ennå.
 *
 * Leses i try/catch: i privat vindu eller med blokkerte informasjonskapsler
 * kan localStorage kaste. Da behandles det som «ikke svart», og vi sporer
 * ingenting.
 */
export function hentSamtykke(): Samtykke | null {
    if (!iNettleser()) return null;
    try {
        const lagret = window.localStorage.getItem(NOKKEL);
        return lagret === 'ja' || lagret === 'nei' || lagret === 'statistikk' || lagret === 'annonser' ? lagret : null;
    } catch {
        return null;
    }
}

/** Sant bare når brukeren aktivt har sagt ja til alt. */
export function harSagtJa(): boolean {
    return hentSamtykke() === 'ja';
}

/** Sant når Google Analytics er godtatt. */
export function tillaterStatistikk(): boolean {
    const s = hentSamtykke();
    return s === 'ja' || s === 'statistikk';
}

/** Sant når annonsemåling hos Google Ads og Meta er godtatt. */
export function tillaterAnnonser(): boolean {
    const s = hentSamtykke();
    return s === 'ja' || s === 'annonser';
}

/**
 * Informasjonskapslene Google og Meta setter, og som skal vekk når noen
 * sier nei. Navnene er faste hos leverandørene; _ga_* får en målings-id
 * bakpå og fanges av prefikset.
 */
const STATISTIKKAPSLER = ['_ga', '_gid'];
const ANNONSEKAPSLER = ['_fbp', '_fbc', '_gcl_au', '_gcl_aw'];
const STATISTIKKPREFIKS = ['_ga_'];

/**
 * Sletter kapslene Google og Meta har satt.
 *
 * Å slutte å laste skriptene er ikke nok. Sier noen nei etter først å ha
 * sagt ja — eller ombestemmer seg senere — ligger kapslene igjen, og Meta
 * kan fortsatt kjenne igjen nettleseren på enhver annen side med pikselen.
 * Et tilbaketrukket samtykke skal virke.
 *
 * Kapslene er satt på toppdomenet, så de må slettes både på verten og på
 * .domenet. Ellers blir de stående.
 */
function slettSporingskapsler(hvilke: 'alle' | 'statistikk' | 'annonser' = 'alle'): void {
    if (!iNettleser()) return;
    const SPORINGSKAPSLER = [
        ...(hvilke !== 'annonser' ? STATISTIKKAPSLER : []),
        ...(hvilke !== 'statistikk' ? ANNONSEKAPSLER : []),
    ];
    const SPORINGSPREFIKS = hvilke !== 'annonser' ? STATISTIKKPREFIKS : [];
    const vert = window.location.hostname;
    const domener = [vert, '.' + vert, '.' + vert.replace(/^www\./, '')];
    const navn = document.cookie
        .split(';')
        .map(c => c.trim().split('=')[0])
        .filter(n => SPORINGSKAPSLER.includes(n) || SPORINGSPREFIKS.some(p => n.startsWith(p)));

    for (const n of new Set(navn)) {
        for (const d of new Set(domener)) {
            document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=${d}`;
        }
        document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
}

/** Lagrer svaret. Sier de ja lastes sporerne; sier de nei ryddes kapslene. */
export function settSamtykke(svar: Samtykke): void {
    if (!iNettleser()) return;
    try {
        window.localStorage.setItem(NOKKEL, svar);
    } catch {
        // Kan ikke lagres i privat vindu. Sporerne lastes likevel for denne
        // økta hvis de sa ja — spørsmålet kommer bare igjen neste gang.
    }
    if (svar === 'nei') {
        slettSporingskapsler();
        return;
    }
    // Er bare den ene delen godtatt, ryddes kapslene til den andre.
    if (svar === 'statistikk') slettSporingskapsler('annonser');
    if (svar === 'annonser') slettSporingskapsler('statistikk');
    lastSporere(svar);
    // Siden de står på er ikke talt ennå — sporerne fantes ikke da den
    // ble åpnet.
    sendSidevisning();
}

/**
 * Lar brukeren ombestemme seg. Svaret glemmes, kapslene ryddes, og
 * banneret kommer opp igjen ved neste sidelasting.
 *
 * Kapslene ryddes også her: å nullstille betyr at det ikke foreligger noe
 * samtykke akkurat nå, og da skal det heller ikke ligge sporingskapsler
 * igjen. Sier de ja på nytt, settes friske.
 */
export function nullstillSamtykke(): void {
    if (!iNettleser()) return;
    try {
        window.localStorage.removeItem(NOKKEL);
    } catch {
        // ignorer
    }
    slettSporingskapsler();
}

let lastet = false;
/** Om Google Analytics er satt opp i denne økta. */
let statistikkLastet = false;

function ryddAdressefeltet(): void {
    try {
        const { sti } = renAdresse();
        if (sti !== window.location.pathname + window.location.search) {
            // Samme history.state som før — ruteren har sin egen nøkkel der.
            window.history.replaceState(window.history.state, '', sti + window.location.hash);
        }
    } catch {
        // Kan ikke adressen ryddes, lastes sporerne likevel. Velkomstsidene
        // er uansett holdt utenfor.
    }
}

/**
 * Laster Google Analytics, Google Ads og Meta-pikselen.
 *
 * Kalles bare når samtykket er gitt — enten ved klikk, eller ved
 * sidelasting hvis brukeren sa ja tidligere.
 */
export function lastSporere(svar: Samtykke | null = hentSamtykke()): void {
    if (!iNettleser() || lastet || erVelkomstside()) return;
    // Svaret tas inn som argument fordi det ikke alltid lar seg lagre
    // (privat vindu). Da gjelder klikket for denne økta likevel.
    const statistikk = svar === 'ja' || svar === 'statistikk';
    const annonser = svar === 'ja' || svar === 'annonser';
    if (!statistikk && !annonser) return;
    lastet = true;
    statistikkLastet = statistikk;

    // Google Ads og Meta leser adressefeltet selv, uansett hva vi sender
    // dem. Derfor ryddes adressefeltet før de lastes: kampanjemerkingen
    // blir stående, alt annet i spørredelen fjernes. Ingen sider utenom
    // velkomstsidene bruker spørredelen til noe, så ingenting går tapt.
    ryddAdressefeltet();

    // ── Google Analytics og Google Ads ──
    const gaSkript = document.createElement('script');
    gaSkript.async = true;
    gaSkript.src = `https://www.googletagmanager.com/gtag/js?id=${statistikk ? GA_ID : GOOGLE_ADS_ID}`;
    document.head.appendChild(gaSkript);

    const w = window as any;
    w.dataLayer = w.dataLayer || [];
    // Må være `arguments`, ikke en vanlig liste. Googles skript behandler
    // bare arguments-objekter i dataLayer; en liste blir liggende ulest.
    // Fra 18.10.2026 til 02.12.2026 sto det `...args` og `push(args)` her,
    // og da gikk ingen måling til Google — heller ikke for dem som sa ja.
    const gtag: any = function () {
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer.push(arguments);
    };
    w.gtag = gtag;
    gtag('js', new Date());
    // send_page_view: false — sidevisningene sendes fra sendSidevisning(),
    // med en adresse vi selv har renset. Ellers sender Google hele
    // adressen av seg selv.
    if (statistikk) gtag('config', GA_ID, { send_page_view: false });
    if (annonser) gtag('config', GOOGLE_ADS_ID);

    // Meta-pikselen hører til annonsemålingen.
    if (!annonser) return;

    // ── Meta-pikselen ──
    // Samme oppstartskode som Meta oppgir, skrevet om så den leses.
    const fbq: any = function (...args: any[]) {
        fbq.callMethod ? fbq.callMethod.apply(fbq, args) : fbq.queue.push(args);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    // Pikselen sender ellers en sidevisning selv hver gang adressen
    // endres, og overser dem vi sender. Vi vil ha det motsatt: bare våre
    // egne, fra sendSidevisning(), én per side og aldri på velkomstsidene.
    fbq.disablePushState = true;
    fbq.allowDuplicatePageViews = true;
    w.fbq = fbq;
    w._fbq = fbq;

    const metaSkript = document.createElement('script');
    metaSkript.async = true;
    metaSkript.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(metaSkript);

    fbq('init', META_PIKSEL_ID);
}

let sistSendt: string | null = null;

/**
 * Sender én sidevisning til Google Analytics og Meta.
 *
 * Kalles når adressen endres, og én gang rett etter at noen har sagt ja.
 * Gjør ingenting uten samtykke (da finnes verken gtag eller fbq), og
 * ingenting på velkomstsidene. Samme side sendes ikke to ganger på rad.
 */
export function sendSidevisning(): void {
    if (!iNettleser() || erVelkomstside()) return;
    const w = window as any;
    // Sidevisningen til Google er statistikk. Er bare annonser godtatt,
    // sendes den ikke.
    const harGtag = statistikkLastet && typeof w.gtag === 'function';
    const harFbq = typeof w.fbq === 'function';
    if (!harGtag && !harFbq) return;

    const { adresse, sti } = renAdresse();
    if (adresse === sistSendt) return;
    sistSendt = adresse;

    if (harGtag) {
        w.gtag('event', 'page_view', {
            page_location: adresse,
            page_path: sti,
            page_title: document.title,
        });
    }
    if (harFbq) w.fbq('track', 'PageView');
}

/**
 * Kjøres ved oppstart. Har brukeren sagt ja før, lastes sporerne uten at de
 * må svare på nytt.
 */
export function lastSporereHvisSamtykket(): void {
    if (tillaterStatistikk() || tillaterAnnonser()) lastSporere();
}
