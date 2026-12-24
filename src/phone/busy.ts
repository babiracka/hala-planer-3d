import { isInRound } from '../chameleon/round';
import { isOfferUp } from '../events/offerKey';
import { isExaminer, isInExam } from '../licence/exam';
import { isArrested } from '../police/arrest';
import { isJailed } from '../police/jail';
import { getPoliceView } from '../police/policeStore';
import type { RaceStore } from '../race/RaceStore';
import { getZoneView } from '../speedzone/zoneStore';
import { isInTandem } from '../tandem/tandemStore';
import { getTramView } from '../tramrace/tramStore';

/** Racing, chased, in an exam, drifting in a pair, in a round of "Kameleon" or asked to an event: whoever writes now waits until it is over */
export function isBusy(store: RaceStore, localPeerId: string | null): boolean {
  const { state } = store.getSnapshot();
  const me = state?.drivers.find((d) => d.peerId === localPeerId);
  const racing = !!me && state!.phase !== 'lobby' && state!.phase !== 'finished' && (me.status === 'joined' || me.status === 'racing');
  const { run, waiting } = getTramView();
  return racing || run !== null || waiting || getZoneView().run !== null || getPoliceView().stars > 0 || isArrested() || isJailed() || isInExam() || isExaminer() || isInRound() || isInTandem() || isOfferUp();
}
