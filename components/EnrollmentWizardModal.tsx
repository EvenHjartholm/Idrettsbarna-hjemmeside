import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronRight, ChevronLeft, CheckCircle, User, Baby, MapPin, FileText, Send, AlertCircle, Info, Calendar, Clock, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { Theme, EnrollmentFormData } from '../types';
import { SERVICES, SCHEDULE_DATA as SCHEDULE_FALLBACK, SEMESTER, inngangsbillettTekst } from '../constants';
import { tellSkjemaApnet, tellSoknadSendt } from '../utils/besokstelling';
import { useCourseAvailability, medLivePlasstall } from '../services/courseAvailability';
import { buildBookingPayload, PORTAL_FALLBACK_COURSE_ID } from '../utils/bookingPayload';
import { useRobotsjekk } from '../utils/robotsjekk';
import TermsModal from './TermsModal';
import SeaCreature from './SeaCreature';
// Meta-sporing er fjernet fra påmeldingen. Se forklaringen der hendelsene
// ble sendt. utils/metaPixel.ts står igjen og brukes fortsatt av
// sidevisninger, kursvisninger og kontaktskjemaet.

interface EnrollmentWizardModalProps {
    isOpen: boolean;
    onClose: () => void;
    selectedCourse: string;
    serviceId?: string;
    onSuccess: (data: { childName: string; courseName: string; inquiryType: string; startDate?: string; isWaitlist?: boolean }) => void;
    theme?: Theme;
}

// Helper to extract dates
const getDates = (course: string, erUtendors = false) => {
    // Utendorstreningene har ingen sesongplan, ingen fast oppstart og intet
    // antall samlinger. Ukedagsgjettingen under gjelder bare svommekursene.
    if (erUtendors) {
        return {
            start: 'Avtales fra uke til uke',
            end: 'Ingen fast plan',
            dayPlural: 'Treningstider',
        };
    }

    const isWed = course.toLowerCase().includes('onsdag');
    const isThu = course.toLowerCase().includes('torsdag');
    const isTue = course.toLowerCase().includes('tirsdag');

    let start = 'Januar 2027';
    let end = '23 kursdager';
    let dayPlural = 'Kurstider';

    if (isWed) {
        start = '6. januar 2027';
        end = '23 kursdager';
        dayPlural = 'Onsdager';
    } else if (isThu) {
        start = '7. januar 2027';
        end = '23 kursdager';
        dayPlural = 'Torsdager';
    }
    if (isTue) {
        start = '6. januar 2027';
        end = '10 treningsdager';
        dayPlural = 'Treningsdager';
    }

    return { start, end, dayPlural };
};

const EnrollmentWizardModal: React.FC<EnrollmentWizardModalProps> = ({ isOpen, onClose, selectedCourse, serviceId, onSuccess, theme }) => {
    /* Viktigst her: en forelder skal ikke få melde seg på et kurs som ble
       fullt mens de hadde siden åpen. */
    const live = useCourseAvailability();
    const SCHEDULE_DATA = React.useMemo(
        () => medLivePlasstall(SCHEDULE_FALLBACK, live),
        [live],
    );

    const [step, setStep] = useState(1);
    const [showTerms, setShowTerms] = useState(false);
    const [expandedInfo, setExpandedInfo] = useState(false);
    const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
    /** Teksten serveren ga da den sa nei. Tom når vi ikke vet om søknaden kom fram. */
    const [avvistTekst, setAvvistTekst] = useState('');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const robotsjekk = useRobotsjekk(isOpen && step === 5);
    const [isShaking, setIsShaking] = useState(false);
    const [showErrorToast, setShowErrorToast] = useState(false);
    const [canScrollDown, setCanScrollDown] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Check if the scroll container can scroll further down
    const checkScrollability = useCallback(() => {
        const el = scrollContainerRef.current;
        if (!el) { setCanScrollDown(false); return; }
        const threshold = 30; // px from bottom
        const hasMore = el.scrollHeight - el.scrollTop - el.clientHeight > threshold;
        setCanScrollDown(hasMore);
    }, []);

    // Re-check scrollability on step change, window resize, and after render
    useEffect(() => {
        // Slight delay to let animations/content settle
        const timer = setTimeout(checkScrollability, 150);
        window.addEventListener('resize', checkScrollability);
        return () => { clearTimeout(timer); window.removeEventListener('resize', checkScrollability); };
    }, [step, expandedInfo, checkScrollability]);

    // Auto-scroll to focused input so the user can see it
    const handleFieldFocus = useCallback((e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const el = scrollContainerRef.current;
        if (!el) return;
        // Small delay for keyboard on mobile
        setTimeout(() => {
            const target = e.target;
            if (!target || !el.contains(target)) return;
            const containerRect = el.getBoundingClientRect();
            const fieldRect = target.getBoundingClientRect();
            // If the field is near or below the bottom of the visible area, scroll it into view
            const fieldBottom = fieldRect.bottom - containerRect.top + el.scrollTop;
            const visibleBottom = el.scrollTop + el.clientHeight;
            if (fieldRect.bottom > containerRect.bottom - 80) {
                el.scrollTo({ top: fieldBottom - el.clientHeight + 100, behavior: 'smooth' });
            }
            // Re-check after scroll
            setTimeout(checkScrollability, 400);
        }, 150);
    }, [checkScrollability]);
    const [formData, setFormData] = useState<EnrollmentFormData>({
        parentFirstName: '',
        parentLastName: '',
        childFirstName: '',
        childBirthDate: '',
        email: '',
        phone: '',
        address: '',
        zipCity: '',
        selectedCourse: selectedCourse || '',
        heardAboutUs: '',
        inquiryType: 'Påmelding',
        termsAccepted: '',
        message: '',
        isParticipantSameAsParent: false
    });

    // Campaign Logic disabled
    const isCampaignCourse = false;

    useEffect(() => {
        if (isOpen) {
            setStep(1);
            setStatus('idle');
            setErrors({});
            if (selectedCourse) {
                setFormData(prev => ({ ...prev, selectedCourse }));
            }
            // Telles for alle, uten informasjonskapsler. Bare kursnavnet.
            tellSkjemaApnet(selectedCourse || '');
            // Lock body scroll
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = 'unset';
        }
        return () => {
            document.body.style.overflow = 'unset';
        };
    }, [isOpen, selectedCourse]);

    // Derived service info
    const currentCourse = formData.selectedCourse;
    const match = currentCourse.match(/^(.+?)(?:: (.+?))? \((.+?) (.+?)\)$/);
    let level = '', ageGroup = '', day = '', time = '';
    if (match) {
        level = match[1];
        ageGroup = match[2] || '';
        day = match[3];
        time = match[4];
    } else {
        const parts = currentCourse.split('(');
        level = parts[0]?.trim();
        const timeParts = parts[1]?.replace(')', '').split(' ');
        day = timeParts?.[0] || '';
        time = timeParts?.slice(1).join(' ') || '';
    }

    let service = (serviceId ? SERVICES.find(s => s.id === serviceId) : null);
    let sessionSpots: number | string | undefined = undefined;
    let sessionWaitlistNote: string | undefined = undefined;
    {
        const scheduleDay = SCHEDULE_DATA.find(d => d.day === day);
        const session = scheduleDay?.sessions.find(s => s.time === time && s.level === level);
        if (session) {
            sessionSpots = session.spots;
            sessionWaitlistNote = session.waitlistNote;
            if (!service) {
                service = SERVICES.find(s => s.id === session.serviceId);
            }
        }
    }
    if (!service) {
        service = SERVICES.find(s => (s.title && level) && (s.title.toLowerCase().includes(level.toLowerCase()) || level.toLowerCase().includes(s.title.toLowerCase())));
    }
    if (!service) service = SERVICES[0];
    /*
     * Utendorstreningene bryter med alt skjemaet ellers forutsetter: de er
     * gratis, har ingen kursdager, ingen inngangsbillett, ingen faktura og
     * ingen fast oppstart. Pameldingen er en interesseliste, ikke en binding.
     * Uten dette flagget arver de svommekursenes tekster og lyver.
     */
    const erUtendors = service?.id === 'outdoor_training';
    const isWaitlist = sessionSpots === 0 || (typeof sessionSpots === 'string' && (sessionSpots.toLowerCase().includes('vente') || sessionSpots.toLowerCase().includes('full') || sessionSpots.includes('0 ledige')));
    const waitlistHint = (typeof sessionSpots === 'string' && sessionSpots.includes('–') && sessionSpots.split('–')[1].trim().toLowerCase() !== 'venteliste' ? sessionSpots.split('–')[1].trim() : null)
        ?? sessionWaitlistNote ?? null;

    if (!isOpen) return null;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        let value = e.target.value;
        if (e.target.name === 'childBirthDate') {
            const prev = formData.childBirthDate || '';
            
            // Allow only digits and dots
            value = value.replace(/[^\d.]/g, '');
            
            // Prevent multiple consecutive dots
            value = value.replace(/\.{2,}/g, '.');
            
            // Smart formatting logic
            const parts = value.split('.');
            const day = parts[0] || '';
            const month = parts[1] !== undefined ? parts[1] : undefined;
            const year = parts[2] !== undefined ? parts[2] : undefined;
            
            // If user typed a dot after single digit day → pad with 0
            if (month !== undefined && day.length === 1 && day !== '0') {
                parts[0] = '0' + day;
            }
            
            // If day is 2 digits and no dot typed yet, auto-add dot
            if (parts.length === 1 && day.length === 2) {
                // Only auto-add dot if user just typed the 2nd digit (not if deleting)
                if (value.length > prev.length) {
                    parts[0] = day;
                    parts.push('');
                }
            }
            
            // If user typed a dot after single digit month → pad with 0
            if (year !== undefined && month !== undefined && month.length === 1 && month !== '0') {
                parts[1] = '0' + month;
            }
            
            // If month is 2 digits and no second dot yet, auto-add dot
            if (parts.length === 2 && month !== undefined && month.length === 2) {
                if (value.length > prev.length) {
                    parts.push('');
                }
            }
            
            // Limit lengths: day=2, month=2, year=4
            if (parts[0]) parts[0] = parts[0].slice(0, 2);
            if (parts[1] !== undefined) parts[1] = parts[1].slice(0, 2);
            if (parts[2] !== undefined) parts[2] = parts[2].slice(0, 4);
            
            // Rebuild value
            value = parts[0];
            if (parts[1] !== undefined) value += '.' + parts[1];
            if (parts[2] !== undefined) value += '.' + parts[2];
            
            // Max length DD.MM.YYYY = 10
            value = value.slice(0, 10);
        }

        setFormData(prev => ({ ...prev, [e.target.name]: value }));

        // Clear error when user types
        if (errors[e.target.name]) {
            setErrors(prev => {
                const newErrors = { ...prev };
                delete newErrors[e.target.name];
                return newErrors;
            });
        }
    };

    const validateStep = (currentStep: number): boolean => {
        const newErrors: Record<string, string> = {};
        let isValid = true;

        switch (currentStep) {
            case 1: // Course Info (No validation needed)
                break;
            case 2: // Parent Info
                if (!formData.parentFirstName.trim()) newErrors.parentFirstName = 'Fornavn må fylles ut';
                if (!formData.parentLastName.trim()) newErrors.parentLastName = 'Etternavn må fylles ut';
                if (!formData.email.trim()) {
                    newErrors.email = 'E-post må fylles ut';
                } else if (!formData.email.includes('@')) {
                    newErrors.email = 'Ugyldig e-postadresse';
                }
                if (!formData.phone.trim()) newErrors.phone = 'Mobilnummer må fylles ut';
                break;
            case 3: // Child/Participant Info
                if (!formData.isParticipantSameAsParent) {
                    if (!formData.childFirstName.trim()) newErrors.childFirstName = 'Barnets navn må fylles ut';
                }
                
                if (!formData.childBirthDate.trim()) {
                    newErrors.childBirthDate = 'Fødselsdato må fylles ut';
                } else if (formData.childBirthDate.length < 10) {
                    newErrors.childBirthDate = 'Fyll ut hele datoen (DD.MM.ÅÅÅÅ)';
                } else {
                    // Valider at datoen er reell (riktig dag, måned, år)
                    const parts = formData.childBirthDate.split('.');
                    if (parts.length === 3) {
                        const day = parseInt(parts[0], 10);
                        const month = parseInt(parts[1], 10);
                        const year = parseInt(parts[2], 10);
                        if (isNaN(day) || isNaN(month) || isNaN(year) || month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > new Date().getFullYear()) {
                            newErrors.childBirthDate = 'Ugyldig dato. Bruk format DD.MM.ÅÅÅÅ (f.eks. 15.03.2022)';
                        } else {
                            // Sjekk at datoen faktisk eksisterer (f.eks. 31.02 finnes ikke)
                            const testDate = new Date(year, month - 1, day);
                            if (testDate.getDate() !== day || testDate.getMonth() !== month - 1 || testDate.getFullYear() !== year) {
                                newErrors.childBirthDate = 'Denne datoen finnes ikke. Sjekk dag og måned.';
                            }
                        }
                    } else {
                        newErrors.childBirthDate = 'Ugyldig datoformat. Bruk DD.MM.ÅÅÅÅ';
                    }
                }
                break;
            case 4: // Details
                if (!formData.address.trim()) newErrors.address = 'Adresse må fylles ut';
                if (!formData.zipCity.trim()) newErrors.zipCity = 'Postnr og sted må fylles ut';
                if (!formData.heardAboutUs.trim()) newErrors.heardAboutUs = 'Vennligst fortell oss hvor du hørte om oss';
                if (formData.termsAccepted !== 'Ja') newErrors.termsAccepted = 'Du må godta vilkårene';
                break;
            default:
                break;
        }

        if (Object.keys(newErrors).length > 0) {
            setErrors(newErrors);
            isValid = false;
            
            // Trigger shake and toast
            setIsShaking(true);
            setShowErrorToast(true);
            setTimeout(() => setIsShaking(false), 500); // Shake duration
            setTimeout(() => setShowErrorToast(false), 4000); // Toast duration
        }

        return isValid;
    };

    const handleNext = () => {
        if (validateStep(step)) {
            setStep(prev => prev + 1);
            // Scroll content area to top on step change
            setTimeout(() => {
                scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
                checkScrollability();
            }, 50);
        }
    };

    const handleBack = () => {
        setStep(prev => prev - 1);
        setTimeout(() => {
            scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
            checkScrollability();
        }, 50);
    };

    const handleStepClick = (targetStep: number) => {
        if (targetStep < step) {
            setStep(targetStep);
        } else {
            handleNext();
        }
    };

    const handleSubmit = async () => {
        if (status === 'submitting' || status === 'success') return;
        setStatus('submitting');
        setAvvistTekst('');

        // ---------------------------------------------------------
        // ALT VIA EDGE FUNCTION (DB + bekreftelsesmail + admin-varsel)
        // ---------------------------------------------------------
        const portalPayload = buildBookingPayload(formData);

        try {
            const robotbevis = await robotsjekk.hentBevis();
            const supabaseUrl = import.meta.env.VITE_SUPABASE_URL 
                || 'https://lvcjbqmlmbmvxtskecvy.supabase.co';
            const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY 
                || 'sb_publishable_A5uMq5V9krwJ8qObE_KLng_paOa2RHo';

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 45000);

            // forceFunctionRegion binder funksjonen til Irland, samme region som
            // databasen. Uten den kjører Supabase edge-funksjoner der den som
            // kaller befinner seg — og denne tar imot barnets navn, fødselsdato
            // og foresattes kontaktopplysninger. Den behandlingen skal ikke
            // skje utenfor EØS.
            const response = await fetch(`${supabaseUrl}/functions/v1/submit-booking?forceFunctionRegion=eu-west-1`, {
                method: 'POST',
                signal: controller.signal,
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${supabaseAnonKey}`,
                },
                body: JSON.stringify({
                    organizationSlug: 'idrettsbarna',
                    ...(robotbevis ? { robotbevis } : {}),
                    courseId: PORTAL_FALLBACK_COURSE_ID,
                    bookingData: {
                        childFirstName: portalPayload.child_first_name,
                        childLastName: portalPayload.child_last_name,
                        childBirthDate: portalPayload.child_birth_date,
                        childGender: portalPayload.child_gender,
                        parentName: portalPayload.parent_name,
                        parentEmail: portalPayload.parent_email,
                        parentPhone: portalPayload.parent_phone,
                        parentAddress: portalPayload.parent_address,
                        parentZip: portalPayload.parent_zip,
                        parentCity: portalPayload.parent_city,
                        registrationMetadata: {
                            ...portalPayload.registration_metadata,
                            startDate: getDates(formData.selectedCourse, erUtendors).start,
                            endDate: getDates(formData.selectedCourse, erUtendors).end,
                        },
                    }
                })
            });
            clearTimeout(timeoutId);

            if (!response.ok) {
                const errText = await response.text();
                console.error("Submit-booking Error:", response.status, errText);
                // 403 og 429 betyr at søknaden ikke er lagret. Da må familien få vite det.
                if (response.status === 403 || response.status === 429) {
                    let tekst = '';
                    try { tekst = JSON.parse(errText)?.error; } catch { /* ikke JSON */ }
                    setAvvistTekst(tekst || 'Påmeldingen ble ikke sendt. Prøv igjen, eller ring 419 06 445.');
                }
                throw new Error(`Server error: ${response.status}`);
            }

            // Parse response for booking ID – brukes som transaction_id i Google Ads
            // slik at duplikat-konvertering ikke telles hvis takk-siden lastes på nytt.
            const responseData = await response.json().catch(() => ({}));
            const transactionId: string =
                responseData?.id ??
                responseData?.bookingId ??
                responseData?.inquiry_id ??
                `${Date.now()}`;

            console.log("Påmelding lagret + e-poster sendt via Resend ✓ | transactionId:", transactionId);
            setStatus('success');

            // Telles for alle, uten informasjonskapsler: kursnavn og hvor
            // besøket kom fra. Ingen navn, ingen opplysninger om barnet.
            tellSoknadSendt(formData.selectedCourse);

            // Analytics Event: Purchase / Sign Up
            if (typeof (window as any).gtag === 'function') {
                (window as any).gtag('event', 'sign_up', {
                    method: 'Email Form',
                    item_name: formData.selectedCourse
                });
            }
            // Meta Pixel + CAPI + Google Ads Conversion
            // NB: price, category osv. er deklarert i denne blokken – Google Ads bruker
            // også price, så alt samles her for å unngå ReferenceError utenfor scope.
            {
                const service = SERVICES.find(s => formData.selectedCourse.includes(s.title) || (s.id === 'toddler' && formData.selectedCourse.toLowerCase().includes('småbarn')));
                const priceMatch = service?.details.price.match(/Kr\s*([\d\s]+),-/);
                const price = priceMatch ? parseInt(priceMatch[1].replace(/\s/g, ''), 10) : 4255;

                // Påmeldinger sendes ikke til Meta.
                //
                // Her gikk det før to hendelser, CompleteRegistration og
                // Purchase, både gjennom Meta-pikselen i nettleseren og
                // serverside via Conversions API. Nyttelasten inneholdt ingen
                // navn — bare kursnavn, kategori og pris.
                //
                // Men hendelsen kommer fram sammen med Metas egne
                // informasjonskapsler og besøkendes IP. Da vet Meta at akkurat
                // denne personen meldte et barn på svømmekurs, og hva det
                // kostet. Det er en opplysning om et barn i en familie, og den
                // har vi ingen grunn til å gi fra oss.
                //
                // Google Ads-konverteringen under står igjen. Den er en egen
                // beslutning.

                // Google Ads: Konverteringshandling "Skjema for potensielle salg sendt inn"
                // transaction_id hindrer dobbelttelling ved reload av takkeside.
                if (typeof (window as any).gtag === 'function') {
                    (window as any).gtag('event', 'conversion', {
                        send_to: 'AW-876796903/b9-hCJaV44IZEOe3i6ID',
                        value: price,
                        currency: 'NOK',
                        transaction_id: transactionId,
                    });
                    console.log('[Google Ads] Conversion fired ✓', { transactionId, value: price });
                }
            }

            setTimeout(() => {
                const { start } = getDates(formData.selectedCourse, erUtendors);
                
                onSuccess({
                    childName: formData.isParticipantSameAsParent ? 'deg' : formData.childFirstName,
                    courseName: formData.selectedCourse,
                    inquiryType: formData.inquiryType,
                    startDate: start,
                    isWaitlist
                });
                onClose();
            }, 2500);
        } catch (error) {
            console.error('Påmelding feilet:', error);
            setStatus('error');
            robotsjekk.nyttForsok();
        }
    };

    const steps = [
        { id: 1, title: erUtendors ? 'Trening' : 'Kurs', icon: Info },
        { id: 2, title: 'Foresatte', icon: User },
        { id: 3, title: 'Barnet', icon: Baby },
        { id: 4, title: 'Detaljer', icon: MapPin },
        { id: 5, title: 'Se over', icon: CheckCircle }
    ];

    // Helper to render input field with error handling (Default Theme)
    const renderInput = (name: keyof EnrollmentFormData, label: string, type: string = 'text', placeholder: string = '') => (
        <div>
            <label className="block text-sm font-medium text-slate-400 mb-1">{label}</label>
            <div className="relative">
                <input
                    name={name}
                    type={type}
                    value={formData[name] as any}
                    onChange={handleChange}
                    onFocus={handleFieldFocus}
                    className={`w-full bg-slate-800 border rounded-xl px-4 py-3 text-white focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 outline-none transition-all shadow-inner ${errors[name] ? 'border-red-500 pr-10' : 'border-slate-700 focus:shadow-[0_0_10px_rgba(34,211,238,0.2)]'
                        }`}
                    placeholder={placeholder}
                />
                {errors[name] && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-red-500 pointer-events-none">
                        <AlertCircle size={18} />
                    </div>
                )}
            </div>
            {errors[name] && (
                <p className="text-red-400 text-xs mt-1 ml-1 animate-fade-in">{errors[name]}</p>
            )}
        </div>
    );

    // Helper to render input field with error handling (Nordic Theme)
    const renderNordicInput = (name: keyof EnrollmentFormData, label: string, type: string = 'text', placeholder: string = '') => (
        <div>
            <label className="block text-sm font-medium text-slate-600 mb-1">{label}</label>
            <div className="relative">
                <input
                    name={name}
                    type={type}
                    value={formData[name] as any}
                    onChange={handleChange}
                    onFocus={handleFieldFocus}
                    className={`w-full bg-slate-50 border rounded-xl px-4 py-3 text-slate-900 focus:ring-2 focus:ring-slate-900 focus:border-slate-900 outline-none transition-all shadow-sm ${errors[name] ? 'border-rose-500 pr-10' : 'border-slate-200 focus:shadow-[0_0_10px_rgba(15,23,42,0.1)]'
                        }`}
                    placeholder={placeholder}
                />
                {errors[name] && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-rose-500 pointer-events-none">
                        <AlertCircle size={18} />
                    </div>
                )}
            </div>
            {errors[name] && (
                <p className="text-rose-500 text-xs mt-1 ml-1 animate-fade-in">{errors[name]}</p>
            )}
        </div>
    );



    // NORDIC THEME RENDER
    // NORDIC THEME RENDER (Universal)
    if (theme === 'nordic') {
        return createPortal(
            <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-slate-900/20 backdrop-blur-sm" onClick={onClose}></div>

                <div className={`relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-slate-100 flex flex-col overflow-hidden max-h-[90vh] animate-fade-in ${isShaking ? 'animate-shake-custom' : ''}`}>
                    
                    {/* Animations */}
                    <style>{`
                        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
                        @keyframes shake {
                            10%, 90% { transform: translate3d(-1px, 0, 0); }
                            20%, 80% { transform: translate3d(2px, 0, 0); }
                            30%, 50%, 70% { transform: translate3d(-4px, 0, 0); }
                            40%, 60% { transform: translate3d(4px, 0, 0); }
                        }
                        @keyframes scrollBounce {
                            0%, 100% { transform: translateY(0); }
                            50% { transform: translateY(6px); }
                        }
                        .animate-fade-in { animation: fadeIn 0.3s ease-out forwards; }
                        .animate-shake-custom { animation: shake 0.5s cubic-bezier(.36,.07,.19,.97) both; }
                        .animate-scroll-bounce { animation: scrollBounce 1.5s ease-in-out infinite; }
                    `}</style>

                    {/* Fun Sea Creature for Enrollment */}
                    <SeaCreature 
                        type="starfish" 
                        animation="peek-right" 
                        theme="nordic" 
                        className="top-24 -right-2 opacity-80 z-50 pointer-events-none" 
                        delay={0.5} 
                        size="sm"
                    />


                    {/* Header */}
                    <div className="p-6 border-b border-slate-100 bg-white flex justify-between items-center">
                        <div>
                            <h2 className="text-xl font-serif text-slate-900">Påmelding</h2>
                            <p className="text-slate-600 text-sm font-medium max-w-xs">{formData.selectedCourse}</p>
                            <p className="text-slate-500 text-xs mt-0.5">Oppstart: {getDates(formData.selectedCourse, erUtendors).start}</p>
                        </div>
                        <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400 hover:text-slate-600">
                            <X size={24} />
                        </button>
                    </div>

                    {/* Progress Bar */}
                    <div className="px-6 pt-6 pb-2">
                        <div className="flex justify-between relative">
                            {/* Connecting Line */}
                            <div className="absolute top-1/2 left-0 w-full h-0.5 bg-slate-100 -z-10 transform -translate-y-1/2"></div>
                            <div
                                className="absolute top-1/2 left-0 h-0.5 bg-slate-900 -z-10 transform -translate-y-1/2 transition-all duration-500"
                                style={{ width: `${((step - 1) / (steps.length - 1)) * 100}%` }}
                            ></div>

                            {steps.map((s, index) => (
                                <React.Fragment key={s.id}>
                                    <div
                                        onClick={() => handleStepClick(s.id)}
                                        className="flex flex-col items-center gap-3 cursor-pointer group relative"
                                    >
                                        <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all duration-500 ${step >= s.id
                                            ? 'bg-slate-900 border-slate-900 text-white shadow-sm scale-110 ring-4 ring-slate-100'
                                            : 'bg-white border-slate-200 text-slate-300'
                                            }`}>
                                            <s.icon size={20} strokeWidth={step >= s.id ? 2.5 : 2} />
                                        </div>
                                        <span className={`text-sm font-medium tracking-wide transition-colors duration-500 ${step >= s.id ? 'text-slate-900' : 'text-slate-400'
                                            }`}>{s.title}</span>
                                    </div>
                                    {/* Arrow between steps */}
                                    {index < steps.length - 1 && (
                                        <div className="absolute top-[22px] -translate-y-1/2 left-0 w-full flex justify-center -z-0 pointer-events-none opacity-0 md:opacity-100"
                                            style={{ 
                                                left: `calc(${((index + 1) / steps.length) * 100}% - 12px)`, // Approximate positioning, simplified for visual
                                                width: 'auto',
                                                display: 'none' // Actually, let's keep it simple: Just put it in the flex flow if possible, or use the line.
                                                // The user asked for "Elegant liten pil til høyre mellom hver av stegene".
                                                // The flex space-between makes direct placement tricky without exact math.
                                                // Let's rely on the connecting line and maybe add a small chevron overlay on the line?
                                                // Re-implementation: Let's simpler logic.
                                             }}
                                        >
                                           {/* Reverting complex attempts. The user just wants a visual separator. */}
                                        </div>
                                    )}
                                     {index < steps.length - 1 && (
                                         <div className="hidden sm:flex items-center justify-center text-slate-200" style={{ marginTop: '-24px' }}>
                                            <ChevronRight size={16} />
                                         </div>
                                     )}
                                </React.Fragment>
                            ))}
                        </div>
                    </div>

                    {/* Content */}
                    <div ref={scrollContainerRef} onScroll={checkScrollability} className="flex-1 overflow-y-auto p-0 custom-scrollbar bg-white">
                        {step === 1 && (
                            <div className="animate-fade-in flex flex-col h-full">
                                {(() => {
                                    // Logic duplicated from default theme for looking up service
                                    const match = formData.selectedCourse.match(/^(.+?)(?:: (.+?))? \((.+?) (.+?)\)$/);
                                    let level = '', ageGroup = '', day = '', time = '';
                                    if (match) {
                                        level = match[1]; ageGroup = match[2] || ''; day = match[3]; time = match[4];
                                    } else {
                                        const parts = formData.selectedCourse.split('(');
                                        level = parts[0]?.trim();
                                        const timeParts = parts[1]?.replace(')', '').split(' ');
                                        day = timeParts?.[0] || ''; time = timeParts?.slice(1).join(' ') || '';
                                    }
                                    let service;
                                    if (serviceId) service = SERVICES.find(s => s.id === serviceId);
                                    if (!service) {
                                        const scheduleDay = SCHEDULE_DATA.find(d => d.day === day);
                                        const session = scheduleDay?.sessions.find(s => s.time === time && s.level === level);
                                        if (session) service = SERVICES.find(s => s.id === session.serviceId);
                                    }
                                    if (!service) service = SERVICES.find(s => s.title.toLowerCase().includes(level.toLowerCase()) || level.toLowerCase().includes(s.title.toLowerCase()));
                                    if (!service) service = SERVICES[0];

                                    const fullTitle = ageGroup ? `${level}: ${ageGroup}` : level;
                                    const getStartDate = (d: string) => {
                                        if (d.toLowerCase().includes('onsdag')) return SEMESTER.onsdag.startTekst;
                                        if (d.toLowerCase().includes('torsdag')) return SEMESTER.torsdag.startTekst;
                                        return 'januar 2027';
                                    };

                                    return (
                                        <>
                                            <div className="relative">
                                                <div className="h-56 sm:h-72 w-full shrink-0 relative">
                                                    <img src={service.imageUrl} alt={service.title} loading="lazy" decoding="async" className="w-full h-full object-cover grayscale opacity-90" />
                                                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent opacity-60"></div>
                                                </div>
                                                <div className="absolute bottom-6 left-6 right-6 text-white">
                                                    <span className="inline-block px-3 py-1 bg-white/20 backdrop-blur-md border border-white/30 rounded-full text-[10px] font-bold uppercase tracking-widest mb-3">
                                                        {'Valgt Kurs'}
                                                    </span>
                                                    <h2 className="text-3xl sm:text-4xl font-serif leading-tight text-white mb-2 shadow-sm">{fullTitle}</h2>
                                                    <div className="flex items-center gap-2 text-white/90 text-sm font-medium">
                                                        <MapPin size={16} className="text-white" />
                                                        {service.details.location.split(',')[0]}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="px-8 pt-8 pb-6 space-y-8">
                                                
                                                {/* Key Details - Clean Row */}
                                                <div className="flex flex-col sm:flex-row gap-8 border-b border-slate-100 pb-8">
                                                    <div className="flex-1 flex gap-4 items-start">
                                                        <div className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center shrink-0 border border-slate-100/50">
                                                             <Clock size={18} className="text-slate-700" />
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Tidspunkt</span>
                                                            <p className="text-slate-900 font-serif text-xl capitalize mt-1">{getDates(formData.selectedCourse, erUtendors).dayPlural}</p>
                                                            <p className="text-sm text-slate-500">kl. {time}</p>
                                                        </div>
                                                    </div>

                                                    <div className="flex-1 flex gap-4 items-start">
                                                        <div className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center shrink-0 border border-slate-100/50">
                                                             <Calendar size={18} className="text-slate-700" />
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Oppstart</span>
                                                            <p className="text-slate-900 font-serif text-base mt-1">
                                                                <span className="block text-xl mb-1">{getDates(formData.selectedCourse, erUtendors).start}</span>
                                                            </p>
                                                            <div className="flex items-center gap-2 mt-1">
                                                                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600">
                                                                    {erUtendors ? 'Ingen fast plan' : getDates(formData.selectedCourse, erUtendors).end}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Price & Info */}
                                                <div className="flex flex-col gap-6">
                                                     <div className="flex flex-col gap-4">
                                                        {/* Premium Info Callout */}
                                                        <div className={`bg-gradient-to-r ${isWaitlist ? 'from-stone-50 to-white border-stone-200/60 shadow-sm' : 'from-slate-50 to-white border-slate-200/60 shadow-sm'} p-4 rounded-2xl border flex items-start gap-3 relative overflow-hidden group hover:border-slate-300 transition-colors`}>
                                                            <div className={`absolute top-0 right-0 w-32 h-32 ${isWaitlist ? 'bg-stone-500/5' : 'bg-emerald-500/5'} rounded-full blur-3xl group-hover:scale-110 transition-transform pointer-events-none`}></div>
                                                            <div className="bg-white px-2 py-2 rounded-xl border border-slate-100 shadow-sm shrink-0 relative z-10">
                                                                {isWaitlist
                                                                    ? <AlertCircle size={18} className="text-stone-400" />
                                                                    : <CheckCircle size={18} className="text-emerald-500" />}
                                                            </div>
                                                            <div className="pt-0.5 relative z-10">
                                                                <h4 className="text-[10px] font-bold tracking-widest uppercase text-slate-400 mb-1">
                                                                    Informasjon
                                                                </h4>
                                                                <p className="text-sm text-slate-700 font-medium leading-relaxed">
                                                                    {isWaitlist
                                                                        ? "Kurset er dessverre fullt, men du kan sette deg opp på venteliste."
                                                                        : (erUtendors ? 'Du binder deg ikke til noe. Meld interesse, så gir vi beskjed før hver økt.' : 'Fleksibel oppstart: Det går fint å hoppe inn på et kurs etter at kurset har startet.')}
                                                                </p>
                                                                {isWaitlist && waitlistHint && (
                                                                    <p className="text-sm font-semibold text-emerald-600 mt-2 flex items-center gap-1.5">
                                                                        <CheckCircle size={14} className="shrink-0" />
                                                                        {waitlistHint.charAt(0).toUpperCase() + waitlistHint.slice(1)}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Premium Price Display */}
                                                        <div className="mt-2 px-1">
                                                            <div>
                                                                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1 block">
                                                                    {erUtendors ? 'Treningsavgift' : 'Kursavgift'}
                                                                </span>
                                                                <p className="text-4xl sm:text-5xl font-serif text-slate-900 tracking-tight">{service.details.price}</p>
                                                                {/* Gjelder baade kurs og trening: inngangen betales i
                                                                    bassenget og kommer utenom prisen her. */}
                                                                <p className="mt-1.5 text-sm font-semibold text-slate-700">
                                                                    Inngangsbillett er ikke inkludert og kommer i tillegg
                                                                </p>
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-2 mt-3">
                                                                <span className="text-xs font-semibold text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 whitespace-nowrap">
                                                                    {erUtendors ? 'Ingen fast plan' : getDates(formData.selectedCourse, erUtendors).end}
                                                                </span>
                                                                <span className="text-xs font-semibold text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 whitespace-nowrap">
                                                                    {erUtendors ? 'Foreløpig gratis' : 'ca. kr 185,- per gang'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                     </div>

                                                     <div className="bg-amber-50/50 rounded-xl p-5 border border-amber-100 space-y-3">
                                                          <div className="flex gap-3 text-sm text-slate-600">
                                                                <Info size={18} className="shrink-0 text-amber-700/60 mt-0.5" />
                                                                <p className="leading-relaxed">
                                                                    {erUtendors ? 'Ingen inngangsbillett — vi møtes ute.' : inngangsbillettTekst(service.id, ageGroup)}
                                                                </p>
                                                            </div>
                                                                                                                            <div className="flex gap-3 text-sm text-slate-600">
                                                                    <Info size={18} className="shrink-0 text-amber-700/60 mt-0.5" />
                                                                    {!erUtendors && <p>Faktura kan deles opp ved behov, bare å ta kontakt om ønskelig å dele opp.</p>}
                                                                </div>
                                                     </div>
                                                </div>

                                                <div className="text-slate-600 text-sm leading-relaxed border-t border-slate-100 pt-6">
                                                    <p>{service.description.replace(/\*\*/g, '')}</p>
                                                    
                                                    {/* READ MORE EXPANDER */}
                                                    <div className="mt-4">
                                                        <button 
                                                            type="button"
                                                            onClick={() => setExpandedInfo(!expandedInfo)}
                                                            className="flex items-center gap-2 text-slate-900 font-semibold text-sm hover:text-slate-700 transition-colors group py-2 w-full"
                                                        >
                                                            <span>{expandedInfo ? 'Vis mindre info' : (erUtendors ? 'Les mer om treningene' : 'Les mer om hva vi gjør på kurset')}</span>
                                                            {expandedInfo ? <ChevronUp size={16} /> : <ChevronDown size={16} className="group-hover:translate-y-0.5 transition-transform" />}
                                                        </button>

                                                        {/* EXPANDABLE CONTENT */}
                                                        {expandedInfo && (
                                                            <div className="mt-6 space-y-6 animate-fade-in border-l-2 border-slate-100 pl-4 sm:pl-6 bg-slate-50/50 -ml-4 -mr-4 p-4 rounded-xl sm:ml-0 sm:mr-0 sm:bg-transparent sm:p-0">
                                                                
                                                                {/* CONTENT FOR BABY SWIMMING */}
                                                                {service.id === 'baby' ? (
                                                                    <>
                                                                         <div className="space-y-4">
                                                                            <h4 className="font-serif text-xl text-slate-900">Et minne for livet</h4>
                                                                            <p className="text-slate-600 leading-relaxed font-light">
                                                                                Babysvømming handler ikke om å lære å svømme teknisk, men om trygghet, mestring og en unik nærhet mellom forelder og barn.
                                                                                I vannet får babyen frihet til å bevege seg på en måte som ikke er mulig på land.
                                                                            </p>
                                                                            <img src="/images/baby_swimming_bw.jpg" alt="Babysvømming" loading="lazy" decoding="async" className="rounded-2xl w-full h-48 object-cover shadow-sm grayscale opacity-90 my-4" />
                                                                        </div>

                                                                        <div className="grid gap-4">
                                                                            <h4 className="font-serif text-lg text-slate-900 mt-2">Hva lærer vi?</h4>
                                                                            <ul className="space-y-3">
                                                                                {[
                                                                                    "Trygghet under vann (dykking er alltid frivillig)",
                                                                                    "Selvberging og rotasjon mot rygg",
                                                                                    "Griperefleks og balansetrening",
                                                                                    "Sosialt samspill med andre babyer"
                                                                                ].map((item, i) => (
                                                                                    <li key={i} className="flex items-start gap-3 text-sm text-slate-600">
                                                                                        <div className="mt-1 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                                                                                        {item}
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                        </div>

                                                                        <div className="bg-white p-4 rounded-xl border border-slate-200 text-sm space-y-2 shadow-sm">
                                                                            <p className="font-semibold text-slate-900">Praktisk info</p>
                                                                            <p className="text-slate-600">
                                                                                Vi har god og varm vanntemperatur (ca 34 grader).
                                                                                Husk badebleie! Det er gratis parkering utenfor hallen.
                                                                            </p>
                                                                        </div>
                                                                        {service.id === 'baby' && (
                                                                            <div className="flex gap-3 text-sm text-slate-400">
                                                                                <Info size={18} className="shrink-0 text-slate-500 mt-0.5" />
                                                                                <p>Om et helt semester er lenge pga permisjonstid, så gi oss beskjed. Vi kan ordne færre kursdager.</p>
                                                                            </div>
                                                                        )}
                                                                    </>
                                                                ) : service.id === 'toddler' ? (
                                                                    /* CONTENT FOR TODDLER SWIMMING */
                                                                    <>
                                                                        <div className="space-y-4">
                                                                             <h4 className="font-serif text-xl text-slate-900">Mestring og vannglede</h4>
                                                                             <p className="text-slate-600 leading-relaxed font-light">
                                                                                 Småbarnssvømming bygger videre på tryggheten fra babysvømming, eller gir en trygg start for nye.
                                                                                 Nå begynner vi med mer konkrete øvelser innbakt i lek og sang.
                                                                             </p>
                                                                        </div>
                                                                         <ul className="space-y-3 mt-2">
                                                                                {[
                                                                                    "Hoppe fra kanten og svømme tilbake",
                                                                                    "Dykke etter leker (for de som vil)",
                                                                                    "Flyte på rygg og mage",
                                                                                    "Grunnleggende arm- og beintak",
                                                                                    "Stuping fra kanten"
                                                                                ].map((item, i) => (
                                                                                    <li key={i} className="flex items-start gap-3 text-sm text-slate-600">
                                                                                        <div className="mt-1 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                                                                                        {item}
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                    </>
                                                                ) : service.id === 'kids_therapy' ? (
                                                                    /* CONTENT FOR KIDS THERAPY (Nybegynner / Øvet) */
                                                                    <div className="space-y-4">
                                                                         <h4 className="font-serif text-xl text-slate-900">Om kurset</h4>
                                                                         <p className="text-slate-600 leading-relaxed font-light">
                                                                             Dette kurset har fokus på trygghet, mestring og svømmeglede.
                                                                             Barna lærer grunnleggende svømmeteknikker gjennom lek og øvelser.
                                                                         </p>
                                                                         <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 text-sm flex gap-3">
                                                                             <Info size={18} className="shrink-0 text-amber-700 mt-0.5" />
                                                                             <p className="text-slate-700 font-medium">
                                                                                På dette partiet (Nybegynner og Øvet) skal en foresatt være med barnet ut i vannet.
                                                                             </p>
                                                                         </div>
                                                                    </div>
                                                                ) : (
                                                                    /* GENERIC CONTENT FOR OTHERS */
                                                                    <div className="space-y-4">
                                                                         <h4 className="font-serif text-xl text-slate-900">{'Om kurset'}</h4>
                                                                         <p className="text-slate-600 leading-relaxed font-light">
                                                                             {'Dette kurset'} har fokus på trygghet, mestring og svømmeglede. Våre instruktører
                                                                             gir tett oppfølging for å sikre god progresjon.
                                                                         </p>
                                                                    </div>
                                                                )}
                                                                <div className="space-y-3 pt-3 border-t border-white/5">
                                                                    <div className="flex gap-3 text-sm text-slate-400">
                                                                        <Info size={18} className="shrink-0 text-slate-500 mt-0.5" />
                                                                        <p>
                                                                            {(() => {
                                                                                if (service.id === 'baby' || service.id === 'toddler') {
                                                                                    return `${erUtendors ? 'Ingen inngangsbillett — vi møtes ute.' : inngangsbillettTekst(service.id, ageGroup)} Inngang kjøpes på Risenga.`;
                                                                                }
                                                                                if (service.id === 'kids_therapy') {
                                                                                    if (ageGroup.includes('Øvet') && !ageGroup.includes('Litt')) return "Inngang kommer i tillegg, og kjøpes på Risenga.";
                                                                                    return `${erUtendors ? 'Ingen inngangsbillett — vi møtes ute.' : inngangsbillettTekst(service.id, ageGroup)} Inngang kjøpes på Risenga.`;
                                                                                }
                                                                         return "Inngang kjøpes på Risenga.";
                                                                            })()}
                                                                        </p>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </>
                                    );
                                })()}
                            </div>
                        )}

                        {step === 2 && (
                            <div className="space-y-6 animate-fade-in p-6">
                                <div className="space-y-4">
                                    <h3 className="text-lg font-serif text-slate-900">{'Informasjon om foresatte'}</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {renderNordicInput('parentFirstName', 'Fornavn *')}
                                        {renderNordicInput('parentLastName', 'Etternavn *')}
                                    </div>
                                    {renderNordicInput('email', 'E-post *', 'email')}
                                    {renderNordicInput('phone', 'Mobilnummer *', 'tel')}
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="space-y-6 animate-fade-in p-6">
                                <div className="space-y-4">
                                    <h3 className="text-lg font-serif text-slate-900">{'Informasjon om barnet'}</h3>
                                    <p className="text-slate-500 text-sm">{'Vi trenger litt info for å plassere barnet på riktig nivå.'}</p>
                                    {!formData.isParticipantSameAsParent && (
                                        <>
                                            {renderNordicInput('childFirstName', 'Barnets fulle navn *')}
                                        </>
                                    )}
                                    {renderNordicInput('childBirthDate', 'Fødselsdato (DD.MM.ÅÅÅÅ) *')}
                                </div>
                            </div>
                        )}

                        {step === 4 && (
                            <div className="space-y-6 animate-fade-in p-6">
                                <div className="space-y-4">
                                    <h3 className="text-lg font-serif text-slate-900">Adresse og detaljer</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="md:col-span-2">
                                            {renderNordicInput('address', 'Gateadresse *')}
                                        </div>
                                        <div className="md:col-span-2">
                                            {renderNordicInput('zipCity', 'Postnr og Sted *')}
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-slate-600 mb-1">Hvor hørte du om oss? *</label>
                                        <div className="relative">
                                            <textarea
                                                name="heardAboutUs"
                                                value={formData.heardAboutUs}
                                                onChange={handleChange}
                                                onFocus={handleFieldFocus}
                                                rows={2}
                                                className={`w-full bg-slate-50 border rounded-xl px-4 py-3 text-slate-900 focus:ring-2 focus:ring-slate-900 focus:border-slate-900 outline-none transition-all resize-none shadow-sm ${errors.heardAboutUs ? 'border-rose-500' : 'border-slate-200 focus:shadow-[0_0_10px_rgba(15,23,42,0.1)]'
                                                    }`}
                                            />
                                            {errors.heardAboutUs && (
                                                <div className="absolute right-3 top-3 text-rose-500 pointer-events-none">
                                                    <AlertCircle size={18} />
                                                </div>
                                            )}
                                        </div>
                                        {errors.heardAboutUs && (
                                            <p className="text-rose-500 text-xs mt-1 ml-1 animate-fade-in">{errors.heardAboutUs}</p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-slate-600 mb-1">Spørsmål kan skrives her (valgfritt)</label>
                                        <div className="relative">
                                            <textarea
                                                name="message"
                                                value={formData.message}
                                                onChange={handleChange}
                                                onFocus={handleFieldFocus}
                                                rows={2}
                                                className={`w-full bg-slate-50 border rounded-xl px-4 py-3 text-slate-900 focus:ring-2 focus:ring-slate-900 focus:border-slate-900 outline-none transition-all resize-none shadow-sm border-slate-200 focus:shadow-[0_0_10px_rgba(15,23,42,0.1)]`}
                                                placeholder={"Har du noen spørsmål eller noe du vil legge til?"}
                                            />
                                        </div>
                                    </div>
                                    <div className={`bg-slate-50 p-4 rounded-xl border ${errors.termsAccepted ? 'border-rose-500/50 bg-rose-50' : 'border-slate-200'}`}>
                                        {(
                                            /* STANDARD VILKÅR — for alle andre kurs */
                                            <label className="flex items-center gap-3 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={formData.termsAccepted === 'Ja'}
                                                    onChange={(e) => {
                                                        setFormData(prev => ({ ...prev, termsAccepted: e.target.checked ? 'Ja' : '' }));
                                                        if (e.target.checked && errors.termsAccepted) {
                                                            setErrors(prev => {
                                                                const newErrors = { ...prev };
                                                                delete newErrors.termsAccepted;
                                                                return newErrors;
                                                            });
                                                        }
                                                    }}
                                                    className="w-5 h-5 rounded border-slate-300 text-slate-900 focus:ring-slate-800 bg-white"
                                                />
                                                <span className="text-sm text-slate-600">
                                                    Jeg aksepterer <button type="button" onClick={() => setShowTerms(true)} className="text-slate-900 underline hover:no-underline font-medium transition-colors">vilkårene</button> {erUtendors ? 'for utendørstreningene' : 'for påmelding'} *
                                                </span>
                                            </label>
                                        )}
                                        {/* Personvernet har ingen egen avkrysning. Erklæringen er
                                            informasjon foreldre har krav på etter personvern-
                                            forordningen artikkel 13, ikke noe de godtar. Grunnlaget
                                            for behandlingen er avtalen om kursplassen — ble den
                                            gjort om til et samtykke, kunne det trekkes tilbake, og
                                            da sto vi uten grunnlag til å fullføre påmeldingen. */}
                                        <p className="text-xs text-slate-500 mt-3 ml-8 leading-relaxed">
                                            Vi behandler opplysningene som beskrevet i{' '}
                                            <a href="/personvern" target="_blank" rel="noopener noreferrer" className="text-slate-700 underline hover:no-underline">personvernerklæringen</a>.
                                        </p>
                                        {errors.termsAccepted && (
                                            <p className="text-rose-500 text-xs mt-2 ml-8 animate-fade-in">{errors.termsAccepted}</p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {step === 5 && (
                            <div className="space-y-6 animate-fade-in p-6">
                                <h3 className="text-lg font-serif text-slate-900 text-center">Se over og send inn</h3>
                                <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200 space-y-4 text-sm">
                                    <div className="flex justify-between border-b border-slate-200 pb-2">
                                        <span className="text-slate-500">{'Kurs'}</span>
                                        <span className="text-slate-900 font-medium text-right">{formData.selectedCourse}</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200 pb-2">
                                        <span className="text-slate-500">{'Foresatt'}</span>
                                        <span className="text-slate-900 font-medium text-right">{formData.parentFirstName} {formData.parentLastName}</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200 pb-2">
                                        <span className="text-slate-500">Oppstart</span>
                                        <span className="text-slate-900 font-medium text-right">{getDates(formData.selectedCourse, erUtendors).start}</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200 pb-2">
                                        <span className="text-slate-500">Varighet</span>
                                        <span className="text-slate-900 font-medium text-right">{getDates(formData.selectedCourse, erUtendors).end}</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200 pb-2">
                                        <span className="text-slate-500">{'Barn'}</span>
                                        <span className="text-slate-900 font-medium text-right">
                                            {formData.isParticipantSameAsParent 
                                                ? `${formData.parentFirstName} ${formData.parentLastName}` 
                                                : formData.childFirstName} ({formData.childBirthDate})
                                        </span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200 pb-2">
                                        <span className="text-slate-500">Kontakt</span>
                                        <div className="text-right">
                                            <div className="text-slate-900 font-medium">{formData.email}</div>
                                            <div className="text-slate-500">{formData.phone}</div>
                                        </div>
                                    </div>
                                </div>
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex gap-3 shadow-sm">
                                    <FileText className="text-slate-700 shrink-0" size={20} />
                                    <p className="text-sm text-slate-600">
                                        {isWaitlist
                                            ? 'Når du trykker "Sett på venteliste" sendes informasjonen til oss. Vi sender deg en bekreftelse på e-post så snart vi har funnet plass.'
                                            : 'Når du trykker "Fullfør påmelding" sendes informasjonen til oss. Du vil motta en bekreftelse på e-post kort tid etterpå.'}
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Scroll-down indicator - positioned above footer */}
                    {canScrollDown && step > 1 && step < 5 && (
                        <div className="relative pointer-events-none z-10" style={{ marginTop: '-3.5rem', marginBottom: '-1px' }}>
                            <div className="h-14 bg-gradient-to-t from-white via-white/80 to-transparent" />
                            <div className="absolute bottom-1 left-1/2 -translate-x-1/2 pointer-events-auto">
                                <button
                                    onClick={() => {
                                        const el = scrollContainerRef.current;
                                        if (el) el.scrollBy({ top: 150, behavior: 'smooth' });
                                    }}
                                    className="flex flex-col items-center gap-0.5 text-slate-400 hover:text-slate-600 transition-colors"
                                    aria-label="Scroll ned"
                                >
                                    <span className="text-[10px] font-semibold uppercase tracking-widest">Mer under</span>
                                    <ChevronDown size={18} className="animate-scroll-bounce" />
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Footer Buttons */}
                    <div className="p-6 border-t border-slate-100 bg-white flex justify-between items-center">
                        {step > 1 ? (
                            <button
                                onClick={handleBack}
                                className="flex items-center gap-2 text-slate-400 hover:text-slate-700 transition-colors px-4 py-2 rounded-lg hover:bg-slate-50"
                            >
                                <ChevronLeft size={20} /> Tilbake
                            </button>
                        ) : (<div></div>)}

                        {step < 5 ? (
                            <button
                                onClick={handleNext}
                                className={`group relative p-[1px] rounded-full overflow-hidden shadow-sm hover:shadow-md transition-all outline-none focus:outline-none ${step === 1 ? 'w-full' : ''}`}
                                style={{ WebkitTapHighlightColor: 'transparent' }}
                            >
                                <div className="relative h-full w-full bg-slate-900 hover:bg-slate-800 rounded-full px-6 py-3 flex items-center justify-center gap-2 transition-colors">
                                    {step === 1 ? (
                                        <div className="flex flex-col items-center leading-none">
                                            <div className="flex items-center gap-2 text-white text-lg font-medium uppercase tracking-wider">
                                                {isWaitlist ? 'Sett på venteliste' : erUtendors ? 'Vis din interesse' : 'Meld på'} <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                                            </div>
                                            <span className="text-slate-300 text-xs font-medium uppercase tracking-wide mt-0.5">{isWaitlist ? 'Du får beskjed hvis det blir ledig plass' : erUtendors ? 'Du får beskjed om tid og sted før hver økt' : 'Start påmeldingen nå'}</span>
                                        </div>
                                    ) : (
                                        <span className="text-white text-lg font-medium uppercase tracking-wider flex items-center gap-2">
                                            Neste <ChevronRight size={20} className="group-hover:translate-x-1 transition-transform" />
                                        </span>
                                    )}
                                </div>
                            </button>
                        ) : (
                            <div className="flex flex-col items-end gap-2">
                                {status === 'error' && (
                                    <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800 max-w-xs text-right">
                                        <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
                                        <span>{avvistTekst || <>Noe gikk galt. Din påmelding er sannsynligvis mottatt – sjekk e-posten din, eller ring <strong>419 06 445</strong>. Du kan også prøve igjen.</>}</span>
                                    </div>
                                )}
                                <div ref={robotsjekk.holder} />
                                <button
                                    onClick={handleSubmit}
                                    disabled={status === 'submitting' || status === 'success'}
                                    className={`group relative p-[1px] rounded-full overflow-hidden shadow-lg hover:shadow-xl transition-all outline-none focus:outline-none ${status === 'submitting' || status === 'success' ? 'opacity-70 cursor-not-allowed pointer-events-none' : 'hover:-translate-y-0.5'}`}
                                    style={{ WebkitTapHighlightColor: 'transparent' }}
                                >
                                    <div className="relative h-full w-full bg-slate-900 hover:bg-slate-800 rounded-full px-8 py-3 flex items-center justify-center gap-2 transition-colors">
                                        <span className="text-white text-lg font-medium uppercase tracking-wider flex items-center gap-2">
                                            {status === 'submitting' ? (
                                                <>
                                                    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                    </svg>
                                                    Sender...
                                                </>
                                            ) : status === 'success' ? (
                                                <>Sendt! <CheckCircle size={20} className="animate-bounce" /></>
                                            ) : status === 'error' ? (
                                                <>Prøv igjen <Send size={20} className="group-hover:translate-x-1 transition-transform" /></>
                                            ) : (
                                                <>{isWaitlist ? 'Sett på venteliste' : 'Fullfør påmelding'} <Send size={20} className="group-hover:translate-x-1 transition-transform" /></>
                                            )}
                                        </span>
                                    </div>
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                
                {/* Friendly Error Toast */}
                {showErrorToast && (
                    <div className="fixed inset-x-0 bottom-6 z-[70] flex justify-center pointer-events-none px-4 animate-fade-in-up">
                         <div className="bg-slate-900/95 backdrop-blur-md text-white px-5 py-4 rounded-2xl shadow-2xl flex items-center gap-3 sm:gap-4 border border-white/10 w-fit max-w-full pointer-events-auto">
                            <div className="w-10 h-10 rounded-full bg-rose-500/20 flex items-center justify-center shrink-0">
                                <span className="text-xl">😊</span>
                            </div>
                            <div className="min-w-0 flex-1">
                                <h4 className="font-bold text-sm text-white">Nesten i mål!</h4>
                                <p className="text-slate-300 text-xs text-wrap leading-tight">Fyll ut de siste feltene så går vi videre 🌟</p>
                            </div>
                            <button onClick={() => setShowErrorToast(false)} className="ml-1 text-slate-400 hover:text-white shrink-0 p-2 -mr-2">
                                <X size={18} />
                            </button>
                         </div>
                    </div>
                )}
                
                <TermsModal isOpen={showTerms} onClose={() => setShowTerms(false)} theme={theme} serviceId={service?.id} />
            </div>,
            document.body
        );
    }

    return createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-sm" onClick={onClose}></div>

            <div className={`relative w-full max-w-lg bg-slate-900 rounded-3xl shadow-2xl border border-white/10 flex flex-col overflow-hidden max-h-[90vh] animate-fade-in ${isShaking ? 'animate-shake-custom' : ''}`}>
               
                {/* Shake Animation Style - Universal */}
                <style>{`
                    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
                    @keyframes shake {
                        10%, 90% { transform: translate3d(-1px, 0, 0); }
                        20%, 80% { transform: translate3d(2px, 0, 0); }
                        30%, 50%, 70% { transform: translate3d(-4px, 0, 0); }
                        40%, 60% { transform: translate3d(4px, 0, 0); }
                    }
                    @keyframes scrollBounce {
                        0%, 100% { transform: translateY(0); }
                        50% { transform: translateY(6px); }
                    }
                    .animate-fade-in { animation: fadeIn 0.3s ease-out forwards; }
                    .animate-shake-custom { animation: shake 0.5s cubic-bezier(.36,.07,.19,.97) both; }
                    .animate-scroll-bounce { animation: scrollBounce 1.5s ease-in-out infinite; }
                `}</style>

                {/* Header */}
                <div className="p-6 border-b border-white/10 bg-slate-900/50 flex justify-between items-center">
                    <div>
                        <h2 className="text-xl font-bold text-white">Påmelding</h2>
                        <p className="text-cyan-400 text-sm font-medium truncate max-w-xs">{formData.selectedCourse}</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400 hover:text-white">
                        <X size={24} />
                    </button>
                </div>

                {/* Progress Bar */}
                <div className="px-6 pt-6 pb-2">
                    <div className="flex justify-between relative">
                        {/* Connecting Line */}
                        <div className="absolute top-1/2 left-0 w-full h-0.5 bg-slate-800 -z-10 transform -translate-y-1/2"></div>
                        <div
                            className="absolute top-1/2 left-0 h-0.5 bg-cyan-400 -z-10 transform -translate-y-1/2 transition-all duration-500 shadow-[0_0_15px_rgba(34,211,238,0.8)]"
                            style={{ width: `${((step - 1) / (steps.length - 1)) * 100}%` }}
                        ></div>

                        {steps.map((s) => (
                            <div
                                key={s.id}
                                onClick={() => handleStepClick(s.id)}
                                className="flex flex-col items-center gap-3 cursor-pointer group"
                            >
                                <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all duration-500 ${step >= s.id
                                    ? 'bg-cyan-500 border-cyan-300 text-slate-900 shadow-[0_0_25px_rgba(34,211,238,0.6)] scale-125 ring-4 ring-cyan-500/20'
                                    : 'bg-slate-900 border-slate-700 text-slate-500'
                                    }`}>
                                    <s.icon size={20} strokeWidth={step >= s.id ? 3 : 2} />
                                </div>
                                <span className={`text-sm font-bold tracking-wide transition-colors duration-500 ${step >= s.id ? 'text-cyan-300 drop-shadow-[0_0_10px_rgba(34,211,238,0.5)]' : 'text-slate-600'
                                    }`}>{s.title}</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Content */}
                <div ref={scrollContainerRef} onScroll={checkScrollability} className="flex-1 overflow-y-auto p-0 custom-scrollbar bg-slate-900">
                    {step === 1 && (
                        <div className="animate-fade-in flex flex-col h-full">
                            {(() => {
                                // Parse selectedCourse string
                                // Format: "Level: AgeGroup (Day Time)" or "Level (Day Time)"
                                const match = formData.selectedCourse.match(/^(.+?)(?:: (.+?))? \((.+?) (.+?)\)$/);
                                let level = '', ageGroup = '', day = '', time = '';

                                if (match) {
                                    level = match[1];
                                    ageGroup = match[2] || '';
                                    day = match[3];
                                    time = match[4];
                                } else {
                                    // Fallback parsing
                                    const parts = formData.selectedCourse.split('(');
                                    level = parts[0]?.trim();
                                    const timeParts = parts[1]?.replace(')', '').split(' ');
                                    day = timeParts?.[0] || '';
                                    time = timeParts?.slice(1).join(' ') || '';
                                }

                                // Find service data
                                let service;

                                // 1. Try using the explicitly passed serviceId
                                if (serviceId) {
                                    service = SERVICES.find(s => s.id === serviceId);
                                }

                                // 2. If not found, try to match via SCHEDULE_DATA (most reliable fallback)
                                if (!service) {
                                    const scheduleDay = SCHEDULE_DATA.find(d => d.day === day);
                                    const session = scheduleDay?.sessions.find(s => s.time === time && s.level === level);
                                    if (session) {
                                        service = SERVICES.find(s => s.id === session.serviceId);
                                    }
                                }

                                // 3. Last resort: fuzzy match on title (prone to errors like Barn vs Småbarn)
                                if (!service) {
                                    service = SERVICES.find(s => s.title.toLowerCase().includes(level.toLowerCase()) || level.toLowerCase().includes(s.title.toLowerCase()));
                                }

                                // Fallback to first service if still not found (shouldn't happen if data is consistent)
                                if (!service) service = SERVICES[0];

                                const fullTitle = ageGroup ? `${level}: ${ageGroup}` : level;

                                const getStartDate = (d: string) => {
                                    if (d.toLowerCase().includes('onsdag')) return SEMESTER.onsdag.startTekst;
                                    if (d.toLowerCase().includes('torsdag')) return SEMESTER.torsdag.startTekst;
                                    return 'januar 2027';
                                };

                                return (
                                    <>
                                        {/* Header Image */}
                                        <div className="relative h-48 sm:h-64 w-full shrink-0">
                                            <img
                                                src={service.imageUrl}
                                                alt={service.title}
                                                loading="lazy"
                                                decoding="async"
                                                className="w-full h-full object-cover"
                                            />
                                            <div className="absolute inset-0 bg-gradient-to-t from-slate-900 to-transparent opacity-60"></div>
                                        </div>

                                        {/* Content */}
                                        <div className="px-6 pt-6 pb-6 space-y-6">
                                            <div>
                                                <h2 className="text-2xl font-bold text-white leading-tight mb-2">{fullTitle}</h2>
                                                <div className="flex items-center gap-2 text-slate-400 text-sm font-medium">
                                                    <MapPin size={16} className="text-cyan-500" />
                                                    {service.details.location.split(',')[0]}
                                                </div>
                                            </div>

                                            {/* Info Grid */}
                                            <div className="grid grid-cols-2 gap-4">
                                                <div className="bg-slate-800/50 p-4 rounded-2xl border border-white/5 flex flex-col justify-between">
                                                    <div className="flex items-center gap-2 text-cyan-400 mb-3">
                                                        <Calendar size={18} />
                                                        <span className="text-xs font-bold uppercase tracking-wider">Dag</span>
                                                    </div>
                                                    <div>
                                                        <p className="text-white font-bold text-lg capitalize">{day}</p>
                                                        <p className="text-sm text-slate-400 mt-1">Oppstart {getStartDate(day)}</p>
                                                    </div>
                                                </div>
                                                <div className="bg-slate-800/50 p-4 rounded-2xl border border-white/5 flex flex-col justify-between">
                                                    <div className="flex items-center gap-2 text-cyan-400 mb-3">
                                                        <Clock size={18} />
                                                        <span className="text-xs font-bold uppercase tracking-wider">Tid</span>
                                                    </div>
                                                    <div>
                                                        <p className="text-white font-bold text-lg">{time}</p>
                                                        <p className="text-sm text-slate-400 mt-1">{service.details.duration}</p>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Premium Price Section - Default Theme */}
                                            <div className="bg-gradient-to-br from-slate-800/80 to-slate-900 p-6 rounded-3xl border border-white/10 shadow-2xl relative overflow-hidden">
                                                {/* Soft glow effect */}
                                                <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/10 blur-3xl rounded-full pointer-events-none"></div>
                                                
                                                <div className="relative z-10">
                                                    <div>
                                                        <h3 className="text-slate-400 font-bold text-[10px] uppercase tracking-widest mb-1.5">
                                                            {erUtendors ? 'Treningsavgift' : 'Kursavgift'}
                                                        </h3>
                                                        <p className="text-4xl font-serif text-white tracking-tight">{service.details.price}</p>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2 mt-3">
                                                        <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl text-xs text-slate-300 font-medium whitespace-nowrap backdrop-blur-md shadow-sm">
                                                            {erUtendors ? 'Ingen fast plan' : getDates(formData.selectedCourse, erUtendors).end}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl text-xs text-slate-300 font-medium whitespace-nowrap backdrop-blur-md shadow-sm">
                                                            {erUtendors ? 'Foreløpig gratis' : 'ca. kr 185,- per gang'}
                                                        </span>
                                                    </div>
                                                </div>
                                                
                                                <div className="mt-6 pt-5 border-t border-white/10 flex gap-3 text-sm text-slate-400 relative z-10">
                                                    <Info size={16} className="shrink-0 text-cyan-500 mt-0.5" />
                                                                                                        <p className="leading-relaxed">
                                                        {erUtendors ? 'Øktene er foreløpig gratis. Ingen faktura.' : 'Faktura kan deles opp ved behov, bare å ta kontakt om ønskelig å dele opp.'}
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Description */}
                                                <div className="text-slate-300 text-sm leading-relaxed border-t border-white/10 pt-6">
                                                    <p>{service.description.replace(/\*\*/g, '')}</p>
                                                    
                                                    {/* READ MORE EXPANDER */}
                                                    <div className="mt-4">
                                                        <button 
                                                            type="button"
                                                            onClick={() => setExpandedInfo(!expandedInfo)}
                                                            className="flex items-center gap-2 text-cyan-400 font-semibold text-sm hover:text-cyan-300 transition-colors group py-2"
                                                        >
                                                            <span>{expandedInfo ? 'Vis mindre info' : (erUtendors ? 'Les mer om treningene' : 'Les mer om hva vi gjør på kurset')}</span>
                                                            {expandedInfo ? <ChevronUp size={16} /> : <ChevronDown size={16} className="group-hover:translate-y-0.5 transition-transform" />}
                                                        </button>

                                                        {/* EXPANDABLE CONTENT */}
                                                        {expandedInfo && (
                                                            <div className="mt-6 space-y-6 animate-fade-in border-l-2 border-white/10 pl-4 sm:pl-6 bg-slate-800/30 -ml-4 -mr-4 p-4 rounded-xl sm:ml-0 sm:mr-0 sm:bg-transparent sm:p-0">
                                                                
                                                                {/* CONTENT FOR BABY SWIMMING */}
                                                                {service.id === 'baby' ? (
                                                                    <>
                                                                         <div className="space-y-4">
                                                                            <h4 className="font-serif text-xl text-white">Et minne for livet</h4>
                                                                            <p className="text-slate-300 leading-relaxed font-light">
                                                                                Babysvømming handler ikke om å lære å svømme teknisk, men om trygghet, mestring og en unik nærhet mellom forelder og barn.
                                                                                I vannet får babyen frihet til å bevege seg på en måte som ikke er mulig på land.
                                                                            </p>
                                                                            <img src="/images/baby_swimming_bw.jpg" alt="Babysvømming" loading="lazy" decoding="async" className="rounded-2xl w-full h-48 object-cover shadow-sm grayscale opacity-90 my-4" />
                                                                        </div>

                                                                        <div className="grid gap-4">
                                                                            <h4 className="font-serif text-lg text-white mt-2">Hva lærer vi?</h4>
                                                                            <ul className="space-y-3">
                                                                                {[
                                                                                    "Trygghet under vann (dykking er alltid frivillig)",
                                                                                    "Selvberging og rotasjon mot rygg",
                                                                                    "Griperefleks og balansetrening",
                                                                                    "Sosialt samspill med andre babyer"
                                                                                ].map((item, i) => (
                                                                                    <li key={i} className="flex items-start gap-3 text-sm text-slate-300">
                                                                                        <div className="mt-1 w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                                                                                        {item}
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                        </div>

                                                                        <div className="bg-slate-800 p-4 rounded-xl border border-white/10 text-sm space-y-2 shadow-sm">
                                                                            <p className="font-semibold text-white">Praktisk info</p>
                                                                            <p className="text-slate-300">
                                                                                Vi har god og varm vanntemperatur (ca 34 grader).
                                                                                Husk badebleie! Det er gratis parkering utenfor hallen.
                                                                            </p>
                                                                        </div>
                                                                        {service.id === 'baby' && (
                                                                            <div className="flex gap-3 text-sm text-slate-400">
                                                                                <Info size={18} className="shrink-0 text-slate-500 mt-0.5" />
                                                                                <p>Om et helt semester er lenge pga permisjonstid, så gi oss beskjed. Vi kan ordne færre kursdager.</p>
                                                                            </div>
                                                                        )}
                                                                    </>
                                                                ) : service.id === 'toddler' ? (
                                                                    /* CONTENT FOR TODDLER SWIMMING */
                                                                    <>
                                                                        <div className="space-y-4">
                                                                             <h4 className="font-serif text-xl text-white">Mestring og vannglede</h4>
                                                                             <p className="text-slate-300 leading-relaxed font-light">
                                                                                 Småbarnssvømming bygger videre på tryggheten fra babysvømming, eller gir en trygg start for nye.
                                                                                 Nå begynner vi med mer konkrete øvelser innbakt i lek og sang.
                                                                             </p>
                                                                        </div>
                                                                         <ul className="space-y-3 mt-2">
                                                                                {[
                                                                                    "Hoppe fra kanten og svømme tilbake",
                                                                                    "Dykke etter leker (for de som vil)",
                                                                                    "Flyte på rygg og mage",
                                                                                    "Grunnleggende arm- og beintak"
                                                                                ].map((item, i) => (
                                                                                    <li key={i} className="flex items-start gap-3 text-sm text-slate-300">
                                                                                        <div className="mt-1 w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                                                                                        {item}
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                    </>
                                                                ) : (
                                                                    /* GENERIC CONTENT FOR OTHERS */
                                                                    <div className="space-y-4">
                                                                         <h4 className="font-serif text-xl text-white">{'Om kurset'}</h4>
                                                                         <p className="text-slate-300 leading-relaxed font-light">
                                                                             {'Dette kurset'} har fokus på trygghet, mestring og svømmeglede. Våre instruktører
                                                                             er i vannet sammen med barna (unntatt på videregående nivåer) for å gi best mulig oppfølging.
                                                                         </p>
                                                                          <div className="bg-slate-800 p-4 rounded-xl border border-white/10 text-sm">
                                                                             <p className="text-slate-300">
                                                                                Møt gjerne opp 15 minutter før timen starter for å skifte.
                                                                                Vi møtes ved bassengkanten. Velkommen!
                                                                             </p>
                                                                         </div>
                                                                    </div>
                                                                )}
                                                                <div className="space-y-3 pt-3 border-t border-white/5">
                                                                    <div className="flex gap-3 text-sm text-slate-400">
                                                                        <Info size={18} className="shrink-0 text-slate-500 mt-0.5" />
                                                                        <p>
                                                                            {(() => {
                                                                                if (service.id === 'baby' || service.id === 'toddler') {
                                                                                    return `${erUtendors ? 'Ingen inngangsbillett — vi møtes ute.' : inngangsbillettTekst(service.id, ageGroup)} Inngang kjøpes på Risenga.`;
                                                                                }
                                                                                if (service.id === 'kids_therapy') {
                                                                                    if (ageGroup.includes('Øvet') && !ageGroup.includes('Litt')) return "Inngang kommer i tillegg, og kjøpes på Risenga.";
                                                                                    return `${erUtendors ? 'Ingen inngangsbillett — vi møtes ute.' : inngangsbillettTekst(service.id, ageGroup)} Inngang kjøpes på Risenga.`;
                                                                                }
                                                                         return "Inngang kjøpes på Risenga.";
                                                                            })()}
                                                                        </p>
                                                                    </div>
                                                                    {service.id !== 'baby' && (
                                                                        <div className="flex gap-3 text-sm text-slate-400">
                                                                            <Info size={18} className="shrink-0 text-slate-500 mt-0.5" />
                                                                            <p>En foresatt er med i vannet med barnet på dette kurset.</p>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </>
                                    );
                            })()}
                        </div>
                    )}

                    {step === 2 && (
                        <div className="space-y-6 animate-fade-in p-6">
                            <div className="space-y-4">
                                <h3 className="text-lg font-bold text-white">{'Informasjon om foresatte'}</h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {renderInput('parentFirstName', 'Fornavn *')}
                                    {renderInput('parentLastName', 'Etternavn *')}
                                </div>
                                {renderInput('email', 'E-post *', 'email')}
                                {renderInput('phone', 'Mobilnummer *', 'tel')}
                            </div>
                        </div>
                    )}

                    {step === 3 && (
                        <div className="space-y-6 animate-fade-in p-6">
                            <div className="space-y-4">
                                <h3 className="text-lg font-bold text-white">{'Informasjon om barnet'}</h3>
                                <p className="text-slate-400 text-sm">{'Vi trenger litt info for å plassere barnet på riktig nivå.'}</p>
                                {!formData.isParticipantSameAsParent && (
                                    renderInput('childFirstName', 'Barnets fulle navn *')
                                )}
                                {renderInput('childBirthDate', 'Fødselsdato (DD.MM.ÅÅÅÅ) *')}
                            </div>
                        </div>
                    )}

                    {step === 4 && (
                        <div className="space-y-6 animate-fade-in p-6">
                            <div className="space-y-4">
                                <h3 className="text-lg font-bold text-white">Adresse og detaljer</h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="md:col-span-2">
                                        {renderInput('address', 'Gateadresse *')}
                                    </div>
                                    <div className="md:col-span-2">
                                        {renderInput('zipCity', 'Postnr og Sted *')}
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-400 mb-1">Hvor hørte du om oss? *</label>
                                    <div className="relative">
                                        <textarea
                                            name="heardAboutUs"
                                            value={formData.heardAboutUs}
                                            onChange={handleChange}
                                            onFocus={handleFieldFocus}
                                            rows={2}
                                            className={`w-full bg-slate-800 border rounded-xl px-4 py-3 text-white focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 outline-none transition-all resize-none shadow-inner ${errors.heardAboutUs ? 'border-red-500' : 'border-slate-700 focus:shadow-[0_0_10px_rgba(34,211,238,0.2)]'
                                                }`}
                                        />
                                        {errors.heardAboutUs && (
                                            <div className="absolute right-3 top-3 text-red-500 pointer-events-none">
                                                <AlertCircle size={18} />
                                            </div>
                                        )}
                                    </div>
                                    {errors.heardAboutUs && (
                                        <p className="text-red-400 text-xs mt-1 ml-1 animate-fade-in">{errors.heardAboutUs}</p>
                                    )}
                                </div>
                                <div className="animate-fade-in" style={{ animationDelay: '0.1s' }}>
                                    <label className="block text-sm font-medium text-slate-400 mb-1">Spørsmål eller kommentar (Valgfritt)</label>
                                    <div className="relative">
                                        <textarea
                                            name="message"
                                            value={formData.message}
                                            onChange={handleChange}
                                            onFocus={handleFieldFocus}
                                            rows={2}
                                            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-white focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 outline-none transition-all resize-none shadow-inner focus:shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                                            placeholder="Har du noen spørsmål eller noe du vil legge til?"
                                        />
                                    </div>
                                </div>
                                <div className={`bg-slate-800/50 p-4 rounded-xl border ${errors.termsAccepted ? 'border-red-500/50 bg-red-500/5' : 'border-white/5'}`}>
                                    {(
                                        /* STANDARD VILKÅR — for alle andre kurs (dark) */
                                        <label className="flex items-center gap-3 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={formData.termsAccepted === 'Ja'}
                                                onChange={(e) => {
                                                    setFormData(prev => ({ ...prev, termsAccepted: e.target.checked ? 'Ja' : '' }));
                                                    if (e.target.checked && errors.termsAccepted) {
                                                        setErrors(prev => {
                                                            const newErrors = { ...prev };
                                                            delete newErrors.termsAccepted;
                                                            return newErrors;
                                                        });
                                                    }
                                                }}
                                                className="w-5 h-5 rounded border-slate-600 text-cyan-500 focus:ring-cyan-500 bg-slate-700"
                                            />
                                            <span className="text-sm text-slate-300">
                                                Jeg aksepterer <button type="button" onClick={() => setShowTerms(true)} className="text-cyan-400 hover:underline focus:outline-none hover:text-cyan-300 transition-colors">vilkårene</button> for påmelding *
                                            </span>
                                        </label>
                                    )}
                                    {/* Se forklaringen ved den andre vilkårsboksen: personvernet
                                        er informasjon, ikke noe som krysses av. */}
                                    <p className="text-xs text-slate-400 mt-3 ml-8 leading-relaxed">
                                        Vi behandler opplysningene som beskrevet i{' '}
                                        <a href="/personvern" target="_blank" rel="noopener noreferrer" className="text-slate-300 underline hover:no-underline">personvernerklæringen</a>.
                                    </p>
                                    {errors.termsAccepted && (
                                        <p className="text-red-400 text-xs mt-2 ml-8 animate-fade-in">{errors.termsAccepted}</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {step === 5 && (
                        <div className="space-y-6 animate-fade-in p-6">
                            <h3 className="text-lg font-bold text-white text-center">Se over og send inn</h3>

                            <div className="bg-slate-800/50 rounded-2xl p-6 border border-white/5 space-y-4 text-sm">
                                <div className="flex justify-between border-b border-white/5 pb-2">
                                    <span className="text-slate-400">{'Kurs'}</span>
                                    <span className="text-white font-medium text-right">{formData.selectedCourse}</span>
                                </div>
                                <div className="flex justify-between border-b border-white/5 pb-2">
                                    <span className="text-slate-400">{'Foresatt'}</span>
                                    <span className="text-white font-medium text-right">{formData.parentFirstName} {formData.parentLastName}</span>
                                </div>
                                <div className="flex justify-between border-b border-white/5 pb-2">
                                    <span className="text-slate-400">{'Barn'}</span>
                                    <span className="text-white font-medium text-right">
                                        {formData.isParticipantSameAsParent 
                                            ? `${formData.parentFirstName} ${formData.parentLastName}` 
                                            : formData.childFirstName} ({formData.childBirthDate})
                                    </span>
                                </div>
                                <div className="flex justify-between border-b border-white/5 pb-2">
                                    <span className="text-slate-400">Kontakt</span>
                                    <div className="text-right">
                                        <div className="text-white font-medium">{formData.email}</div>
                                        <div className="text-slate-400">{formData.phone}</div>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-cyan-500/10 border border-cyan-500/20 rounded-xl p-4 flex gap-3 shadow-[0_0_15px_rgba(34,211,238,0.1)]">
                                <FileText className="text-cyan-400 shrink-0" size={20} />
                                <p className="text-sm text-cyan-200">
                                    {isWaitlist
                                        ? 'Når du trykker "Sett på venteliste" sendes informasjonen til oss. Vi sender deg en bekreftelse på e-post så snart vi har funnet plass.'
                                        : 'Når du trykker "Fullfør påmelding" sendes informasjonen til oss. Du vil motta en bekreftelse på e-post kort tid etterpå.'}
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Scroll-down indicator - positioned above footer */}
                {canScrollDown && step > 1 && step < 5 && (
                    <div className="relative pointer-events-none z-10" style={{ marginTop: '-3.5rem', marginBottom: '-1px' }}>
                        <div className="h-14 bg-gradient-to-t from-slate-900 via-slate-900/80 to-transparent" />
                        <div className="absolute bottom-1 left-1/2 -translate-x-1/2 pointer-events-auto">
                            <button
                                onClick={() => {
                                    const el = scrollContainerRef.current;
                                    if (el) el.scrollBy({ top: 150, behavior: 'smooth' });
                                }}
                                className="flex flex-col items-center gap-0.5 text-cyan-300/60 hover:text-cyan-300 transition-colors"
                                aria-label="Scroll ned"
                            >
                                <span className="text-[10px] font-semibold uppercase tracking-widest">Mer under</span>
                                <ChevronDown size={18} className="animate-scroll-bounce" />
                            </button>
                        </div>
                    </div>
                )}

                {/* Footer Buttons */}
                <div className="p-6 border-t border-white/10 bg-slate-900/50 flex justify-between items-center">
                    {step > 1 ? (
                        <button
                            onClick={handleBack}
                            className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors px-4 py-2 rounded-lg hover:bg-white/5"
                        >
                            <ChevronLeft size={20} /> Tilbake
                        </button>
                    ) : (
                        <div></div> // Spacer
                    )}

                    {step < 5 ? (
                        <button
                            onClick={handleNext}
                            className={`group relative p-[1px] rounded-full overflow-hidden shadow-[0_0_20px_rgba(6,182,212,0.1)] hover:shadow-[0_0_30px_rgba(6,182,212,0.4)] transition-all outline-none focus:outline-none ${step === 1 ? 'w-full' : ''}`}
                            style={{ WebkitTapHighlightColor: 'transparent' }}
                        >
                            <div className="absolute inset-[-100%] bg-[conic-gradient(from_90deg_at_50%_50%,transparent_0%,#22d3ee_50%,transparent_100%)] animate-spin-slow opacity-40 group-hover:opacity-80 transition-opacity" />
                            <div className="relative h-full w-full bg-cyan-950/80 hover:bg-cyan-950/60 rounded-full px-6 py-3 flex items-center justify-center gap-2 backdrop-blur-sm transition-colors">
                                {step === 1 ? (
                                    <div className="flex flex-col items-center leading-none">
                                        <div className="flex items-center gap-2 text-cyan-200 text-lg font-bold uppercase tracking-wider">
                                            {isWaitlist ? 'Sett på venteliste' : erUtendors ? 'Vis din interesse' : 'Meld på'} <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                                        </div>
                                        <span className="text-cyan-100 text-xs font-bold uppercase tracking-wide mt-0.5">{isWaitlist ? 'Du får beskjed hvis det blir ledig plass' : erUtendors ? 'Du får beskjed om tid og sted før hver økt' : 'Start påmeldingen nå'}</span>
                                    </div>
                                ) : (
                                    <span className="text-cyan-200 text-lg font-bold uppercase tracking-wider flex items-center gap-2">
                                        Neste <ChevronRight size={20} className="group-hover:translate-x-1 transition-transform" />
                                    </span>
                                )}
                            </div>
                        </button>
                    ) : (
                        <div className="flex flex-col items-end gap-2">
                            {status === 'error' && (
                                <div className="flex items-start gap-2 bg-amber-950/60 border border-amber-500/30 rounded-xl px-4 py-3 text-sm text-amber-200 max-w-xs text-right">
                                    <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-400" />
                                    <span>{avvistTekst || <>Noe gikk galt. Din påmelding er sannsynligvis mottatt – sjekk e-posten din, eller ring <strong>419 06 445</strong>. Du kan også prøve igjen.</>}</span>
                                </div>
                            )}
                            <div ref={robotsjekk.holder} />
                            <button
                                onClick={handleSubmit}
                                disabled={status === 'submitting' || status === 'success'}
                                className={`group relative p-[1px] rounded-full overflow-hidden shadow-[0_0_20px_rgba(6,182,212,0.1)] hover:shadow-[0_0_30px_rgba(6,182,212,0.4)] transition-all outline-none focus:outline-none ${status === 'submitting' || status === 'success' ? 'opacity-70 cursor-not-allowed pointer-events-none' : ''}`}
                                style={{ WebkitTapHighlightColor: 'transparent' }}
                            >
                                <div className="absolute inset-[-100%] bg-[conic-gradient(from_90deg_at_50%_50%,transparent_0%,#22d3ee_50%,transparent_100%)] animate-spin-slow opacity-40 group-hover:opacity-80 transition-opacity" />
                                <div className="relative h-full w-full bg-cyan-950/80 hover:bg-cyan-950/60 rounded-full px-8 py-3 flex items-center justify-center gap-2 backdrop-blur-sm transition-colors">
                                    <span className="text-cyan-200 text-lg font-bold uppercase tracking-wider flex items-center gap-2">
                                        {status === 'submitting' ? (
                                            <>
                                                <svg className="animate-spin h-5 w-5 text-cyan-200" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                                Sender...
                                            </>
                                        ) : status === 'success' ? (
                                            <>Sendt! <CheckCircle size={20} className="animate-bounce" /></>
                                        ) : status === 'error' ? (
                                            <>Prøv igjen <Send size={20} className="group-hover:translate-x-1 transition-transform" /></>
                                        ) : (
                                            <>{isWaitlist ? 'Sett på venteliste' : 'Fullfør påmelding'} <Send size={20} className="group-hover:translate-x-1 transition-transform" /></>
                                        )}
                                    </span>
                                </div>
                            </button>
                        </div>
                    )}
                </div>
            </div>
            <TermsModal isOpen={showTerms} onClose={() => setShowTerms(false)} theme={theme} serviceId={service?.id} />
        </div>,
        document.body
    );
};

export default EnrollmentWizardModal;
