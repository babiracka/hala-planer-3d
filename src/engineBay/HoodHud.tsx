import React, { useEffect, useRef, useState } from 'react';
import { Wrench } from 'lucide-react';
import { isLidOff } from '../assembly/state';
import { hasHen } from '../barn/trabant';
import type { SceneObject } from '../types';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { engineBayOf } from './bay';
import { setHoodOpen, useHoodOpen } from './hood';
import { partsOf } from './spec';
import { ActSlot } from '../components/ui/ActSlot';
import '../barn/barn.css';
import './hood.css';
import { WorldAct } from '../interact/WorldAct';
import { aheadOf } from '../interact/places';

const CHECK_MS = 200;
/** From the edge of the lid (m) */
const REACH = 1.5;
const KEY = 'KeyY';

interface Props {
  /** On foot, with nothing on the screen */
  active: boolean;
  touch: boolean;
  driving: SceneObject | null;
  objects: SceneObject[];
  getLiveCarPose: MapSources['getLiveCarPose'];
}

/** Opens the bonnet of the car one stands in front of (or behind, when the engine is there) */
export const HoodHud: React.FC<Props> = (props) => {
  const { active, touch, driving } = props;
  const live = useRef(props);
  live.current = props;
  const [near, setNear] = useState<SceneObject | null>(null);
  const isOpen = useHoodOpen(near?.id ?? '');

  // Nobody drives off with an open bonnet
  const drivenId = driving?.id;
  useEffect(() => { if (drivenId) setHoodOpen(drivenId, false); }, [drivenId]);

  useEffect(() => {
    if (!active) { setNear(null); return; }
    const timer = window.setInterval(() => {
      const { objects, getLiveCarPose } = live.current;
      let found: SceneObject | null = null;
      let best = REACH;
      for (const o of objects) {
        const pose = getLiveCarPose(o.id) ?? o;
        if (Math.abs(pose.x - localPlayerPose.x) > 5 || Math.abs(pose.z - localPlayerPose.z) > 5) continue;
        const bay = engineBayOf(o.kind);
        if (!bay || !(partsOf(o).length || hasHen(o)) || isLidOff(o)) continue;
        const rotY = 'rotY' in pose ? pose.rotY : o.rotationY;
        const z = bay.z + (bay.rear ? -1 : 1) * bay.length * 0.5;
        const d = Math.hypot(pose.x + Math.sin(rotY) * z - localPlayerPose.x, pose.z + Math.cos(rotY) * z - localPlayerPose.z);
        if (d < best) { best = d; found = o; }
      }
      setNear(found);
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  const id = near?.id;
  useEffect(() => {
    if (!active || !id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || (e.target as HTMLElement).closest?.('input, textarea')) return;
      setHoodOpen(id, !isOpen);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, id, isOpen]);

  if (!active || !near) return null;
  const bay = engineBayOf(near.kind)!;
  const lid = bay.rear ? 'klapę silnika' : 'maskę';
  const lidPlace = () => {
    const pose = live.current.getLiveCarPose(near.id);
    return aheadOf(pose ?? { x: near.x, z: near.z, rotY: near.rotationY }, bay.z + (bay.rear ? -1 : 1) * bay.length * 0.5);
  };
  return (
    <WorldAct id="hood" group={`hood:${near.id}`} at={lidPlace} icon={Wrench} label={`${isOpen ? 'Zamknij' : 'Otwórz'} ${lid}`} run={() => setHoodOpen(near.id, !isOpen)} keyLabel="Y"><ActSlot>
      <button type="button" className="barn-act hood-act" onClick={(e) => { e.currentTarget.blur(); setHoodOpen(near.id, !isOpen); }}>
        <Wrench size={16} /> {isOpen ? 'Zamknij' : 'Otwórz'} {lid}
        {!touch && <kbd>Y</kbd>}
      </button>
    </ActSlot></WorldAct>
  );
};
