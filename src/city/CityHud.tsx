import React, { useSyncExternalStore } from 'react';
import { getCityNotice, subscribeCityNotice } from './cityNotice';
import './CityHud.css';

/** Credits required by the OpenStreetMap licence and, for the aerial photo behind the colours, by geoportal.gov.pl, and short messages of the city (car pulled out of the river) */
export const CityHud: React.FC = React.memo(() => {
  const notice = useSyncExternalStore(subscribeCityNotice, getCityNotice);
  return (
    <>
      <a className="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors · GUGiK (geoportal.gov.pl)
      </a>
      {notice && <div className="city-notice" role="status">{notice}</div>}
    </>
  );
});
