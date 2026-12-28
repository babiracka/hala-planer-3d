import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardList, X } from 'lucide-react';
import { isEnginePart, PART_INFO, type CarPart } from '../assembly/partList';
import { isOff, stateOf } from '../assembly/state';
import { useBench } from '../assembly/store';
import { ActSlot } from '../components/ui/ActSlot';
import { useModalPanel } from '../economy/useModalPanel';
import { useWallet, zl } from '../economy/wallet';
import { useHoodOpen } from '../engineBay/hood';
import { CATALOG, HALL } from '../types';
import { localPlayerPose } from '../utils/playerPresence';
import { isTyping, isUiModalOpen } from '../utils/uiModal';
import { acceptJob, cancelJob, finishJob, OFFERS, readyToReturn, useMechanicJob, type MechanicJob } from './jobs';
import '../economy/money.css';
import './mechanic.css';

const CHECK_MS = 180;

function nearHall(): boolean {
  const { valid, mode, x, z } = localPlayerPose;
  return valid && mode === 'walk' && x >= -6 && x <= HALL.LENGTH && z >= 0 && z <= HALL.WIDTH;
}

function repairHint(job: MechanicJob, hoodOpen: boolean, held: CarPart | undefined, wrench: boolean, touch: boolean): string {
  const { car, offer: { target, removeFirst }, supplied } = job;
  const key = (name: string) => touch ? '' : ` (${name})`;
  if (job.blocked) return job.blocked;
  if (job.phase === 'arrival') return 'Klient wjeżdża do hali. Zostaw wolny przejazd.';
  if (job.phase === 'departure') return 'Klient odbiera auto. Zostaw wolny przejazd.';
  if (supplied && !car.parts) return hoodOpen ? `Zamknij maskę${key('Y')}, żeby oddać auto.` : 'Naprawa gotowa. Oddaj auto w zleceniach.';
  if (isEnginePart(target) && !hoodOpen) return `Podejdź z przodu i otwórz maskę${key('Y')}.`;
  const next = !supplied && removeFirst && !isOff(car, removeFirst) ? removeFirst : target;
  const what = PART_INFO[next].what;
  if (!supplied) {
    if (held) return `Odłóż ${PART_INFO[held].what}${key('8')}, żeby zwolnić ręce.`;
    if (!wrench) return `Podejdź do auta i weź klucz${key('8')}.`;
    return `Odkręć ${what}${key('E')}. Część możesz też wybrać z listy${key('9')}.`;
  }
  const finish = (part: CarPart) => {
    const what = PART_INFO[part].what;
    if (held === part) return `Załóż ${what}${key('E')}.`;
    if (held) return `Odłóż ${PART_INFO[held].what}${key('8')}, żeby zwolnić ręce.`;
    if (isOff(car, part)) return `Podnieś ${what}${key('E')} z podłogi lub znajdź na liście części${key('9')}.`;
    if (!wrench) return `Podejdź do auta i weź klucz${key('8')}.`;
    return `Dokręć ${what}${key('E')}. Przy dokręcaniu traf w zielone pole.`;
  };
  if (stateOf(car, target)) return finish(target);
  if (removeFirst && stateOf(car, removeFirst)) return finish(removeFirst);
  return 'Załóż brakujące części i dokręć wszystkie śruby.';
}

interface PanelProps {
  job: MechanicJob | null;
  hint: string;
  payEnabled: boolean;
  onClose: () => void;
  onAccept: (offer: (typeof OFFERS)[number]) => void;
  onFinish: () => void;
  onCancel: () => void;
}

function OrdersPanel({ job, hint, payEnabled, onClose, onAccept, onFinish, onCancel }: PanelProps) {
  const panel = useModalPanel(onClose);
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="order-panel mechanic-panel" role="dialog" aria-modal="true" aria-label="Zlecenia mechanika" tabIndex={-1} ref={panel}>
        <header>
          <h2>Zlecenia mechanika</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        {(job ? [job.offer] : OFFERS).map((offer) => (
          <article key={offer.client}>
            <h3>{offer.client} · {CATALOG[offer.kind].name}<b>{zl(offer.pay)}</b></h3>
            <p>{offer.symptom}</p>
            <p><strong>Usterka</strong> · {offer.fault}</p>
            {job ? (
              <>
                <p className="mechanic-next">{hint}</p>
                <div className="mechanic-actions">
                  {readyToReturn(job) && <button type="button" onClick={onFinish}>Oddaj auto{payEnabled && ` i odbierz ${zl(offer.pay)}`}</button>}
                  {job.phase !== 'departure' && <button type="button" className="order-drop" onClick={onCancel}>Anuluj zlecenie</button>}
                </div>
              </>
            ) : <button type="button" aria-label={`${offer.client}, ${offer.fault}. Przyjmij zlecenie`} onClick={() => onAccept(offer)}>Przyjmij zlecenie</button>}
          </article>
        ))}
        {!payEnabled && <footer>Wypłaty są wyłączone w trybie bez ekonomii.</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function MechanicHud({ active, touch }: { active: boolean; touch: boolean }) {
  const [near, setNear] = useState(false);
  const [open, setOpen] = useState(false);
  const lockTarget = useRef<Element | null>(null);
  const job = useMechanicJob();
  const hood = useHoodOpen(job?.car.id ?? '');
  const bench = useBench();
  const { on: payEnabled } = useWallet();
  const available = active && near;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNear(nearHall()), CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => { if (!available) setOpen(false); }, [available]);

  const show = () => {
    if (!active || !nearHall() || isUiModalOpen()) return;
    lockTarget.current = document.pointerLockElement;
    setOpen(true);
  };
  useEffect(() => {
    if (!available || open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyI' || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isUiModalOpen() || !nearHall()) return;
      e.preventDefault();
      lockTarget.current = document.pointerLockElement;
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [available, open]);

  if (!available) return null;
  const hint = job ? repairHint(job, hood, bench.held?.carId === job.car.id ? bench.held.part : undefined, bench.wrench, touch) : '';
  const closeAfterAction = () => {
    setOpen(false);
    if (lockTarget.current?.isConnected) {
      const lock = lockTarget.current.requestPointerLock?.() as Promise<void> | undefined;
      lock?.catch(() => {});
    }
  };
  return (
    <>
      <ActSlot>
        <button type="button" className="mechanic-acts" onClick={show}><ClipboardList size={16} /> Zlecenia{!touch && <kbd>I</kbd>}</button>
        {job && !open && <div className="mechanic-progress" role="status">{hint}</div>}
      </ActSlot>
      {open && <OrdersPanel job={job} hint={hint} payEnabled={payEnabled} onClose={() => setOpen(false)}
        onAccept={(offer) => { if (nearHall()) { acceptJob(offer); closeAfterAction(); } }}
        onFinish={() => { if (nearHall()) { finishJob(); closeAfterAction(); } }}
        onCancel={() => { cancelJob(); closeAfterAction(); }}
      />}
    </>
  );
}
