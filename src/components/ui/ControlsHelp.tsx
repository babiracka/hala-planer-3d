import React from 'react';
import { X } from 'lucide-react';
import { useModalPanel } from '../../economy/useModalPanel';
import { usePadHints } from '../../utils/gamepad';

type Keys = Array<[keys: string[], what: string]>;

const KEYBOARD: Array<[string, Keys]> = [
  ['Pieszo', [
    [['W', 'A', 'S', 'D'], 'chodzenie'],
    [['Shift'], 'bieg'],
    [['Spacja'], 'skok'],
    [['C'], 'kucanie'],
    [['G'], 'gesty (przytrzymaj)'],
    [['E'], 'użyj'],
    [['F'], 'drzwi i wsiadanie, także klik'],
    [['I'], 'zlecenia mechanika przy hali (solo)'],
    [['Esc'], 'pokaż kursor'],
  ]],
  ['Jazda', [
    [['W', 'S'], 'gaz i hamulec'],
    [['A', 'D'], 'skręt'],
    [['Spacja'], 'hamulec ręczny'],
    [['Shift'], 'kopnięcie sprzęgła'],
    [['G'], 'tempomat'],
    [['L'], 'skrzynia: automat lub manual'],
    [['Q', 'Z'], 'bieg w górę i w dół (manual)'],
    [['F'], 'wysiadanie'],
  ]],
  ['Auto', [
    [['C'], 'kamera (kółko myszy oddala)'],
    [['X'], 'tankowanie i pomoc drogowa'],
    [['R'], 'mrugnięcie światłami'],
    [['1'], 'podnoszone lampy'],
    [['2'], 'dach kabrioletu'],
    [['O'], 'dźwięk aut'],
    [['U'], 'warsztat, gdy auto jest na podnośniku'],
    [['Y'], 'maska, gdy stoisz przed autem'],
    [['8'], 'klucz do rozbierania auta'],
    [['9'], 'lista części, gdy trzymasz klucz'],
    [['E'], 'odkręcanie i dokręcanie śrub przy aucie'],
  ]],
  ['Świat', [
    [['M'], 'mapa'],
    [['Tab'], 'telefon'],
    [['B'], 'brama hali'],
    [['H'], 'powrót z innego miasta do hali'],
    [['P'], 'zdjęcie'],
    [['J'], 'czat w pokoju'],
    [['V'], 'mów w pokoju (przytrzymaj)'],
    [['?'], 'ta lista'],
  ]],
  ['Plan hali', [
    [['C'], 'widok 3D albo z góry'],
    [['O'], 'kamera ortograficzna, bez perspektywy'],
    [['Ctrl', 'Z'], 'cofnij (Y ponawia)'],
    [['Ctrl', 'C'], 'kopiuj zaznaczone (X wycina)'],
    [['Ctrl', 'V'], 'wklej i postaw kliknięciem'],
    [['Ctrl', 'D'], 'od razu weź kopię'],
    [['Shift'], 'przy stawianiu: kilka sztuk'],
    [[',', '.'], 'obrót o 45° (z Shiftem o kąt z menu magnesu)'],
    [['Shift'], 'przy obracaniu myszą: co zadany kąt'],
    [['Alt'], 'przesuwanie bez przyciągania'],
    [['Shift'], 'i klik: zaznacz kilka, przeciągnięcie: ramka'],
    [['L'], 'zablokuj albo odblokuj zaznaczone'],
    [['←', '↑', '→', '↓'], 'przesuń o krok siatki, z Shiftem o 1 cm'],
    [['Delete'], 'usuń zaznaczone'],
  ]],
];

const PAD: Array<[string, Keys]> = [
  ['Pieszo', [
    [['L'], 'chodzenie, wciśnięty: bieg'],
    [['R'], 'rozglądanie się'],
    [['A'], 'skok'],
    [['B'], 'kucanie'],
    [['LB'], 'gesty (przytrzymaj)'],
    [['RB'], 'użyj'],
    [['Y'], 'drzwi, wsiadanie, podnośnik'],
    [['✚↑'], 'brama hali'],
  ]],
  ['Jazda', [
    [['RT', 'LT'], 'gaz i hamulec'],
    [['L'], 'skręt'],
    [['A'], 'hamulec ręczny'],
    [['B'], 'kopnięcie sprzęgła'],
    [['RB', 'LB'], 'bieg w górę i w dół (manual)'],
    [['Menu'], 'skrzynia, przytrzymany: tempomat'],
    [['Y'], 'wysiadanie'],
  ]],
  ['Auto', [
    [['X'], 'kamera, przytrzymany: oddal'],
    [['R'], 'rozglądanie się'],
    [['✚↓'], 'tankowanie i naprawa'],
    [['✚→'], 'podnoszone lampy, przytrzymany: dach kabrioletu'],
    [['✚↑'], 'brama hali'],
  ]],
];

/** Every key, on demand (? or F1) instead of all the time on the screen */
export const ControlsHelp: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const pad = usePadHints();
  const panel = useModalPanel(onClose);
  return (
    <div className="help-back" onClick={onClose}>
      <div className="help" ref={panel} tabIndex={-1} role="dialog" aria-label="Sterowanie" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Sterowanie</h2>
          <button type="button" className="icon-btn" onClick={onClose} title="Zamknij (Esc)" aria-label="Zamknij"><X size={20} /></button>
        </header>
        <div className="help-columns">
          {(pad ? PAD : KEYBOARD).map(([title, keys]) => (
            <section key={title}>
              <h3>{title}</h3>
              <dl>
                {keys.map(([names, what]) => (
                  <React.Fragment key={what}>
                    <dt>{names.map((name) => <kbd key={name}>{name}</kbd>)}</dt>
                    <dd>{what}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
