import { Gate } from '../race/RaceMarker';
import { isChameleon, useChameleonView } from './round';
import { GOAL_RADIUS } from './rules';

/** The addresses in the street, for the chameleon alone */
export function ChameleonGoals() {
  const { state } = useChameleonView();
  if (!state || !isChameleon(state) || (state.phase !== 'prepare' && state.phase !== 'running')) return null;
  return <>{state.goals.map((g, i) => !g.done && <Gate key={g.name} x={g.x} z={g.z} radius={GOAL_RADIUS} lane={null} label={`ADRES ${i + 1}`} color="#7ee787" />)}</>;
}
