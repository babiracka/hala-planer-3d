import React, { useSyncExternalStore } from 'react';
import { getCityNotice, subscribeCityNotice } from './cityNotice';
import './CityHud.css';

/** Map credit required by the OpenStreetMap licence, and short messages of the city (car pulled out of the river) */
export const CityHud: React.FC = React.memo(() => {
  const notice = useSyncExternalStore(subscribeCityNotice, getCityNotice);
  return (
    <>
      <a className="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
      {notice && <div className="city-notice" role="status">{notice}</div>}
    </>
  );
});
