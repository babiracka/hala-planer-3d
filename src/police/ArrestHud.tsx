import React, { useEffect } from 'react';
import { zl } from '../economy/wallet';
import { skipArrest, useArrestPhase } from './arrest';
import { usePoliceView } from './policeStore';

/** Over the arrest scene: black bars first, then the BUSTED screen with the ticket */
export const ArrestHud: React.FC = () => {
  const phase = useArrestPhase();
  const { ticket, papers, licence, seized } = usePoliceView();
  const on = phase !== 'off';
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || !['Space', 'Enter', 'Escape'].includes(e.code)) return;
      e.preventDefault();
      skipArrest();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on]);
  if (!on) return null;

  return (
    <div className={`arrest-ui ${phase}`}>
      {phase === 'busted' && (
        <section className="arrest-busted" role="status">
          <h2>BUSTED</h2>
          <div className="arrest-bill">
            <ul>{ticket?.map((f) => <li key={f.text}><span>{f.text}</span><strong>{zl(f.amount)}</strong></li>)}</ul>
            {seized > 0 && <p>Zabrana gotówka <strong>{zl(seized)}</strong></p>}
            <p className="arrest-sum">Mandat <strong>{zl((ticket ?? []).reduce((s, f) => s + f.amount, 0))}</strong></p>
            {licence && <p className="arrest-papers">{licence}</p>}
            {papers && <p className="arrest-papers">{papers}</p>}
          </div>
        </section>
      )}
      <button type="button" className="arrest-skip" onClick={skipArrest}>
        {phase === 'busted' ? 'Dalej' : 'Pomiń'} <kbd>Spacja</kbd>
      </button>
    </div>
  );
};
