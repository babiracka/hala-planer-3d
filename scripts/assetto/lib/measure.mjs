/** Places on the finished model that the game's tables ask for. Car space, metres */
import * as THREE from 'three';

const r3 = (v) => Math.round(v * 1000) / 1000;
const box = () => new THREE.Box3();

function* points(meshes) {
  for (const m of meshes) {
    const { pos } = m.geometry;
    for (let i = 0; i < pos.length; i += 3) yield [pos[i], pos[i + 1], pos[i + 2]];
  }
}

/** The four road wheels in the game's order (bit 0 = left, bit 1 = front), found the way wheelRig.ts does it */
export function measureWheels(tyres, rims) {
  const boxes = [0, 1, 2, 3].map(box);
  const v = new THREE.Vector3();
  for (const p of points(tyres)) if (p[1] <= 0.95) boxes[(p[0] >= 0 ? 1 : 0) + (p[2] >= 0 ? 2 : 0)].expandByPoint(v.fromArray(p));
  if (boxes.some((b) => b.isEmpty())) return null;
  const wheels = boxes.map((b) => {
    const [c, s] = [b.getCenter(new THREE.Vector3()), b.getSize(new THREE.Vector3())];
    return { srodek: c.toArray().map(r3), promien: r3(s.y / 2), szerokosc: r3(s.x), dol: r3(b.min.y), ok: s.y > 0.3 && s.y < 1.1 && s.z > 0.3 && s.z < 1.1 && b.min.y <= 0.25 };
  });
  const front = wheels[3];
  let rim = 0;
  for (const [x, y, z] of points(rims)) {
    const d = Math.hypot(y - front.srodek[1], z - front.srodek[2]);
    if (x > 0 && d < front.promien) rim = Math.max(rim, d);
  }
  return {
    wheels,
    wheelbase: r3((wheels[2].srodek[2] + wheels[3].srodek[2] - wheels[0].srodek[2] - wheels[1].srodek[2]) / 2),
    tyre: { szerokoscM: front.szerokosc, promienM: front.promien, felgaM: rim > 0.12 ? rim : front.promien - 0.09 },
  };
}

/** Box of the lamps on the left side, a little bigger than they are; `single` = across the centre line */
function lampBox(meshes, test) {
  const b = box();
  const v = new THREE.Vector3();
  for (const p of points(meshes)) if (test(p)) b.expandByPoint(v.fromArray(p));
  if (b.isEmpty()) return undefined;
  b.expandByScalar(0.01);
  return [[b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z].map(r3)];
}

/** `top`: lamps above it (light bars, third brake lights of vans) are no head or tail lamps */
export function measureLamps(byCategory, top = Infinity) {
  const [white, red, frontGlass, rearGlass] = ['lampa_biala', 'lampa_czerwona', 'klosz_przod', 'klosz_tyl'].map(byCategory);
  const front = [...frontGlass, ...white].filter((m) => m.geometry.center[2] > 0);
  const rear = red.length ? red : rearGlass;
  return {
    head: lampBox(front, ([x, y, z]) => x > 0.15 && z > 0.5 && y < top),
    tail: lampBox(rear, ([x, y, z]) => x > 0.15 && z < -0.5 && y < top),
    stop: lampBox(red, ([x, , z]) => Math.abs(x) <= 0.15 && z < -0.3),
    reverse: lampBox(white, ([x, y, z]) => x > 0.05 && z < -0.5 && y < top),
  };
}

/** Rear ends of the pipes on both sides */
export function measureExhaust(meshes) {
  const pipes = meshes.filter((m) => /exhaust|scaric|muffler|tail_?pipe|wydech/i.test(`${m.node.name} ${m.material.name}`));
  const tips = [];
  for (const side of [1, -1]) {
    const own = [...points(pipes)].filter(([x]) => x * side > 0.02);
    const end = own.reduce((z, p) => Math.min(z, p[2]), Infinity);
    if (end > -1) continue;
    const b = box();
    for (const p of own) if (p[2] < end + 0.03) b.expandByPoint(new THREE.Vector3(...p));
    tips.push([...b.getCenter(new THREE.Vector3()).toArray().slice(0, 2), end].map(r3));
  }
  return tips;
}

export function measureSteering(meshes) {
  if (!meshes.length) return null;
  const b = box();
  for (const m of meshes) b.union(new THREE.Box3().setFromArray(m.geometry.pos));
  return b.getCenter(new THREE.Vector3()).toArray().map(r3);
}

/** How far the steering wheel leans away from upright (rad): the long axis of its side view */
export function measureTilt(meshes) {
  const all = [...points(meshes)];
  const [my, mz] = [1, 2].map((k) => all.reduce((s, p) => s + p[k], 0) / all.length);
  let [yy, zz, yz] = [0, 0, 0];
  for (const [, y, z] of all) { yy += (y - my) ** 2; zz += (z - mz) ** 2; yz += (y - my) * (z - mz); }
  return r3(Math.atan2(2 * yz, yy - zz) / 2);
}

/** Box round the left door mirror: what stands out beside the body in front of the driver, or null */
export function measureMirror(meshes, width, height) {
  const b = box();
  for (const p of points(meshes)) {
    if (p[0] > width / 2 + 0.015 && p[1] > height * 0.45 && p[1] < height * 0.85 && p[2] > 0 && p[2] < 1.9) b.expandByPoint(new THREE.Vector3(...p));
  }
  if (b.isEmpty()) return null;
  return [width / 2 - 0.09, b.max.x + 0.01, b.min.y - 0.04, b.max.y + 0.03, b.min.z - 0.03, b.max.z + 0.05].map(r3);
}

/** Width of the body itself: the mirrors stand out above the lower half of the car */
export function bodyWidth(meshes, height) {
  let half = 0;
  for (const [x, y] of points(meshes)) if (y < height * 0.52) half = Math.max(half, Math.abs(x));
  return half * 2;
}

const SPEED_NEEDLE = /(arrow|needle).*speed|speedo_needle|^gauge_speed|^speed$/i;
const RPM_NEEDLE = /(arrow|needle).*(rpm|tach)|tach\w*_needle|^gauge_(rpm|rev|tach)|^rpm$/i;

/**
 * Speedometer and rev counter: where the mod hangs their needles, which turn about their node's own Z axis.
 * Each is [x, y, z, lean (rad), radius], just in front of the needle and not yet moved to the middle of the car.
 */
export function measureDials(meshes, matrix) {
  const find = (name) => {
    let hit = null;
    for (const m of meshes) {
      const node = m.path.find((n) => name.test(n.name));
      if (!node || m.path.some((n) => /^COCKPIT_LR/i.test(n.name))) continue;
      hit ??= { node, meshes: [] };
      if (hit.node === node) hit.meshes.push(m);
    }
    if (!hit) return null;
    const world = matrix.clone().multiply(hit.node.world);
    const middle = new THREE.Vector3().setFromMatrixPosition(world);
    const ahead = new THREE.Vector3().setFromMatrixColumn(world, 2).normalize();
    if (ahead.z < 0) ahead.negate();
    let [front, reach] = [0, 0];
    for (const p of points(hit.meshes)) {
      const v = new THREE.Vector3(...p).sub(middle);
      const depth = v.dot(ahead);
      front = Math.min(front, depth);
      reach = Math.max(reach, v.addScaledVector(ahead, -depth).length());
    }
    middle.addScaledVector(ahead, front - 0.003);
    return { middle, lean: Math.asin(-ahead.y), reach };
  };
  const dials = { speed: find(SPEED_NEEDLE), rpm: find(RPM_NEEDLE) };
  const most = dials.speed && dials.rpm ? dials.speed.middle.distanceTo(dials.rpm.middle) / 2 - 0.001 : Infinity;
  const out = {};
  for (const [kind, d] of Object.entries(dials)) if (d) out[kind] = [...d.middle.toArray(), d.lean, Math.min(d.reach * 1.25, most)];
  return out;
}
