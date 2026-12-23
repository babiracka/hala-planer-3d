import { POZNAN_ORIGIN } from '../city/poznanSite';
import { isInPoznan } from './poznanTrack';

/** Tor Poznań used to stand just beyond Wrocław. Things saved there move along with it */
const OLD = { x: -21296, z: 2850 };

/** The same spot of the circuit where it stands now; null when the point was not at the circuit */
export function movedWithCircuit(x: number, z: number): { x: number; z: number } | null {
  const [dx, dz] = [x - OLD.x, z - OLD.z];
  return isInPoznan(POZNAN_ORIGIN.x + dx, POZNAN_ORIGIN.z + dz) ? { x: POZNAN_ORIGIN.x + dx, z: POZNAN_ORIGIN.z + dz } : null;
}
