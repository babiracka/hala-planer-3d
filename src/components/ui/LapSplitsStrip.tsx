import React from 'react';
import { formatSector, formatSignedDelta, type SplitsView } from '../../utils/lapSplits';

/** Under the lap clock of either track: S1 S2 S3 in F1 colours and the live delta to the own best lap */
export const LapSplitsStrip: React.FC<{ splits: SplitsView; deltaMs: number | null }> = ({ splits, deltaMs }) => (
  <div className="lap-splits">
    {splits.sectors.map((s, i) => (
      <span key={i} className={`lap-sector ${s?.tone ?? ''}`}>
        <span>S{i + 1}</span>
        <strong>{s ? formatSector(s.ms) : '--.--'}</strong>
      </span>
    ))}
    {deltaMs !== null && (
      <strong className={`lap-delta ${deltaMs <= 0 ? 'faster' : 'slower'}`} title="Różnica do Twojego najlepszego okrążenia">
        {formatSignedDelta(deltaMs)}
      </strong>
    )}
  </div>
);
