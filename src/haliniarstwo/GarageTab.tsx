import React, { useEffect, useRef, useState } from 'react';
import { Flag, Users, Warehouse } from 'lucide-react';
import { zl } from '../economy/wallet';
import { shopPrice } from '../mode/shop';
import {
  DEFAULT_FLAG_DESIGN,
  drawGarageFlagToCanvas,
  FLAG_FONTS,
  FLAG_PATTERNS,
  FLAG_SWATCH_COLORS,
  type CustomFlagDesign,
  type FlagPatternId,
} from './flagCreator';
import { isHallKind, PROPERTY_KIND_LABEL } from './properties';
import {
  getGarageDisplayName,
  getGarageFlag,
  getHomeProperty,
  myWeeklyShare,
  nextRentDueLabel,
  setGarageName,
  useHaliniarstwo,
} from './store';

interface Props {
  onSaveGarageFlag: (propertyId: string, design: CustomFlagDesign) => void;
  onToast: (msg: string) => void;
}

const ColorRow: React.FC<{
  label: string;
  value: string;
  onChange: (hex: string) => void;
}> = ({ label, value, onChange }) => (
  <div className="flag-color-block">
    <small>{label}</small>
    <div className="flag-swatches">
      {FLAG_SWATCH_COLORS.map((c) => (
        <button
          key={c.hex}
          type="button"
          className={`flag-swatch ${c.hex.toLowerCase() === value.toLowerCase() ? 'active' : ''}`}
          style={{ backgroundColor: c.hex }}
          title={c.name}
          aria-label={`${label}: ${c.name}`}
          onClick={() => onChange(c.hex)}
        />
      ))}
      <label className="flag-custom-color" title="Własny kolor">
        <span>Własny</span>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  </div>
);

export const GarageTab: React.FC<Props> = ({ onSaveGarageFlag, onToast }) => {
  const hali = useHaliniarstwo();
  const home = getHomeProperty();
  const displayName = getGarageDisplayName(home);
  const share = myWeeklyShare(home, hali.crewMembers.length);
  const existingFlag = getGarageFlag(home.id);

  const [nameDraft, setNameDraft] = useState(displayName);
  const [design, setDesign] = useState<CustomFlagDesign>(
    () =>
      existingFlag ?? {
        ...DEFAULT_FLAG_DESIGN,
        text: displayName.slice(0, 24).toUpperCase(),
      },
  );

  // Sync drafts when switching rented properties
  useEffect(() => {
    const nextName = getGarageDisplayName(home);
    setNameDraft(nextName);
    const saved = getGarageFlag(home.id);
    setDesign(
      saved ?? {
        ...DEFAULT_FLAG_DESIGN,
        text: nextName.slice(0, 24).toUpperCase(),
      },
    );
  }, [home.id]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawGarageFlagToCanvas(ctx, canvas.width, canvas.height, design);
  }, [design]);

  const isRented = home.kind !== 'parking';

  return (
    <div className="garage-tab">
      <section className="panel-card">
        <h3 className="card-title mb-2" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Warehouse size={15} /> {displayName}
        </h3>
        <div className="garage-tab-meta">
          <span>Typ: <b>{PROPERTY_KIND_LABEL[home.kind]}</b> ({home.areaM2} m²)</span>
          <span>Lokalizacja: <b>{home.district}</b> · {home.address}</span>
          {isRented ? (
            <>
              <span>Twój czynsz: <b>{zl(share)}/tydz.</b> (kolejna opłata: {nextRentDueLabel()})</span>
              <span>Prywatny przystanek (teleport): <b>Aktywny ★</b></span>
              {home.kind === 'hala_duza' && (
                <span style={{ color: '#6ee7b7' }}>Na terenie: Bogdan z lawetą · Lakiernia · Stacja paliw</span>
              )}
            </>
          ) : (
            <span style={{ color: '#94a3b8' }}>
              To Twoje darmowe miejsce postojowe. Wynajmij blaszak lub halę w telefonie (zakładka Garaże), żeby odblokować nazwę, ekipę i własną flagę garażową!
            </span>
          )}
        </div>
      </section>

      {isRented && (
        <>
          {/* Garage naming */}
          <section className="panel-card">
            <h3 className="card-title mb-2">Nazwa garażu / hali</h3>
            <form
              className="garage-rename-row"
              onSubmit={(e) => {
                e.preventDefault();
                setGarageName(home.id, nameDraft);
                onToast(`Zapisano nazwę: ${nameDraft.trim() || home.name}`);
              }}
            >
              <input
                type="text"
                maxLength={40}
                value={nameDraft}
                placeholder={home.name}
                onChange={(e) => setNameDraft(e.target.value)}
              />
              <button type="submit" className="btn-secondary">Zapisz</button>
            </form>
          </section>

          {/* Crew list */}
          <section className="panel-card">
            <h3 className="card-title mb-2" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={15} /> Ekipa ({hali.crewMembers.length}/{home.maxCrew})
            </h3>
            <div className="garage-crew-list">
              {hali.crewMembers.map((member, idx) => (
                <div key={`${member}-${idx}`} className="garage-crew-row">
                  <span>{member}</span>
                  <small>{zl(share)}/tydz.</small>
                </div>
              ))}
            </div>
            {hali.missedRents > 0 && (
              <small style={{ color: '#fca5a5', display: 'block', marginTop: 6 }}>
                Zaległe czynsze: {hali.missedRents}/{isHallKind(home.kind) && hali.crewMembers.length > 1 ? 3 : 2}
              </small>
            )}
          </section>

          {/* Garage Flag Creator */}
          <section className="panel-card">
            <h3 className="card-title mb-2" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flag size={15} /> Kreator flagi garażowej
            </h3>
            <div className="flag-preview-wrap">
              <canvas ref={canvasRef} width={220} height={386} className="flag-preview-canvas" />
            </div>

            <div className="flag-creator-form">
              <label>
                <small>Napis na fladze:</small>
                <input
                  type="text"
                  maxLength={32}
                  value={design.text}
                  placeholder="Np. NOCNA EKIPA"
                  onChange={(e) => setDesign((d) => ({ ...d, text: e.target.value }))}
                />
              </label>

              <label>
                <small>Czcionka (15 stylów):</small>
                <select
                  value={design.fontId}
                  onChange={(e) => setDesign((d) => ({ ...d, fontId: e.target.value }))}
                >
                  {FLAG_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </label>

              <label>
                <small>Wzór tła (10 motywów):</small>
                <select
                  value={design.patternId}
                  onChange={(e) => setDesign((d) => ({ ...d, patternId: e.target.value as FlagPatternId }))}
                >
                  {FLAG_PATTERNS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>

              <ColorRow
                label="Kolor tekstu"
                value={design.textColor}
                onChange={(hex) => setDesign((d) => ({ ...d, textColor: hex }))}
              />

              <ColorRow
                label="Kolor tła"
                value={design.bgColor}
                onChange={(hex) => setDesign((d) => ({ ...d, bgColor: hex }))}
              />

              <button
                type="button"
                className="btn-primary"
                style={{ width: '100%', justifyContent: 'center', marginTop: 4 }}
                onClick={() => onSaveGarageFlag(home.id, design)}
              >
                {existingFlag ? 'Zaktualizuj flagę garażu' : 'Stwórz flagę garażu (1 szt. do Plecaka + na ścianę)'}
              </button>
              <small style={{ color: '#94a3b8', lineHeight: 1.35 }}>
                Po zapisaniu: 1 flaga trafia do Plecaka każdej osoby z ekipy, 1 wisi automatycznie na ścianie hali, a dodatkowe sztuki pojawią się w zakładce „Kup” ({zl(shopPrice('halina_banner'))}).
              </small>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
