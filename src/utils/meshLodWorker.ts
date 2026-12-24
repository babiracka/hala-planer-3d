import { MeshoptSimplifier } from 'meshoptimizer';

export interface LodRequest {
  id: number;
  position: Float32Array;
  /** The way the surface faces: what a shiny panel shows far more than its shape */
  normal: Float32Array;
  index: Uint32Array;
  /** Allowed distance from the full shape (m), one per level */
  errors: number[];
}

export interface LodReply {
  id: number;
  /** Shorter index lists over the same vertices, one per level */
  levels: Uint32Array[];
}

/** Lower and the panels look dented, higher and little gets simpler */
const NORMAL_WEIGHTS = [0.4, 0.4, 0.4];

self.onmessage = async (e: MessageEvent<LodRequest>) => {
  const { id, position, normal, index, errors } = e.data;
  await MeshoptSimplifier.ready;
  // Each level starts from the full shape, so that errors do not add up
  const levels = errors.map((m) => MeshoptSimplifier.simplifyWithAttributes(
    index, position, 3, normal, 3, NORMAL_WEIGHTS, null, 0, m, ['ErrorAbsolute', 'Prune'],
  )[0]);
  const reply: LodReply = { id, levels };
  self.postMessage(reply, { transfer: levels.map((l) => l.buffer as ArrayBuffer) });
};
