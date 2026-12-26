import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { getScooter } from '../kukirin/scooting';
import { requestTeleport } from '../travel/teleport';
import { CATALOG, type SceneObject } from '../types';
import { tankLitres } from '../fuel/tanks';
import { usePadHints } from '../utils/gamepad';
import { getGroundY } from '../utils/geometry';
import { INTERACT, useInteract } from '../utils/interact';
import { localPlayerPose } from '../utils/playerPresence';
import { askExam, EXAM_FEE, getExamView, isExamCar, isExamOpen, isInExam } from './exam';
import { EXAM_SIGN, EXAM_START } from './route';
import { ActSlot } from '../components/ui/ActSlot';

const KIND = 'vw_golf_8';
const PREFIX = 'egzamin-';
const CHECK_MS = 200;
/** Getting in and driving off the clock: longer than this and something went wrong (ms) */
const PATIENCE = 8000;
/** Left behind by somebody who closed the game during the test (ms) */
const FORGOTTEN = 15 * 60_000;
const SYNC_MS = 5000;

interface Props {
  active: boolean;
  /** Rooms: not while the layout is still on its way */
  ready: () => boolean;
  /** On foot, and no car of anybody's within reach */
  free: boolean;
  driving: SceneObject | null;
  touch: boolean;
  objects: SceneObject[];
  /** Somebody in the room drives it or rides in it */
  isUsed: (carId: string) => boolean;
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => unknown;
  onEnter: (carId: string) => boolean;
  /** Out of the car, then it is gone */
  onGiveUp: (carId: string) => void;
}
interface Lent { id: string; since: number; entered: boolean; begun: boolean }

/** The test centre's own car, for those who came without one. It is there for the test only */
export const ExamCar: React.FC<Props> = (props) => {
  const { active, touch } = props;
  const pad = usePadHints();
  const live = useRef(props);
  live.current = props;
  const lent = useRef<Lent | null>(null);
  const [offer, setOffer] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const { objects, isUsed, ready, editObjects } = live.current;
      if (!ready()) return;
      const lost = objects.filter((o) => isExamCar(o.id) && o.id !== lent.current?.id && Date.now() - Number(o.id.slice(PREFIX.length)) > FORGOTTEN && !isUsed(o.id));
      if (lost.length) editObjects((prev) => prev.filter((o) => !lost.some((l) => l.id === o.id)));
    }, SYNC_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const { driving, free, active: on, onGiveUp } = live.current;
      const l = lent.current;
      setOffer(on && free && !driving && !l && !getScooter() && localPlayerPose.mode === 'walk' && isExamOpen(localPlayerPose.x, localPlayerPose.z));
      if (!l) return;
      const inside = driving?.id === l.id;
      if (inside) l.entered = true;
      if (inside && isInExam()) { l.begun = true; return; }
      if (inside ? !l.begun && performance.now() - l.since < PATIENCE : !l.entered && performance.now() - l.since < PATIENCE) return;
      lent.current = null;
      askExam(null);
      onGiveUp(l.id);
      // Failed somewhere in town: the examiner takes us back. Out of the car first: getting out needs to know where it stands
      if (inside && l.begun && !getExamView().sheet?.passed) {
        window.setTimeout(() => requestTeleport({ x: EXAM_START.x, z: EXAM_START.z }, 'Egzaminator odwozi cię pod WORD…'), 400);
      }
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const take = useCallback(() => {
    const { objects, ready, editObjects, onEnter, onGiveUp } = live.current;
    if (lent.current || !ready()) return;
    const [s, c] = [Math.sin(EXAM_SIGN.yaw), Math.cos(EXAM_SIGN.yaw)];
    // Behind one that stands there already
    const spot = [0, -6, -12].map((d) => ({ x: EXAM_START.x + s * d, z: EXAM_START.z + c * d }))
      .find((p) => objects.every((o) => CATALOG[o.kind].category !== 'car' || Math.hypot(o.x - p.x, o.z - p.z) > 5));
    if (!spot) return;
    const id = `${PREFIX}${Date.now()}`;
    editObjects((prev) => [...prev, {
      id, kind: KIND, label: 'Egzamin WORD', ...spot, y: getGroundY(spot.x, spot.z), rotationY: EXAM_SIGN.yaw, color: '#f4f4f2', fuel: tankLitres(KIND),
    }]);
    if (!onEnter(id)) { onGiveUp(id); return; }
    lent.current = { id, since: performance.now(), entered: false, begun: false };
    askExam(id);
    setOffer(false);
  }, []);
  const on = active && offer;
  const eActs = useInteract('exam-car', INTERACT.exam, on ? take : null);
  if (!on) return null;
  return (
    <ActSlot>
      <div className="fuel-prompt rescue-prompt" role="status">
        <GraduationCap size={18} />
        <span><strong>Egzamin autem WORD-u</strong> ({EXAM_FEE} zł){!touch && eActs && <>. Naciśnij <kbd>{pad ? 'RB' : 'E'}</kbd></>}</span>
        {touch && <button type="button" className="fuel-hold" onClick={take}>Zdawaj</button>}
      </div>
    </ActSlot>
  );
};
