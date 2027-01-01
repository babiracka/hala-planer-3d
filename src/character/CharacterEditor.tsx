import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Dices, X } from 'lucide-react';
import { animateAvatar, createAvatarAnimState, PlayerAvatar, type AvatarRig } from '../components/objects/PlayerAvatar';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal } from '../utils/uiModal';
import { chosenColor, CHOICES, PLAYER_PALETTE, randomLook, readLook, writeLook, type Part } from './look';
import { editLook, getMyLook, setMyLook, useLookEditing } from './myLook';
import './character.css';

type Tab = 'head' | 'clothes';
const TABS: Array<[Tab, string, Part[]]> = [
  ['head', 'Głowa', ['skin', 'hair', 'hairColor', 'beard', 'glasses', 'hat', 'hatColor']],
  ['clothes', 'Ubranie', ['build', 'top', 'topColor', 'bottom', 'bottomColor', 'shoeColor']],
];
/** What the camera looks at (height, distance) */
const VIEW: Record<Tab, [number, number]> = { head: [1.58, 1.7], clothes: [0.86, 4.7] };
const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const Figure: React.FC<{ look: string; tab: Tab; yaw: React.RefObject<number> }> = ({ look, tab, yaw }) => {
  const rig = useRef<AvatarRig>(null);
  const anim = useMemo(createAvatarAnimState, []);
  const view = useRef<[number, number]>([...VIEW[tab]]);
  useFrame(({ camera }, delta) => {
    if (!rig.current) return;
    const dt = Math.min(delta, 0.05);
    animateAvatar(rig.current, anim, 0, 0, dt);
    rig.current.root.rotation.y = yaw.current ?? 0;
    const k = 1 - Math.exp(-7 * dt);
    view.current.forEach((v, i) => { view.current[i] = v + (VIEW[tab][i] - v) * k; });
    const [height, distance] = view.current;
    camera.position.set(0, height + distance * 0.07, distance);
    camera.lookAt(0, height, 0);
  });
  return <PlayerAvatar ref={rig} color={chosenColor(look) ?? PLAYER_PALETTE[0]} look={look} grounded={false} />;
};

/** The player's character: clothes, hair and the rest. Mounted always, shown after `editLook(true)` */
export const CharacterEditor: React.FC = () => (useLookEditing() ? <Editor /> : null);

const close = (): void => editLook(false);

const Editor: React.FC = () => {
  const [look, setLook] = useState(() => readLook(getMyLook()));
  const [tab, setTab] = useState<Tab>('head');
  const dialog = useRef<HTMLDialogElement>(null);
  const yaw = useRef(0.35);

  // As under the phone: the world goes on, but the keys belong to this window
  useLayoutEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    const el = dialog.current!;
    el.showModal();
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      const on = document.activeElement;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) close();
      } else if (STEP[e.code]) {
        e.preventDefault();
        const all = [...el.querySelectorAll<HTMLButtonElement>('button')];
        all[(all.indexOf(on as HTMLButtonElement) + STEP[e.code] + all.length) % all.length]?.focus();
      } else if (!e.isTrusted && (e.code === 'Enter' || e.code === 'Space') && on instanceof HTMLButtonElement && el.contains(on)) {
        on.click(); // the pad's A: a real Enter clicks by itself
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, []);

  const text = writeLook(look);
  return (
    <dialog ref={dialog} className="character" aria-label="Twoja postać" onCancel={(e) => { e.preventDefault(); close(); }}>
      <div
        className="character-view"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => { if (e.buttons) yaw.current += e.movementX * 0.011; }}
      >
        <Canvas dpr={[1, 2]} camera={{ fov: 30, near: 0.1, far: 20 }}>
          <hemisphereLight args={['#ffffff', '#59616b', 2]} />
          <directionalLight position={[2, 3.5, 4]} intensity={2.4} />
          <directionalLight position={[-3, 2.5, -3]} intensity={1.6} />
          <Figure look={text} tab={tab} yaw={yaw} />
        </Canvas>
        <span>Przeciągnij, żeby obrócić</span>
      </div>
      <div className="character-side">
        <header>
          <h2>Twoja postać</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Zamknij bez zapisywania" title="Zamknij bez zapisywania"><X size={18} /></button>
        </header>
        <div className="segment" role="group" aria-label="Co zmieniasz">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" className={tab === id ? 'active' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        <div className="character-parts" key={tab}>
          {TABS.find(([id]) => id === tab)![2].map((part) => (
            <PartRow key={part} part={part} value={look[part]} onChange={(n) => setLook({ ...look, [part]: n })} />
          ))}
        </div>
        <footer>
          <button type="button" className="btn-secondary" onClick={() => setLook(randomLook())}><Dices size={16} /> Losuj</button>
          <button type="button" className="btn-primary" onClick={() => { setMyLook(text); close(); }}>Zapisz</button>
        </footer>
      </div>
    </dialog>
  );
};

const PartRow: React.FC<{ part: Part; value: number; onChange: (n: number) => void }> = ({ part, value, onChange }) => {
  const { label, names, colors } = CHOICES[part];
  return (
    <div className="character-part" role="group" aria-label={label}>
      <h3>{label}{colors && <small>{names[value]}</small>}</h3>
      <div>
        {names.map((name, i) => {
          const color = colors?.[i];
          return color ? (
            <button key={name} type="button" className="character-color" style={{ background: color }} aria-label={name} title={name} aria-pressed={i === value} onClick={() => onChange(i)} />
          ) : (
            <button key={name} type="button" className="character-option" aria-pressed={i === value} onClick={() => onChange(i)}>{name}</button>
          );
        })}
      </div>
    </div>
  );
};
