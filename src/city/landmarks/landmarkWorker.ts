import { inzynierska, karmelkowa, krucza } from './addresses';
import { arena } from './arena';
import { cathedral } from './cathedral';
import { centennial } from './centennial';
import { holyCross, magdalena, piasek } from './churches';
import { elizabeth } from './elizabeth';
import { grunwaldzki } from './grunwaldzki';
import { marketHall } from './marketHall';
import { milenijny } from './milenijny';
import { dominikanska, korona, koronaGarage, kartPitlane, magnolia, magnoliaDeck, nfmPark, pasaz, pkpPark, wroclavia } from './malls';
import { kartBuforowa, kartLemans, kartTop1 } from './kartHallModel';
import { mill } from './mill';
import type { LandmarkId, Model, ModelReply, ModelRequest } from './model';
import { nationalMuseum } from './nationalMuseum';
import { nfm } from './nfm';
import { olympic } from './olympic';
import { opera } from './opera';
import { panorama } from './panorama';
import { redzinski } from './redzin';
import { renoma } from './renoma';
import { sedesowce } from './sedesowce';
import { skyTower } from './skyTower';
import { station } from './station';
import { townHall } from './townHall';
import { trzonolinowiec } from './trzonolinowiec';
import { university } from './university';
import { waterTower } from './waterTower';

/** Builds the models off the main thread; the browser fetches this code when the player first gets near one */
const MODELS: Record<LandmarkId, (far: boolean) => Model> = {
  skyTower, station, arena, olympic, centennial, townHall, cathedral, grunwaldzki,
  sedesowce, university, renoma, nfm, elizabeth, krucza, inzynierska, karmelkowa,
  wroclavia, magnolia, pasaz, dominikanska, korona, magnoliaDeck, koronaGarage, nfmPark, pkpPark, mill, redzinski,
  magdalena, piasek, holyCross, waterTower, trzonolinowiec, marketHall, opera, nationalMuseum, panorama, milenijny,
  kartLemans, kartTop1, kartBuforowa, kartPitlane,
};

self.onmessage = (e: MessageEvent<ModelRequest>) => {
  const { id, far } = e.data;
  const t0 = performance.now();
  const model = MODELS[id](far);
  const { pos, nor, col, glo, index } = model.near;
  (self as unknown as Worker).postMessage({ id, far, model, ms: performance.now() - t0 } satisfies ModelReply, [pos.buffer, nor.buffer, col.buffer, glo.buffer, index.buffer] as Transferable[]);
};
