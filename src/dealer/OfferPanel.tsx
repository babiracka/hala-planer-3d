import React from 'react';
import { createPortal } from 'react-dom';
import { Car, Gauge, Search, X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { funds, useWallet, zl } from '../economy/wallet';
import { COLORS } from '../traffic/trafficModels';
import { argue, canDrive, COST, FACTORY, lookUnder, measure, PANELS, useLook } from './inspection';
import { bitsOf, offerName, priceWith, type Offer } from './offers';
import { FAULT } from './past';
import { cityHome } from '../haliniarstwo/parkCars';
import { carBlock, deliveryFee } from '../mode/shop';

const SEEN: Readonly<Record<number, string>> = {
  [FAULT.front]: 'Szpachla z przodu, był dzwon', [FAULT.rear]: 'Szpachla z tyłu, był dzwon', [FAULT.noCat]: 'Wycięty katalizator',
  [FAULT.oil]: 'Mokra miska, cieknie olej', [FAULT.papers]: 'Przegląd nieważny', [FAULT.stolen]: 'Papiery na inne auto, kradzione',
};
const ANSWERS: Readonly<Record<number, string>> = {
  [FAULT.front]: '„Ten miernik to chyba z bazaru. Dobra, niech stracę.”', [FAULT.rear]: '„Szpachla? To grubszy lakier, premium. No dobrze, opuszczam.”',
  [FAULT.noCat]: '„Katalizator? A komu to potrzebne. Masz pan rabat.”', [FAULT.oil]: '„Znaczy, że olej jest. Ale spuszczę z ceny.”',
  [FAULT.papers]: '„Przegląd to formalność. Mój szwagier... dobra, taniej.”', [FAULT.stolen]: '„Ciszej pan. Bierz pan za tyle i się nie znamy.”',
};

interface Props { offer: Offer; onClose: () => void; onTest: () => void; onBuy: (price: number, home: boolean) => void }

/** The ad, the inspection and the price of one car on the lot */
export const OfferPanel: React.FC<Props> = ({ offer, onClose, onTest, onBuy }) => {
  const panel = useModalPanel(onClose);
  const { on } = useWallet();
  const look = useLook(offer);
  const price = priceWith(offer.ask, look.argued);
  const short = on ? Math.max(0, price - funds()) : 0;
  const block = carBlock(offer.kind);
  const fee = deliveryFee();
  const seen = bitsOf(look.found);
  const fresh = bitsOf(look.found & ~look.argued);
  const last = bitsOf(look.argued).pop();
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel dealer-panel" role="dialog" aria-modal="true" aria-label={`Ogłoszenie: ${offerName(offer)}`} tabIndex={-1} ref={panel}>
        <header>
          <i className="dealer-paint" style={{ background: COLORS[offer.color] }} aria-hidden />
          <h2>{offerName(offer)}</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        <article>
          <p className="dealer-ad">„{offer.ad.join(' ')}”</p>
          <p className="dealer-who">{offer.seller}</p>
        </article>
        <article>
          <h3>Oględziny <b className="dealer-time">{look.left} min</b></h3>
          <p>{look.left >= COST.gauge ? 'Na wszystko nie starczy czasu, więc wybierz, co sprawdzić.' : 'Sprzedawca patrzy na zegarek. Koniec oględzin.'}</p>
          <div className="dealer-gauge" role="group" aria-label="Miernik lakieru">
            {PANELS.map((name, i) => {
              const um = look.gauge[i];
              return um === undefined ? (
                <button key={name} type="button" disabled={look.left < COST.gauge} onClick={() => measure(offer, i)}><Gauge size={14} /> {name} <small>{COST.gauge} min</small></button>
              ) : <span key={name} className={um > FACTORY ? 'bad' : 'good'}>{name} <strong>{um} µm</strong></span>;
            })}
          </div>
          <div className="dealer-checks">
            <button type="button" disabled={look.under || look.left < COST.under} onClick={() => lookUnder(offer)}><Search size={15} /> Zajrzyj pod spód <small>{COST.under} min</small></button>
            <button type="button" disabled={!canDrive(look)} onClick={onTest}><Car size={15} /> Jazda próbna <small>{COST.drive} min</small></button>
          </div>
          {look.under && !(look.found & (FAULT.oil | FAULT.noCat)) && <p>Pod spodem sucho, katalizator na miejscu.</p>}
          {look.drove && !(look.found & (FAULT.papers | FAULT.stolen | FAULT.noCat)) && <p>{look.far ? 'Na jeździe próbnej nic podejrzanego.' : 'Za krótka jazda próbna, żeby coś wyszło.'}</p>}
          {seen.length > 0 && <ul className="dealer-faults">{seen.map((bit) => <li key={bit}>{SEEN[bit]}</li>)}</ul>}
        </article>
        <article>
          <h3>Cena <b>{!on ? 'gratis' : <>{price < offer.ask && <s>{zl(offer.ask)}</s>} {zl(price)}</>}</b></h3>
          {last !== undefined && <p>{ANSWERS[last]}</p>}
          <div className="dealer-checks">
            {on && fresh.length > 0 && <button type="button" className="dealer-argue" onClick={() => argue(offer)}>Zbij cenę do {zl(priceWith(offer.ask, look.found))}</button>}
            <button type="button" disabled={short > 0 || block !== null} onClick={() => onBuy(price, false)}>Kup i jedź</button>
            <button type="button" disabled={short > 0 || block !== null || price + fee > funds()} onClick={() => onBuy(price, true)}>Kup z dostawą {cityHome() ? 'do siebie' : 'do hali'}{fee > 0 && ` (+${zl(fee)})`}</button>
          </div>
          {block && <p>{block}</p>}
          {short > 0 && <p>Brakuje ci {zl(short)}.</p>}
        </article>
        <footer>Czego nie znajdziesz teraz, znajdzie cię później.</footer>
      </div>
    </div>,
    document.body
  );
};
