import { useCallback, useEffect, useRef } from 'react';

/**
 * Robotsjekk på påmeldingen, med Cloudflare Turnstile.
 *
 * De fleste ser ingenting. Er Cloudflare i tvil, kommer det en avkrysning over
 * send-knappen. Uten VITE_TURNSTILE_SITE_KEY er sjekken av, og skjemaet virker
 * som før. Beviset kontrolleres i edge-funksjonen submit-booking, ikke her.
 */
const NETTSTEDSNOKKEL: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
const SKRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const MAKS_VENTETID_MS = 8000;

interface Turnstile {
    render: (el: HTMLElement, valg: Record<string, unknown>) => string | undefined;
    reset: (id: string) => void;
    remove: (id: string) => void;
}

let lasting: Promise<Turnstile | null> | null = null;

function lastTurnstile(): Promise<Turnstile | null> {
    if (!lasting) {
        lasting = new Promise(resolve => {
            const skript = document.createElement('script');
            skript.src = SKRIPT;
            skript.async = true;
            skript.onload = () => resolve((window as any).turnstile ?? null);
            skript.onerror = () => {
                // Neste åpning av skjemaet prøver på nytt
                lasting = null;
                skript.remove();
                resolve(null);
            };
            document.head.appendChild(skript);
        });
    }
    return lasting;
}

/** `aktiv` er sann når send-knappen vises. Da finnes også elementet `holder` peker på. */
export function useRobotsjekk(aktiv: boolean) {
    const holder = useRef<HTMLDivElement>(null);
    const bevis = useRef('');
    const id = useRef<string | undefined>(undefined);

    useEffect(() => {
        if (!aktiv || !NETTSTEDSNOKKEL) return;
        let avsluttet = false;
        let turnstile: Turnstile | null = null;

        lastTurnstile().then(t => {
            if (avsluttet || !t || !holder.current) return;
            turnstile = t;
            id.current = t.render(holder.current, {
                sitekey: NETTSTEDSNOKKEL,
                action: 'paamelding',
                appearance: 'interaction-only',
                language: 'nb',
                'response-field': false,
                callback: (nytt: string) => { bevis.current = nytt; },
                'expired-callback': () => { bevis.current = ''; },
                'error-callback': () => { bevis.current = ''; return true; },
            });
        });

        return () => {
            avsluttet = true;
            bevis.current = '';
            if (turnstile && id.current) turnstile.remove(id.current);
            id.current = undefined;
        };
    }, [aktiv]);

    /** Venter litt om sjekken ikke er ferdig. Uten svar sendes påmeldingen likevel, og serveren avgjør. */
    const hentBevis = useCallback(async (): Promise<string> => {
        if (!NETTSTEDSNOKKEL) return '';
        const frist = Date.now() + MAKS_VENTETID_MS;
        while (!bevis.current && Date.now() < frist) {
            await new Promise(r => setTimeout(r, 200));
        }
        return bevis.current;
    }, []);

    /** Et bevis kan bare brukes én gang. Hent nytt før et nytt forsøk. */
    const nyttForsok = useCallback(() => {
        bevis.current = '';
        const t = (window as any).turnstile as Turnstile | undefined;
        if (t && id.current) t.reset(id.current);
    }, []);

    return { holder, hentBevis, nyttForsok };
}
