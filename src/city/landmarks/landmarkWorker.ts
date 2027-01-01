import { inzynierska, karmelkowa, krucza } from './addresses';
import { afrykarium } from './afrykarium';
import { airfieldA, airfieldB, airfieldC, airfieldD } from '../../airport/airfield';
import { airport, airportTower } from '../../airport/terminal';
import { arena } from './arena';
import { michal, wojciech } from './brickChurches';
import { cathedral } from './cathedral';
import { centennial } from './centennial';
import { holyCross, magdalena, piasek } from './churches';
import { elizabeth } from './elizabeth';
import { grobla } from './grobla';
import { grunwaldzki } from './grunwaldzki';
import { kredka } from './kredka';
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
import { poczta } from './poczta';
import { redzinski } from './redzin';
import { renoma } from './renoma';
import { sedesowce } from './sedesowce';
import { skyTower } from './skyTower';
import { station } from './station';
import { nadodrze, swiebodzki } from './stations';
import { townHall } from './townHall';
import { trzonolinowiec } from './trzonolinowiec';
import { university } from './university';
import { waterTower } from './waterTower';
import { wojewodzki } from './wojewodzki';
import { zwierzyniecki } from './zwierzyniecki';

/** Builds the models off the main thread; the browser fetches this code when the player first gets near one */
const MODELS: Record<LandmarkId, (far: boolean) => Model> = {
  skyTower, station, arena, olympic, centennial, townHall, cathedral, grunwaldzki,
  sedesowce, university, renoma, nfm, elizabeth, krucza, inzynierska, karmelkowa,
  wroclavia, magnolia, pasaz, dominikanska, korona, magnoliaDeck, koronaGarage, nfmPark, pkpPark, mill, redzinski,
  magdalena, piasek, holyCross, waterTower, trzonolinowiec, marketHall, opera, nationalMuseum, panorama, milenijny,
  michal, wojciech, wojewodzki, swiebodzki, nadodrze, poczta, grobla, kredka, zwierzyniecki, afrykarium,
  kartLemans, kartTop1, kartBuforowa, kartPitlane,
  airport, airportTower, airfieldA, airfieldB, airfieldC, airfieldD,
};

self.onmessage = (e: MessageEvent<ModelRequest>) => {
  const { id, far } = e.data;
  const t0 = performance.now();
  const model = MODELS[id](far);
  const moved = [model.near, model.flat].flatMap((a) => (a ? [a.pos.buffer, a.nor.buffer, a.col.buffer, a.glo.buffer, a.index.buffer] : []));
  (self as unknown as Worker).postMessage({ id, far, model, ms: performance.now() - t0 } satisfies ModelReply, moved as Transferable[]);
};
