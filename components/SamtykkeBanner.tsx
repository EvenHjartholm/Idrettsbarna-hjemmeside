import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hentSamtykke, settSamtykke, lastSporereHvisSamtykket, type Samtykke } from '../utils/samtykke';

/**
 * Spør om samtykke til informasjonskapsler.
 *
 * Vises bare til den som ikke har svart. Har de svart før, kommer det ikke
 * opp igjen — og har de sagt ja, lastes sporerne med en gang.
 *
 * Teksten er kort med vilje, men sier hva et ja gjelder: statistikk og
 * annonsemåling hos Google og Meta. Kravet er at samtykket skal være
 * informert, ikke at alt skal stå i banneret. Hvilke verktøy som brukes, hva de mottar
 * og hvorfor, står i personvernerklæringen — som det lenkes rett til. Det er
 * måten de fleste gjør det på, og den som faktisk blir lest.
 *
 * Ingenting lastes før noen har trykket. Lukker de siden uten å velge,
 * telles det som nei — taushet er ikke samtykke.
 *
 * «Nei» heter «Bare nødvendige» (03.12.2026): det sier hva som skjer, og
 * er like lett å velge som «Godta». Teksten sier hvorfor vi spør.
 *
 * Knappene er likeverdige med vilje. Et «nei» som er grått og lite, mens
 * «ja» lyser, er ikke et reelt valg.
 *
 * 31.12.2026 (Even): «Godta» er gjort tydeligst – fylt og med kraftigere
 * skrift – men nei-knappen er fortsatt like høy, like lett å treffe og
 * står rett ved siden av. På kurssidene lå den faste «Se kurstidene»-linjen
 * (ca. 130 piksler) oppå knappene, så ingen av valgene kunne tas. Boksen
 * ligger nå over den.
 *
 * 31.12.2026 (Even): «Bare nødvendige» heter nå «Avvis», og står til
 * venstre med «Godta» til høyre. «Tilpass» åpner to egne valg: statistikk
 * og annonsemåling. Begge står av til den besøkende selv slår dem på —
 * et forhåndsutfylt ja er ikke et samtykke.
 */
const SamtykkeBanner: React.FC = () => {
    const [vises, setVises] = useState(false);
    const [tilpass, setTilpass] = useState(false);
    const [statistikk, setStatistikk] = useState(false);
    const [annonser, setAnnonser] = useState(false);

    useEffect(() => {
        // Sjekken skjer etter montering, ikke under prerendering — der finnes
        // ingen nettleser og ingen localStorage.
        lastSporereHvisSamtykket();
        if (hentSamtykke() === null) setVises(true);
    }, []);

    if (!vises) return null;

    const svar = (valg: Samtykke) => {
        settSamtykke(valg);
        setVises(false);
    };

    const lagreValg = () => {
        svar(statistikk && annonser ? 'ja' : statistikk ? 'statistikk' : annonser ? 'annonser' : 'nei');
    };

    const knappJa = 'flex-1 sm:flex-none px-5 py-3 sm:py-2 rounded-full bg-slate-900 text-white text-sm font-semibold shadow-md hover:bg-slate-800 transition-colors whitespace-nowrap';
    const knappNei = 'flex-1 sm:flex-none px-4 py-3 sm:py-2 rounded-full bg-white text-slate-700 text-sm font-medium border border-slate-300 hover:bg-slate-50 transition-colors whitespace-nowrap';

    return (
        <div
            role="dialog"
            aria-label="Informasjonskapsler"
            /* pb-36 på mobil: nettstedet har sin egen faste bunnlinje. På
               forsiden er den 67 piksler høy, på kurssidene ca. 130 («Se
               kurstidene»). Uten dette havner samtykkeknappene under den.
               Et valg som er vanskelig å ta er ikke et reelt valg.
               z-[110] holder boksen over bunnlinjen (z-[100]). */
            className="fixed inset-x-0 bottom-0 z-[110] p-3 pb-36 sm:p-4 lg:pb-4 pointer-events-none animate-fade-in"
        >
            {/* Midtstilt nederst, og hvit uten gjennomsiktighet. Et samtykke
                som er lett å overse er ikke et reelt valg — boksen skal ses,
                den skal bare ikke ta halve siden. */}
            <div className="pointer-events-auto max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-2xl px-4 py-3 flex flex-col gap-3">
                <p className="text-[13px] text-slate-600 leading-snug font-light">
                    Vi bruker cookies til statistikk og annonsemåling hos Google og Meta.{' '}
                    <Link
                        to="/personvern"
                        className="text-slate-900 underline underline-offset-2 hover:no-underline"
                    >
                        Les mer
                    </Link>
                </p>

                {tilpass && (
                    <div className="space-y-2.5 border-t border-slate-100 pt-3">
                        <p className="text-[13px] text-slate-500 font-light">
                            Nødvendige er alltid på. Resten velger du selv:
                        </p>
                        <label className="flex items-start gap-3 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={statistikk}
                                onChange={e => setStatistikk(e.target.checked)}
                                className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 accent-slate-900"
                            />
                            <span className="text-[13px] text-slate-700 leading-snug">
                                <span className="font-medium">Statistikk</span>
                                <span className="block text-slate-500 font-light">Google Analytics teller besøk, så vi ser hva som blir lest.</span>
                            </span>
                        </label>
                        <label className="flex items-start gap-3 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={annonser}
                                onChange={e => setAnnonser(e.target.checked)}
                                className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 accent-slate-900"
                            />
                            <span className="text-[13px] text-slate-700 leading-snug">
                                <span className="font-medium">Annonsemåling</span>
                                <span className="block text-slate-500 font-light">Google Ads og Meta ser hvilke annonser som fører til besøk.</span>
                            </span>
                        </label>
                    </div>
                )}

                <div className="flex items-center gap-2">
                    {tilpass ? (
                        <>
                            <button onClick={lagreValg} className={knappNei}>
                                Lagre valg
                            </button>
                            <button onClick={() => svar('ja')} className={knappJa}>
                                Godta alle
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                onClick={() => setTilpass(true)}
                                className="px-1 py-3 sm:py-2 text-[13px] text-slate-500 underline underline-offset-2 hover:text-slate-900 whitespace-nowrap"
                            >
                                Tilpass
                            </button>
                            <button onClick={() => svar('nei')} className={knappNei}>
                                Avvis
                            </button>
                            <button onClick={() => svar('ja')} className={knappJa}>
                                Godta
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default SamtykkeBanner;
