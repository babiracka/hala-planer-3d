import { arena } from './arena';
import type { LandmarkId, Model, ModelReply, ModelRequest } from './model';
import { olympic } from './olympic';
import { skyTower } from './skyTower';
import { station } from './station';

/** Builds the models off the main thread; the browser fetches this code when the player first gets near one */
const MODELS: Record<LandmarkId, (far: boolean) => Model> = { skyTower, station, arena, olympic };

self.onmessage = (e: MessageEvent<ModelRequest>) => {
  const { id, far } = e.data;
  const t0 = performance.now();
  const model = MODELS[id](far);
  const { pos, nor, col, glo, index } = model.near;
  (self as unknown as Worker).postMessage({ id, far, model, ms: performance.now() - t0 } satisfies ModelReply, [pos.buffer, nor.buffer, col.buffer, glo.buffer, index.buffer] as Transferable[]);
};
