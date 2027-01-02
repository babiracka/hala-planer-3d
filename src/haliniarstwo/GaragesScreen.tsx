import React, { useMemo, useState } from 'react';
import { Eye, Flag, Navigation, Plus, Trash2, Users, Warehouse } from 'lucide-react';
import { zl } from '../economy/wallet';
import { setGpsGoal } from '../gps/navigation';
import {
  ALL_PROPERTIES,
  isHallKind,
  PROPERTY_KIND_LABEL,
  propertyById,
  type GarageProperty,
} from './properties';
import {
  getGarageDisplayName,
  getHomeProperty,
  myWeeklyShare,
  nextRentDueLabel,
  postCrewAd,
  removeCrewAd,
  useHaliniarstwo,
} from './store';
import './haliniarstwo.css';

interface Props {
  inRoom: boolean;
  localNick: string;
  onPreviewProperty: (propertyId: string) => void;
  onOpenFlagCreator: () => void;
  onRentProperty: (propertyId: string, crew?: string[]) => { ok: boolean; message: string };
  onJoinCrewAd: (adId: string) => { ok: boolean; message: string };
  onLeaveProperty: () => void;
  onPostCrewAdChat?: (text: string) => void;
  onClosePhone: () => void;
  onToast: (msg: string) => void;
}

type SubTab = 'listings' | 'crew';
type Filter = 'all' | 'blaszak' | 'hala_mala' | 'hala_duza' | 'smardzow';

export const GaragesScreen: React.FC<Props> = ({
  inRoom,
  localNick,
  onPreviewProperty,
  onOpenFlagCreator,
  onRentProperty,
  onJoinCrewAd,
  onLeaveProperty,
  onPostCrewAdChat,
  onClosePhone,
  onToast,
}) => {
  const state = useHaliniarstwo();
  const home = getHomeProperty();
  const homeDisplayName = getGarageDisplayName(home);
  const share = myWeeklyShare(home, state.crewMembers.length);
  const isRented = home.kind !== 'parking';

  const [tab, setTab] = useState<SubTab>('listings');
  const [filter, setFilter] = useState<Filter>('all');
  const [showAdForm, setShowAdForm] = useState(false);
  const [adSlots, setAdSlots] = useState<number>(() => Math.max(2, Math.min(home.maxCrew, 4)));
  const [adNote, setAdNote] = useState<string>('');

  const listings = useMemo(() => {
    return ALL_PROPERTIES.filter((p) => {
      if (p.kind === 'parking') return false;
      if (filter === 'all') return true;
      if (filter === 'smardzow') return p.district === 'Smardzów';
      return p.kind === filter;
    });
  }, [filter]);

  const navigateTo = (p: GarageProperty) => {
    const label = getGarageDisplayName(p);
    setGpsGoal({ x: p.x, z: p.z, name: label });
    onClosePhone();
    onToast(`GPS: ${label}`);
  };

  const canPostCrewAd = isRented && home.maxCrew >= 2;

  const handleSubmitAd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPostCrewAd) return;
    const clampedSlots = Math.max(2, Math.min(home.maxCrew, adSlots));
    const ad = postCrewAd(home.id, clampedSlots, adNote, localNick || 'Ty');
    if (inRoom && onPostCrewAdChat) {
      const perPerson = Math.ceil(home.weeklyRent / clampedSlots);
      onPostCrewAdChat(`[EKIPA] Szukam ekipy do: ${homeDisplayName} (${ad.slotsTaken}/${ad.slotsTotal} os., ~${zl(perPerson)}/tydz.) — ${ad.note}`);
    }
    setAdNote('');
    setShowAdForm(false);
    onToast(`Dodano ogłoszenie ekipy dla: ${homeDisplayName}`);
  };

  const handleJoinAd = (adId: string) => {
    const res = onJoinCrewAd(adId);
    onToast(res.message);
  };

  return (
    <div className="garages-screen">
      {/* Current home summary */}
      <div className="garage-home-card">
        <div className="garage-home-top">
          <Warehouse size={16} />
          <div>
            <strong>{homeDisplayName}</strong>
            <span>{PROPERTY_KIND_LABEL[home.kind]} · {home.district}</span>
          </div>
        </div>
        <div className="garage-home-meta">
          {home.weeklyRent > 0 ? (
            <>
              <span>Czynsz: <b>{zl(share)}/tydz.</b> (kolejna opłata: <b>{nextRentDueLabel()}</b>)</span>
              <span>
                Wynajmują ({state.crewMembers.length}/{home.maxCrew}):{' '}
                <b>{state.crewMembers.join(', ')}</b>
              </span>
              {state.missedRents > 0 && (
                <span className="garage-warn">
                  Zaległe czynsze: {state.missedRents}/{isHallKind(home.kind) && state.crewMembers.length > 1 ? 3 : 2}
                </span>
              )}
            </>
          ) : (
            <span>Darmowe miejsce postojowe · brak podnośnika i lakierni</span>
          )}
        </div>
        <div className="garage-home-actions">
          <button type="button" onClick={() => navigateTo(home)}>
            <Navigation size={13} /> GPS
          </button>
          <button type="button" onClick={() => onPreviewProperty(home.id)}>
            <Eye size={13} /> Podgląd 3D
          </button>
          {isRented && (
            <button type="button" onClick={onOpenFlagCreator}>
              <Flag size={13} /> Kreator flagi
            </button>
          )}
          {home.weeklyRent > 0 && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                onLeaveProperty();
                onToast('Zrezygnowano z najmu — wracasz na parking.');
              }}
            >
              Zrezygnuj
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="garage-subtabs">
        <button type="button" className={tab === 'listings' ? 'active' : ''} onClick={() => setTab('listings')}>
          Wolne hale ({listings.length})
        </button>
        <button type="button" className={tab === 'crew' ? 'active' : ''} onClick={() => setTab('crew')}>
          <Users size={13} /> Szukam ekipy ({state.crewAds.length})
        </button>
      </div>

      {tab === 'listings' ? (
        <>
          <div className="garage-filters">
            {([
              ['all', 'Wszystkie'],
              ['blaszak', 'Blaszaki'],
              ['hala_mala', 'Małe hale'],
              ['hala_duza', 'Duże hale'],
              ['smardzow', 'Smardzów'],
            ] as Array<[Filter, string]>).map(([id, label]) => (
              <button key={id} type="button" className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>

          <div className="garage-list">
            {listings.map((p) => {
              const isMine = state.homePropertyId === p.id;
              return (
                <div key={p.id} className={`garage-item ${isMine ? 'mine' : ''}`}>
                  <button
                    type="button"
                    className="garage-item-head"
                    onClick={() => onPreviewProperty(p.id)}
                    title="Kliknij, aby zobaczyć w podglądzie 3D"
                  >
                    <div>
                      <strong>{p.name}</strong>
                      <small>{p.district} · {p.address}</small>
                    </div>
                    <span className="garage-price">{zl(p.weeklyRent)}/tydz.</span>
                  </button>
                  <div className="garage-badges">
                    <span>{p.areaM2} m²</span>
                    <span>max {p.maxCrew} os.</span>
                    {p.hasLiftSupport && <span className="ok">Podnośnik</span>}
                    {p.hasPaintShop && <span className="ok">Lakiernia</span>}
                    {p.hasChillAndBogdan && <span className="ok">Chill + Bogdan</span>}
                  </div>
                  <div className="garage-item-actions">
                    <button type="button" onClick={() => onPreviewProperty(p.id)}>
                      <Eye size={13} /> Podgląd 3D
                    </button>
                    <button type="button" onClick={() => navigateTo(p)}>
                      <Navigation size={13} /> Jedź
                    </button>
                    <button
                      type="button"
                      className="primary"
                      disabled={isMine}
                      onClick={() => {
                        const res = onRentProperty(p.id, [localNick || 'Ty']);
                        onToast(res.message);
                      }}
                    >
                      {isMine ? 'Twoja' : 'Wynajmij'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="garage-crew-tab">
          {canPostCrewAd ? (
            <button
              type="button"
              className="garage-add-ad-btn"
              onClick={() => {
                setAdSlots(Math.max(2, Math.min(home.maxCrew, adSlots)));
                setShowAdForm((v) => !v);
              }}
            >
              <Plus size={14} /> {showAdForm ? 'Zamknij formularz' : `Dodaj ogłoszenie dla: ${homeDisplayName}`}
            </button>
          ) : (
            <div className="garage-home-card" style={{ color: '#94a3b8' }}>
              {isRented
                ? `Twój obecny ${PROPERTY_KIND_LABEL[home.kind]} (${homeDisplayName}) jest jednoosobowy — wynajmij większy garaż lub halę, żeby szukać ekipy.`
                : 'Najpierw wynajmij garaż lub halę z zakładki „Wolne hale”, żeby dodać ogłoszenie o szukaniu ekipy.'}
            </div>
          )}

          {showAdForm && canPostCrewAd && (
            <form className="garage-ad-form" onSubmit={handleSubmitAd}>
              <label>
                Twoja wynajmowana hala / garaż:
                <input type="text" value={`${homeDisplayName} (${zl(home.weeklyRent)}/tydz.)`} readOnly />
              </label>
              <label>
                Docelowa liczba osób (max {home.maxCrew}):
                <input
                  type="number"
                  min={2}
                  max={home.maxCrew}
                  value={adSlots}
                  onChange={(e) => setAdSlots(Math.max(2, Math.min(home.maxCrew, Number(e.target.value) || 2)))}
                />
              </label>
              <label>
                Opis:
                <input
                  type="text"
                  maxLength={140}
                  placeholder="Np. Szukam 2 osób do składki, mamy już podnośnik..."
                  value={adNote}
                  onChange={(e) => setAdNote(e.target.value)}
                />
              </label>
              <button type="submit" className="primary">Opublikuj ogłoszenie</button>
            </form>
          )}

          <div className="garage-list">
            {state.crewAds.length === 0 ? (
              <div className="garage-home-card" style={{ color: '#94a3b8' }}>
                Brak ogłoszeń od graczy. Tutaj pojawiają się wyłącznie prawdziwe ogłoszenia graczy z multiplayera.
              </div>
            ) : (
              state.crewAds.map((ad) => {
                const prop = propertyById(ad.propertyId);
                if (!prop) return null;
                const perPerson = Math.ceil(prop.weeklyRent / Math.max(1, ad.slotsTotal));
                const full = ad.slotsTaken >= ad.slotsTotal;
                return (
                  <div key={ad.id} className="garage-item">
                    <button
                      type="button"
                      className="garage-item-head"
                      onClick={() => onPreviewProperty(prop.id)}
                    >
                      <div>
                        <strong>{prop.name}</strong>
                        <small>{ad.author} · {ad.slotsTaken}/{ad.slotsTotal} os.</small>
                      </div>
                      <span className="garage-price">~{zl(perPerson)}/os.</span>
                    </button>
                    <p className="garage-ad-note">{ad.note}</p>
                    <div className="garage-item-actions">
                      <button type="button" onClick={() => onPreviewProperty(prop.id)}>
                        <Eye size={13} /> Podgląd 3D
                      </button>
                      {ad.mine ? (
                        <button
                          type="button"
                          onClick={() => {
                            removeCrewAd(ad.id);
                            onToast('Usunięto ogłoszenie');
                          }}
                        >
                          <Trash2 size={13} /> Usuń
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary"
                          disabled={full}
                          onClick={() => handleJoinAd(ad.id)}
                        >
                          {full ? 'Pełna ekipa' : 'Dołącz do ekipy'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
