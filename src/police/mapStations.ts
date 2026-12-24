import { EXAM_START } from '../licence/route';
import { registerMapPlace } from '../utils/mapLayers';
import { isPoliceOn, subscribePolice } from './policeSettings';
import { POLICE_STATIONS, policeStationGoal } from './stations';

/** Police stations and the driving test centre are on the map only while there is a police */
let off: Array<() => void> | null = null;
function sync(): void {
  if (isPoliceOn() === (off !== null)) return;
  if (off) { off.forEach((fn) => fn()); off = null; return; }
  off = POLICE_STATIONS.map((s) => registerMapPlace({ id: `police-${s.id}`, ...policeStationGoal(s), icon: 'police' }));
  off.push(registerMapPlace({ id: 'exam', ...EXAM_START, icon: 'exam' }));
}
export function registerPoliceStations(): void {
  sync();
  subscribePolice(sync);
}
