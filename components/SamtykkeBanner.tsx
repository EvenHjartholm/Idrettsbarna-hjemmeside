import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hentSamtykke, settSamtykke, lastSporereHvisSamtykket } from '../utils/samtykke';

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
 */
const SamtykkeBanner: React.FC = () => {
    const [vises, setVises] = useState(false);

    useEffect(() => {
        // Sjekken skjer etter montering, ikke under prerendering — der finnes
        // ingen nettleser og ingen localStorage.
        lastSporereHvisSamtykket();
        if (hentSamtykke() === null) setVises(true);
    }, []);

    if (!vises) return null;

    const svar = (valg: 'ja' | 'nei') => {
        settSamtykke(valg);
        setVises(false);
    };

    return (
        <div
            role="dialog"
            aria-label="Informasjonskapsler"
            /* pb-24 på mobil: nettstedet har sin egen faste bunnlinje med
               «Til kurstider» og «Kontakt oss», 67 piksler høy. Uten dette
               havner samtykkeknappene i samme strek som dem, og «Bare nødvendige»
               blir vanskelig å treffe. Et valg som er vanskelig å ta er
               ikke et reelt valg. */
            className="fixed inset-x-0 bottom-0 z-[100] p-3 pb-24 sm:p-4 animate-fade-in"
        >
            {/* Midtstilt nederst, og hvit uten gjennomsiktighet. Et samtykke
                som er lett å overse er ikke et reelt valg — boksen skal ses,
                den skal bare ikke ta halve siden. */}
            <div className="max-w-xl mx-auto bg-white rounded-xl border border-slate-200 shadow-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                <p className="text-[13px] text-slate-600 leading-snug font-light flex-1">
                    Godtar du cookies, ser vi hvilke annonser som hjelper familier å finne oss.
                    Gjelder statistikk og måling hos Google og Meta.{' '}
                    <Link
                        to="/personvern"
                        className="text-slate-900 underline underline-offset-2 hover:no-underline"
                    >
                        Les mer
                    </Link>
                </p>

                <div className="flex gap-1.5 shrink-0">
                    <button
                        onClick={() => svar('ja')}
                        className="flex-1 sm:flex-none px-3.5 py-3 sm:py-1.5 rounded-full bg-slate-900 text-white text-[13px] font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                        Godta
                    </button>
                    <button
                        onClick={() => svar('nei')}
                        className="flex-1 sm:flex-none px-3.5 py-3 sm:py-1.5 rounded-full bg-white text-slate-700 text-[13px] font-medium border border-slate-300 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                        Bare nødvendige
                    </button>
                </div>
            </div>
        </div>
    );
};

export default SamtykkeBanner;
