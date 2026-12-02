import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { lastSporereHvisSamtykket, sendSidevisning } from '../utils/samtykke';

/**
 * Sender en sidevisning til Google Analytics og Meta hver gang adressen
 * endres — men bare for dem som har sagt ja, aldri på velkomstsidene, og
 * uten annet fra adressen enn kampanjemerkingen. Se utils/samtykke.ts.
 *
 * Tellingen av alle besøk (uten informasjonskapsler) går et annet sted:
 * utils/besokstelling.ts.
 */
const AnalyticsTracker = () => {
  const location = useLocation();

  useEffect(() => {
    // Kom noen inn på en velkomstside, ble ikke sporerne lastet der. Går de
    // videre til resten av nettstedet, lastes de her.
    lastSporereHvisSamtykket();
    sendSidevisning();
  }, [location]);

  return null;
};

export default AnalyticsTracker;
