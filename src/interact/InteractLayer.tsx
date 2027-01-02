import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpToLine, DoorClosed, DoorOpen, OctagonX } from 'lucide-react';
import { CATALOG, HALL, LIFT_SPECS, type SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import { pressLiftButton, releaseLiftButton, useLiftBusyWith, useLiftHeight, type LiftButton } from '../utils/liftMotion';
import { localPlayerPose } from '../utils/playerPresence';
import { DOT_REACH, DOTS } from './dots';
import { isWalled, setPoseSource } from './places';
import { hasGroup, setLayerOn, useGroups, useWorldIcons, type Act, type Group, type Place } from './store';
import { WorldAct } from './WorldAct';
import './interact.css';

const SCAN_MS = 250;
const GATE: Place = { x: 0, z: (HALL.GATE_Z_MIN + HALL.GATE_Z_MAX) / 2, y: 1.5 };
const GATE_REACH = 4.5;
/** The control box of a lift (LiftControlBox.tsx): on the left column, used from the front only */
const BOX = { x: -(LIFT_SPECS.COLUMN_CLEARANCE + LIFT_SPECS.COLUMN_WIDTH) / 2, y: 1.38, z: 0.23 };
const BOX_REACH = 1.9;

interface Props {
  active: boolean;
  hidden: boolean;
  /** On foot, and not sitting anywhere */
  onFoot: boolean;
  drivingId: string | null;
  objects: SceneObject[];
  gateOpen: boolean;
  onToggleGate: () => void;
  getLiveCarPose: (carId: string) => { x: number; z: number; rotY: number } | null;
}

/** The icons of what can be done here, on the things themselves. Positions come from InteractProjector, actions from WorldAct */
export const InteractLayer: React.FC<Props> = (props) => {
  const { active, hidden, onFoot, gateOpen, onToggleGate, getLiveCarPose, drivingId } = props;
  const on = useWorldIcons();
  const groups = useGroups();
  const live = useRef(props);
  live.current = props;
  const [liftId, setLiftId] = useState<string | null>(null);
  const [atGate, setAtGate] = useState(false);

  useLayoutEffect(() => { setPoseSource(getLiveCarPose, drivingId); }, [getLiveCarPose, drivingId]);
  useEffect(() => { setLayerOn(active); return () => setLayerOn(false); }, [active]);

  const looking = on && onFoot && !hidden;
  useEffect(() => {
    if (!looking) return;
    const timer = window.setInterval(() => {
      const { objects, getLiveCarPose: poseOf, gateOpen: open } = live.current;
      const me = localPlayerPose;
      const walking = me.valid && me.mode === 'walk';
      let lift: string | null = null;
      let n = 0;
      if (walking) for (const o of objects) {
        const { category } = CATALOG[o.kind];
        if (category !== 'car' && category !== 'lift' && o.kind !== 'sofa') continue;
        const pose = category === 'car' ? poseOf(o.id) : null;
        let [x, z] = pose ? [pose.x, pose.z] : [o.x, o.z];
        if (Math.abs(x - me.x) > DOT_REACH || Math.abs(z - me.z) > DOT_REACH) continue;
        let over = 1.15;
        if (category === 'lift') {
          const [s, c] = [Math.sin(o.rotationY), Math.cos(o.rotationY)];
          ({ x, z } = boxPlace(o));
          over = BOX.y;
          const ahead = (me.x - x) * s + (me.z - z) * c;
          if (ahead > 0.06 && Math.hypot(me.x - x, me.z - z) < BOX_REACH && Math.abs(me.y - 1.6) < 1) lift = o.id;
        }
        const d = Math.hypot(x - me.x, z - me.z);
        const key = `${category === 'car' ? 'car' : category === 'lift' ? 'lift' : 'sofa'}:${o.id}`;
        if (d > DOT_REACH || n >= DOTS.length || hasGroup(key) || isWalled(x, z, open)) continue;
        const dot = DOTS[n++];
        dot.x = x;
        dot.z = z;
        dot.y = getGroundY(x, z, me.y - 1.7) + over;
        dot.on = true;
      }
      for (; n < DOTS.length; n++) DOTS[n].on = false;
      setLiftId(lift);
      setAtGate(walking && Math.hypot(me.x - GATE.x, me.z - GATE.z) < GATE_REACH);
    }, SCAN_MS);
    return () => {
      window.clearInterval(timer);
      for (const d of DOTS) d.on = false;
      setLiftId(null);
      setAtGate(false);
    };
  }, [looking]);

  if (!on) return null;
  const lift = liftId === null ? undefined : props.objects.find((o) => o.id === liftId);
  return (
    <div className={`wi-layer ${hidden ? 'wi-hidden' : ''}`}>
      {DOTS.map((d, i) => <i key={i} className="wi-dot" ref={(el) => { d.el = el; d.visible = false; }} />)}
      {groups.map((g) => <Icons key={g.key} group={g} acts={g.acts} />)}
      {lift && <LiftActs lift={lift} />}
      {atGate && <WorldAct id="gate" at={GATE} icon={gateOpen ? DoorClosed : DoorOpen} label={gateOpen ? 'Zamknij bramę' : 'Otwórz bramę'} run={onToggleGate} keyLabel="B" />}
    </div>
  );
};

const Icons: React.FC<{ group: Group; acts: readonly Act[] }> = ({ group, acts }) => {
  const title = acts.find((a) => a.title)?.title;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    group.el = root.current;
    // What was written belongs to another element
    group.visible = group.best = false;
    group.wx = NaN;
    return () => { group.el = null; };
  }, [group]);
  return (
    <div className="wi-group" ref={root}>
      <div className="wi-in">
        {title && <strong className="wi-title">{title}</strong>}
        <div className="wi-row">{acts.map((a) => <IconButton key={a.id} act={a} />)}</div>
      </div>
    </div>
  );
};

const IconButton: React.FC<{ act: Act }> = ({ act }) => {
  const { icon: Icon, label, hold, disabled, progress, keyLabel } = act;
  const held = useRef(false);
  const latest = useRef(hold);
  latest.current = hold;
  const set = (down: boolean): void => {
    if (held.current === down) return;
    held.current = down;
    latest.current?.(down);
  };
  // It can go away with the finger still on it: no pointerup comes then
  useEffect(() => () => { if (held.current) { held.current = false; latest.current?.(false); } }, []);
  const press = hold && {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      // The icon moves with the world, the finger does not
      e.currentTarget.setPointerCapture(e.pointerId);
      set(true);
    },
    onPointerUp: () => set(false),
    onPointerCancel: () => set(false),
    onLostPointerCapture: () => set(false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
  return (
    <button type="button" className="wi-act" disabled={disabled} aria-label={label} {...press}
      onClick={hold ? undefined : (e) => { e.currentTarget.blur(); act.run?.(); }}>
      <span className="wi-disc" style={progress === undefined ? undefined : { '--wi-done': `${Math.round(progress * 100)}%` } as React.CSSProperties}>
        <Icon size={24} />
        {keyLabel && <kbd>{keyLabel}</kbd>}
      </span>
      <span className="wi-label">{label}</span>
    </button>
  );
};

function boxPlace(o: SceneObject): { x: number; z: number } {
  const [s, c] = [Math.sin(o.rotationY), Math.cos(o.rotationY)];
  return { x: o.x + BOX.x * c + BOX.z * s, z: o.z - BOX.x * s + BOX.z * c };
}

const LiftActs: React.FC<{ lift: SceneObject }> = ({ lift }) => {
  const height = useLiftHeight(lift.id);
  const busy = useLiftBusyWith(lift.id) !== null;
  const at: Place = { ...boxPlace(lift), y: BOX.y };
  const hold = (button: LiftButton) => (down: boolean): void => {
    if (down) pressLiftButton(lift.id, button, 'pointer');
    else releaseLiftButton();
  };
  const common = { group: `lift:${lift.id}`, at, title: `Podnośnik ${height.toFixed(2).replace('.', ',')} m` };
  return (
    <>
      <WorldAct id="lift-up" {...common} icon={ArrowUpToLine} label={busy ? 'Zajęty' : 'Trzymaj: w górę'} disabled={busy} hold={hold('up')} />
      <WorldAct id="lift-down" {...common} icon={ArrowDownToLine} label={busy ? 'Zajęty' : 'Trzymaj: w dół'} disabled={busy} hold={hold('down')} />
      <WorldAct id="lift-stop" {...common} icon={OctagonX} label="Stop" hold={hold('stop')} />
    </>
  );
};
