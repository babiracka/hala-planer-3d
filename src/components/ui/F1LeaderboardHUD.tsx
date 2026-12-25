import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Flag } from 'lucide-react';
import { SceneObject } from '../../types';
import { LapStats, MultiplayerPlayer } from '../../utils/multiplayer';
import { formatLapTime } from '../../utils/trackTimer';
import { formatSector, setRoomSectors } from '../../utils/lapSplits';

interface F1LeaderboardHUDProps {
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  objects: SceneObject[];
  isMobile?: boolean;
}

type Track = 'krzywa' | 'poznan';

const TRACKS: ReadonlyArray<{ id: Track; label: string }> = [
  { id: 'krzywa', label: 'Krzywa' },
  { id: 'poznan', label: 'Poznań' },
];
const TRACK_KEY = 'planer_hali_leaderboard_track_v1';

function loadTrack(): Track {
  try {
    return localStorage.getItem(TRACK_KEY) === 'poznan' ? 'poznan' : 'krzywa';
  } catch {
    return 'krzywa';
  }
}

/** A mouse or finger click must not leave focus behind: Space (handbrake) would press the button again */
function blurAfterPointer(e: React.MouseEvent<HTMLButtonElement>): void {
  if (e.detail > 0) e.currentTarget.blur();
}

const TEAM_PALETTE = [
  '#e10600',
  '#3671c6',
  '#ff8000',
  '#27f4d2',
  '#229971',
  '#ff87bc',
  '#64c4ff',
  '#b6babd',
];

/** Lists the sectors too, or Tor Krzywa's would show through under Poznań */
const NO_LAPS: LapStats = {
  bestLapMs: null,
  lastLapMs: null,
  lapsCompleted: 0,
  timingActive: false,
  lapSectors: undefined,
  sectorBests: undefined,
};

function fallbackColorForPeer(peerId: string): string {
  let h = 0;
  for (let i = 0; i < peerId.length; i++) {
    h = (h * 31 + peerId.charCodeAt(i)) >>> 0;
  }
  return TEAM_PALETTE[h % TEAM_PALETTE.length];
}

function formatDelta(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return `+${sec.toFixed(2)}s`;
}

/**
 * Formula 1 broadcast-style live timing tower for multiplayer sessions, one circuit at a time.
 * Ranks all connected drivers by their fastest full lap time (since players start individually,
 * full lap time is the primary metric), with F1 purple fastest-lap highlight & delta to P1.
 */
export const F1LeaderboardHUD: React.FC<F1LeaderboardHUDProps> = React.memo(({
  players: allPlayers,
  localPeerId,
  objects,
  isMobile = false,
}) => {
  const [track, setTrack] = useState<Track>(loadTrack);
  const selectTrack = (next: Track) => {
    setTrack(next);
    try {
      localStorage.setItem(TRACK_KEY, next);
    } catch {
      // Private mode: the choice lives until the page is closed
    }
  };
  const trackName = track === 'poznan' ? 'Tor Poznań' : 'Tor Krzywa';
  const players = useMemo(
    () => (track === 'poznan' ? allPlayers.map((p) => ({ ...p, ...NO_LAPS, ...p.poznan })) : allPlayers),
    [allPlayers, track]
  );
  // The lap clocks colour the sectors against everybody else in the room; this tower exists only in one
  useEffect(() => setRoomSectors(allPlayers.filter((p) => p.peerId !== localPeerId)), [allPlayers, localPeerId]);
  useEffect(() => () => setRoomSectors(null), []);
  // On a phone only the header, till somebody wants the times
  const [collapsed, setCollapsed] = useState(isMobile);

  const carColorById = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of objects) {
      if (o.color) map.set(o.id, o.color);
    }
    return map;
  }, [objects]);

  const sorted = useMemo(() => {
    return [...players].sort((a, b) => {
      const aTime = typeof a.bestLapMs === 'number' && a.bestLapMs > 0 ? a.bestLapMs : Infinity;
      const bTime = typeof b.bestLapMs === 'number' && b.bestLapMs > 0 ? b.bestLapMs : Infinity;
      if (aTime !== bTime) return aTime - bTime;
      // Tie-break: active on track first, then alphabetical
      if (Boolean(a.timingActive) !== Boolean(b.timingActive)) {
        return a.timingActive ? -1 : 1;
      }
      return a.nickname.localeCompare(b.nickname, 'pl');
    });
  }, [players]);

  const leaderBestMs =
    sorted.length > 0 && typeof sorted[0].bestLapMs === 'number' && sorted[0].bestLapMs > 0
      ? sorted[0].bestLapMs
      : null;

  const fastestSectors = [0, 1, 2].map((i) => Math.min(...players.map((p) => p.lapSectors?.[i] ?? Infinity)));

  if (players.length === 0) return null;
  // No room on a phone for a table of dashes
  if (isMobile && !allPlayers.some((p) => p.timingActive || p.bestLapMs || p.poznan?.timingActive || p.poznan?.bestLapMs)) return null;

  return (
    <aside
      className={`f1-tower ${collapsed ? 'collapsed' : ''} ${isMobile ? 'mobile' : ''} ${players.length > 8 ? 'crowded' : ''}`}
      aria-label={`Tabela czasów ${trackName}`}
    >
      <div className="f1-tower-header">
        <span className="f1-tower-accent" />
        <Flag size={13} className="f1-tower-flag" />
        <div className="f1-tower-switch" role="group" aria-label="Tor, którego czasy pokazuje tabela">
          {TRACKS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`f1-tower-track ${track === t.id ? 'active' : ''}`}
              aria-pressed={track === t.id}
              onClick={(e) => {
                selectTrack(t.id);
                blurAfterPointer(e);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="f1-tower-collapse"
          onClick={(e) => {
            setCollapsed((c) => !c);
            blurAfterPointer(e);
          }}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Rozwiń tabelę czasów' : 'Zwiń tabelę czasów'}
          title={collapsed ? 'Rozwiń tabelę czasów' : 'Zwiń tabelę czasów'}
        >
          <span className="f1-tower-live">LIVE</span>
          <span className="f1-tower-chevron">
            {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </span>
        </button>
      </div>

      {!collapsed && (
        <div className="f1-tower-rows">
          {sorted.map((p, idx) => {
            const hasBest = typeof p.bestLapMs === 'number' && p.bestLapMs > 0;
            const isLeader = hasBest && idx === 0;
            const isMe = p.peerId === localPeerId;
            const stripeColor =
              (p.carId && carColorById.get(p.carId)) || fallbackColorForPeer(p.peerId);
            const deltaMs =
              hasBest && leaderBestMs !== null && !isLeader ? p.bestLapMs! - leaderBestMs : null;

            return (
              <div
                key={p.peerId}
                className={`f1-tower-row ${isMe ? 'is-me' : ''} ${isLeader ? 'is-leader' : ''}`}
              >
                <span className={`f1-pos ${isLeader ? 'p1' : ''}`}>{idx + 1}</span>
                <span className="f1-stripe" style={{ backgroundColor: stripeColor }} />
                <span className="f1-driver" title={p.nickname}>
                  <span className="f1-driver-name">{p.nickname}</span>
                  {p.timingActive && <span className="f1-on-track-dot" title="Jedzie pomiarowe okrążenie" />}
                </span>
                <span className="f1-time-col">
                  {hasBest ? (
                    <>
                      <span className={`f1-lap-time ${isLeader ? 'fastest' : ''}`}>
                        {formatLapTime(p.bestLapMs!)}
                      </span>
                      {deltaMs !== null ? (
                        <span className="f1-delta">{formatDelta(deltaMs)}</span>
                      ) : (
                        <span className="f1-delta leader-tag">
                          {p.lapsCompleted ? `${p.lapsCompleted} okr.` : 'BEST'}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className={`f1-no-time ${p.timingActive ? 'running' : ''}`}>
                      {p.timingActive ? 'POMIAR…' : '--:--.--'}
                    </span>
                  )}
                </span>
                {/* On a phone only the leader and the player, to keep the tower low */}
                {hasBest && p.lapSectors && (!isMobile || isLeader || isMe) && (
                  <span className="f1-sectors" title="Sektory najlepszego okrążenia">
                    {p.lapSectors.map((ms, i) => (
                      <span key={i} className={ms <= fastestSectors[i] ? 'fastest' : ''}>
                        {formatSector(ms)}
                      </span>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
});
