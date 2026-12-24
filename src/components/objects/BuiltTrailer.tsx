import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { CarLightSpec } from '../../utils/carLights';
import { mergePlainParts, PlainPart } from '../../utils/carBatch';
import { trailerLights } from '../../utils/carLights';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { TRAILERS } from '../../utils/trailerTypes';

/** The trailers without a model of their own: a frame, a deck and what stands around it, out of boxes */

const BOX = new THREE.BoxGeometry(1, 1, 1);
const TYRE = new THREE.CylinderGeometry(0.31, 0.31, 0.2, 20).rotateZ(Math.PI / 2);
const RIM = new THREE.CylinderGeometry(0.18, 0.18, 0.21, 12).rotateZ(Math.PI / 2);
const std = (name: string, color: string, roughness: number, metalness = 0): THREE.MeshStandardMaterial =>
  Object.assign(new THREE.MeshStandardMaterial({ color, roughness, metalness }), { name });
const ZINC = std('zinc', '#9aa2a9', 0.45, 0.7);
const WOOD = std('plywood', '#6b4f35', 0.85);
const RUBBER = std('rubber', '#1b1c1e', 0.9);
const SHELL = std('shell', '#e7e5df', 0.55);
const STRIPE = std('stripe', '#ea580c', 0.6);
const LENS = std('lens_red', '#991b1b', 0.3);

type Part = [mat: THREE.MeshStandardMaterial, x: number, y: number, z: number, w: number, h: number, l: number];
const placed = ([material, x, y, z, w, h, l]: Part): PlainPart => ({ geometry: BOX.clone().scale(w, h, l).translate(x, y, z), material });

const UNDRAWN = new THREE.Layers();
UNDRAWN.disableAll();

const SIDE_H = 0.42;
const BOX_H = 2.25;

export const BuiltTrailer: React.FC<{ type: number }> = ({ type }) => {
  const ref = useRef<THREE.Group>(null);
  const { w, l, drawbar, profile, closed } = TRAILERS[type];
  const deck = profile[0][1];
  const { body, rims, lenses } = useMemo(() => {
    const [hw, hl] = [w / 2, l / 2];
    const h = closed ? BOX_H : SIDE_H;
    const wall = closed ? SHELL : ZINC;
    const bar = drawbar - hl;
    const both = (part: Part): Part[] => [part, [part[0], -part[1], ...part.slice(2)] as Part];
    const boxes: Part[] = [
      [WOOD, 0, deck - 0.03, 0, w - 0.02, 0.06, l],
      ...both([ZINC, hw - 0.25, deck - 0.13, 0, 0.08, 0.14, l]),
      [ZINC, 0, deck - 0.14, hl + bar / 2 - 0.15, 0.1, 0.1, bar + 0.3],
      [RUBBER, 0, deck - 0.1, drawbar - 0.06, 0.12, 0.12, 0.24],
      ...both([wall, hw - 0.02, deck + h / 2, 0, 0.04, h, l]),
      [wall, 0, deck + h / 2, hl - 0.02, w, h, 0.04],
      // The box is left open at the back, its doors folded along the sides
      ...(closed ? [
        [SHELL, 0, deck + h, 0, w, 0.05, l],
        ...both([SHELL, hw + 0.03, deck + h / 2, -hl + 0.55, 0.04, h - 0.1, 1.05]),
        ...both([STRIPE, hw + 0.005, deck + 1.2, 0.5, 0.01, 0.35, l - 1.2]),
      ] as Part[] : [[ZINC, 0, deck + 0.13, -hl + 0.02, w, 0.26, 0.04]] as Part[]),
      [ZINC, 0, deck - 0.16, -hl - 0.02, w, 0.14, 0.05],
      ...both([LENS, hw - 0.2, deck - 0.16, -hl - 0.055, 0.26, 0.09, 0.03]),
    ];
    const axles = l > 4 ? [-0.36, 0.36] : [0];
    const wheels = (geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): PlainPart[] =>
      axles.flatMap((z) => [-1, 1].map((s) => ({ geometry: geometry.clone().translate(s * (w / 2 - 0.13), 0.31, z * 0.95), material })));
    return {
      body: mergePlainParts([...boxes.map(placed), ...wheels(TYRE, RUBBER)]),
      rims: mergePlainParts(wheels(RIM, ZINC)),
      lenses: boxes.filter(([mat]) => mat === LENS).map(placed),
    };
  }, [w, l, drawbar, deck, closed]);

  useLayoutEffect(() => {
    const spec: CarLightSpec = { tail: [[0.2, 1.4, 0.2, 0.7, -l / 2 - 0.12, -l / 2]], material: /lens_red/ };
    const model = ref.current;
    Object.assign(trailerLights, { model, spec, back: l / 2 });
    requestShadowMapUpdate(2);
    return () => { if (trailerLights.model === model) trailerLights.model = null; };
  }, [l]);

  return (
    <group ref={ref}>
      <mesh {...body} castShadow receiveShadow />
      <mesh {...rims} />
      {/* The tail lights look for their lenses by the material; they are drawn with the rest */}
      {lenses.map((lens, i) => <mesh key={i} {...lens} layers={UNDRAWN} />)}
    </group>
  );
};
