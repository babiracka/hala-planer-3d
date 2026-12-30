import { makeRecordBook } from '../utils/speedRecords';
import data from './radars.json';
import { modeKey } from '../mode/gameMode';

/** Speed cameras: fixed places (scripts/city/build-radars.mjs) with a list of the fastest passes each, kept on this device */
export interface Radar {
  id: number;
  name: string;
  /** On the lane it stands next to; height above the yard of the hall; heading of that lane */
  x: number; z: number; y: number; yaw: number;
  limit: number;
}

export const RADARS: readonly Radar[] = (data as unknown as Array<[string, number, number, number, number, number]>)
  .map(([name, x, z, y, yaw, limit], id) => ({ id, name, x, z, y, yaw, limit }));

export const radarRecords = makeRecordBook(modeKey('planer_hali_fotoradary_v1'), RADARS.length);
