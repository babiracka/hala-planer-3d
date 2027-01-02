import { assetUrl } from '../utils/assetUrl';
import { decodeSignals, indexLines, joinSignals, SIGNAL_FILES, type LineIndex, type SignalData, type SignalFile } from './signalPlan';

/** The traffic lights of both cities, loaded once: for the timetable of the traffic and for drawing them */
let data: SignalData | null = null;
let lines: LineIndex = new Map();
let loading: Promise<SignalData> | null = null;

export const signals = (): SignalData | null => data;
export const stopLines = (): LineIndex => lines;
export function loadSignals(): Promise<SignalData> {
  loading ??= Promise.all(SIGNAL_FILES.map((f) => fetch(assetUrl(f)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<SignalFile>; })))
    .then((files) => { data = decodeSignals(joinSignals(files)); lines = indexLines(data.lines); return data; })
    .catch((e) => { window.setTimeout(() => { loading = null; }, 10_000); throw e; });
  return loading;
}
