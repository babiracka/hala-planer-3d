/**
 * Minimap picture: the ground seen from a camera hanging behind the player and tilted forward, with buildings
 * standing up from it. Plain 2D canvas: the cached ground tiles are copied heading-up into a flat buffer, the
 * buffer is laid down strip by strip, and only the buildings near the player are projected point by point.
 */
import { soughtCar } from '../economy/orders';
import { STATIONS } from '../fuel/stations';
import { gpsLabel, turnDistance, type Guidance } from '../gps/navigation';
import { drawChameleonMini } from '../chameleon/draw';
import { drawPin, drawRoute, drawTurn } from '../gps/draw';
import { getMapPlaces, queryMapBuildings, type MapBuilding, type MapRect } from './mapLayers';
import { drawArrow, drawCar, drawLastCar, drawLastCarPin, drawNorth, drawPlace, type MapMarker, type MapPlayer } from './mapMarkers';
import { drawMapGround, MAP_COLORS, trimMapTiles } from './mapRaster';
import { shade } from './mapTint';

/** Room around the frame for the markers that sit on it (CSS px) */
export const MINIMAP_MARGIN = 10;

const PITCH = (50 * Math.PI) / 180;
const SIN = Math.sin(PITCH);
const COS = Math.cos(PITCH);
const TAN_HALF_FOV = Math.tan((20 * Math.PI) / 180);
/** How far down the frame the player stands */
const PLAYER_AT = 0.72;

/** Ground distance ahead of the camera seen at height `y` of the frame (0 top .. 1 bottom), for camera height 1 */
function groundAt(y: number): number {
  const k = (1 - 2 * y) * TAN_HALF_FOV;
  return (COS + k * SIN) / (SIN - k * COS);
}
const NEAR = groundAt(1);
const FAR = groundAt(0);
const BACK = groundAt(PLAYER_AT);
const FAR_DEPTH = FAR * COS + SIN;

const ALPHA = 0.88;
/** Tallest a building may be drawn, as a share of the camera height (towers must not reach the lens) */
const MAX_RISE = 0.4;
const MAX_BUILDINGS = 350;

const WALL_SHADES: Record<NonNullable<MapBuilding['style']> | 'building', { roof: string; walls: string[] }> = {
  building: { roof: '#737d8c', walls: ['#4d5665', '#5a6474', '#434b59', '#525b6b'] },
  home: { roof: '#66625f', walls: ['#a8764a', '#c08c5c', '#94663f', '#b38052'] },
  special: { roof: '#8f9fc0', walls: ['#5f7094', '#6f80a5', '#536285', '#66769a'] },
};
/** Brightness of the four wall sides of a building coloured like its roof */
const WALL_SIDES = [0.6, 0.72, 0.5, 0.66];

/** The middle of every building seen so far: they never move */
const middles = new WeakMap<MapBuilding, readonly [number, number]>();
function middleOf(b: MapBuilding): readonly [number, number] {
  let at = middles.get(b);
  if (!at) {
    let x = 0;
    let z = 0;
    for (const p of b.pts) { x += p[0]; z += p[1]; }
    middles.set(b, (at = [x / b.pts.length, z / b.pts.length]));
  }
  return at;
}

export interface MinimapFrame {
  gps: Guidance | null;
  player: MapPlayer;
  cars: readonly MapMarker[];
  lastCar: MapMarker | null;
  onFoot: boolean;
  players: readonly MapMarker[];
  /** Camera height (m): the zoom */
  height: number;
}

export class MinimapRenderer {
  private flat = document.createElement('canvas');

  draw(canvas: HTMLCanvasElement, w: number, h: number, dpr: number, frame: MinimapFrame): void {
    const M = MINIMAP_MARGIN;
    const cw = Math.round((w + 2 * M) * dpr);
    const ch = Math.round((h + 2 * M) * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d')!;
    const { player: me, height: H } = frame;
    const focal = h / 2 / TAN_HALF_FOV;

    // Heading-up axes on the ground: forward = where the camera looks, right = clockwise from it seen from above
    const fx = me.viewX;
    const fz = me.viewZ;
    const rx = -fz;
    const rz = fx;

    // 1. Ground, straight down, heading up. The buffer's size does not depend on the zoom
    const ppm = (focal * dpr) / (H * (NEAR * COS + SIN));
    const halfU = ((w / 2) * FAR_DEPTH * H) / focal;
    const flat = this.flat;
    const fw = Math.ceil(2 * halfU * ppm);
    const fh = Math.ceil((FAR - NEAR) * H * ppm);
    if (Math.abs(flat.width - fw) > 1 || Math.abs(flat.height - fh) > 1) {
      flat.width = fw;
      flat.height = fh;
    }
    const fctx = flat.getContext('2d')!;
    // Picture axes are (E, S) = (-z, x)
    fctx.setTransform(
      -ppm * rz, ppm * fz,
      ppm * rx, -ppm * fx,
      fw / 2 - ppm * (me.x * rx + me.z * rz),
      ppm * (FAR - BACK) * H + ppm * (me.x * fx + me.z * fz)
    );
    const view: MapRect = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const u of [-halfU, halfU]) {
      for (const v of [(NEAR - BACK) * H, (FAR - BACK) * H]) {
        const x = me.x + u * rx + v * fx;
        const z = me.z + u * rz + v * fz;
        view.x0 = Math.min(view.x0, x);
        view.x1 = Math.max(view.x1, x);
        view.z0 = Math.min(view.z0, z);
        view.z1 = Math.max(view.z1, z);
      }
    }
    fctx.imageSmoothingQuality = 'medium';
    drawMapGround(fctx, view, 1.25 / ppm, 4);
    trimMapTiles(140);
    const gps = frame.gps;
    if (gps) drawRoute(fctx, me, gps, ppm / dpr, 160);

    // 2. Lay it down inside the frame
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.setTransform(dpr, 0, 0, dpr, M * dpr, M * dpr);
    ctx.save();
    const frameShape = new Path2D();
    frameShape.roundRect(0, 0, w, h, h * 0.13);
    ctx.clip(frameShape);
    const step = 2 / dpr;
    for (let y = 0; y < h; y += step) {
      const top = groundAt(y / h);
      const bottom = groundAt(Math.min(1, (y + step) / h));
      const depth = (((top + bottom) / 2) * COS + SIN) * H;
      const srcHalf = ((w / 2) * depth * ppm) / focal;
      const sy = (FAR - top) * H * ppm;
      ctx.drawImage(flat, fw / 2 - srcHalf, sy, 2 * srcHalf, Math.max(1, (top - bottom) * H * ppm), 0, y, w, step + 0.5);
    }

    // 3. Buildings
    const out = { x: 0, y: 0, depth: 0 };
    const project = (x: number, z: number, up: number) => {
      const dx = x - me.x;
      const dz = z - me.z;
      const u = dx * rx + dz * rz;
      const v = dx * fx + dz * fz + BACK * H;
      const depth = v * COS + (H - up) * SIN;
      const k = focal / Math.max(depth, H * 0.05);
      out.x = w / 2 + u * k;
      out.y = h / 2 - (v * SIN - (H - up) * COS) * k;
      out.depth = depth;
      return out;
    };
    this.buildings(ctx, view, 1 / ppm, H, project);

    // Slightly see-through, like glass over the game
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = `rgba(0, 0, 0, ${ALPHA})`;
    ctx.fillRect(-1, -1, w + 2, h + 2);
    ctx.globalCompositeOperation = 'source-over';

    // 4. Cars around us, clipped by the frame
    const angleOf = (mx: number, mz: number) => Math.atan2(mx * rx + mz * rz, mx * fx + mz * fz);
    for (const c of frame.cars) {
      const p = project(c.x, c.z, 0);
      if (p.depth <= H * 0.1 || p.x < -10 || p.x > w + 10 || p.y < -10 || p.y > h + 10) continue;
      drawCar(ctx, p.x, p.y, Math.max(8, (4.4 * focal) / p.depth), angleOf(c.fx, c.fz), c.color);
    }
    ctx.restore();

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.stroke(frameShape);

    // 5. Markers that slide along the frame when their target is out of view
    const px = w / 2;
    const py = h * PLAYER_AT;
    const toEdge = (dx: number, dz: number): [number, number] => {
      const u = dx * rx + dz * rz;
      const v = -(dx * fx + dz * fz) * SIN;
      const t = Math.min(
        u ? (u > 0 ? w - px : -px) / u : Infinity,
        v ? (v > 0 ? h - py : -py) / v : Infinity
      );
      return Number.isFinite(t) ? [px + u * t, py + v * t] : [px, 0];
    };
    const locate = (x: number, z: number): { x: number; y: number; inside: boolean } => {
      const p = project(x, z, 0);
      if (p.depth > H * 0.1 && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) return { x: p.x, y: p.y, inside: true };
      const [ex, ey] = toEdge(x - me.x, z - me.z);
      return { x: ex, y: ey, inside: false };
    };
    for (const place of getMapPlaces()) {
      const at = locate(place.x, place.z);
      if (at.inside || (place.pinned && !gps)) drawPlace(ctx, at.x, at.y, 7, place.icon);
    }
    for (const s of STATIONS) {
      if (Math.abs(s.x - me.x) > 2500 || Math.abs(s.z - me.z) > 2500) continue;
      const at = locate(s.x, s.z);
      if (at.inside) drawPlace(ctx, at.x, at.y, 6.5, 'fuel');
    }
    if (frame.lastCar) {
      const at = locate(frame.lastCar.x, frame.lastCar.z);
      if (at.inside) drawLastCarPin(ctx, at.x, at.y, 7);
      // On foot it also shows the way back to the car
      else if (frame.onFoot && !gps) drawLastCar(ctx, at.x, at.y, 7);
    }
    drawChameleonMini(ctx, locate);
    const [nx, ny] = toEdge(-1, 0);
    drawNorth(ctx, nx, ny, 6);
    for (const p of frame.players) {
      const at = locate(p.x, p.z);
      drawArrow(ctx, at.x, at.y, at.inside ? 7 : 6, angleOf(p.fx, p.fz), p.color);
    }
    if (gps && !gps.arrived) {
      const pin = locate(gps.goal.x, gps.goal.z);
      if (pin.inside) drawPin(ctx, pin.x, pin.y, 7);
    }
    const sought = soughtCar();
    if (sought) {
      const at = locate(sought.x, sought.z);
      if (at.inside) drawPin(ctx, at.x, at.y, 8);
    }
    drawArrow(ctx, px, py, 8.5, angleOf(me.fx, me.fz));
    if (gps) this.guide(ctx, gps, w > 200, angleOf(gps.ahead.x - me.x, gps.ahead.z - me.z));
  }

  /** The next turn, and under it how far it is to the goal; without a turn an arrow along the way */
  private guide(ctx: CanvasRenderingContext2D, gps: Guidance, wide: boolean, bearing: number): void {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const pill = (y: number, width: number, height: number) => {
      ctx.fillStyle = '#281328';
      ctx.beginPath();
      ctx.roundRect(4, y, width, height, Math.min(10, height / 2));
      ctx.fill();
    };
    const [turn, then] = gps.turns;
    const label = gpsLabel(gps, true);
    if (turn) {
      const [size, height] = wide ? [22, 28] : [16, 20];
      const text = turn.kind === 'back' && !turn.at ? 'Zawróć' : turnDistance(turn.at);
      const soon = wide && then && then.at - turn.at < 120;
      ctx.font = `bold ${wide ? 14 : 11}px Barlow, sans-serif`;
      const width = ctx.measureText(text).width;
      pill(4, size + width + 17 + (soon ? 20 : 0), height);
      drawTurn(ctx, turn, 9 + size / 2, 4 + height / 2, size);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, 14 + size, 4.5 + height / 2);
      if (soon) {
        ctx.globalAlpha = 0.7;
        drawTurn(ctx, then, 28 + size + width, 4 + height / 2, 15);
        ctx.globalAlpha = 1;
      }
      ctx.font = 'bold 10px Barlow, sans-serif';
      pill(height + 7, ctx.measureText(label).width + 12, 16);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, 10, height + 15.5);
    } else {
      ctx.font = 'bold 11px Barlow, sans-serif';
      pill(4, ctx.measureText(label).width + (gps.arrived ? 12 : 30), 20);
      if (!gps.arrived) drawArrow(ctx, 14, 14, 8, bearing, '#b51b8b');
      ctx.fillStyle = '#fff';
      ctx.fillText(label, gps.arrived ? 10 : 27, 14);
    }
    ctx.restore();
  }

  private buildings(
    ctx: CanvasRenderingContext2D,
    view: MapRect,
    mpp: number,
    H: number,
    project: (x: number, z: number, up: number) => { x: number; y: number; depth: number }
  ): void {
    const seen: Array<{ b: MapBuilding; depth: number }> = queryMapBuildings(view, mpp).map((b) => {
      const [cx, cz] = middleOf(b);
      return { b, depth: project(cx, cz, 0).depth };
    });
    seen.sort((a, b) => a.depth - b.depth);
    seen.length = Math.min(seen.length, MAX_BUILDINGS);
    for (let i = seen.length - 1; i >= 0; i--) {
      const { b } = seen[i];
      const look = b.color && !b.style
        ? { roof: b.color, walls: WALL_SIDES.map((k) => shade(b.color!, k)) }
        : WALL_SHADES[b.style ?? 'building'];
      const up = Math.min(b.height, H * MAX_RISE);
      const n = b.pts.length;
      const base: number[] = [];
      const top: number[] = [];
      let roofArea = 0;
      for (const [x, z] of b.pts) {
        let p = project(x, z, 0);
        base.push(p.x, p.y);
        p = project(x, z, up);
        top.push(p.x, p.y);
      }
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        roofArea += top[2 * j] * top[2 * k + 1] - top[2 * k] * top[2 * j + 1];
      }
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        const ax = top[2 * j];
        const ay = top[2 * j + 1];
        const bx = top[2 * k];
        const by = top[2 * k + 1];
        // A wall faces us when its foot lies on the other side of the eaves than the roof does
        const side = (bx - ax) * (base[2 * j + 1] - ay) - (by - ay) * (base[2 * j] - ax);
        if (side * roofArea >= 0) continue;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(base[2 * k], base[2 * k + 1]);
        ctx.lineTo(base[2 * j], base[2 * j + 1]);
        ctx.closePath();
        const dir = Math.atan2(b.pts[k][1] - b.pts[j][1], b.pts[k][0] - b.pts[j][0]);
        ctx.fillStyle = look.walls[(Math.round(dir / (Math.PI / 2)) + 4) % 4];
        ctx.fill();
      }
      ctx.beginPath();
      for (let j = 0; j < n; j++) {
        if (j) ctx.lineTo(top[2 * j], top[2 * j + 1]);
        else ctx.moveTo(top[0], top[1]);
      }
      ctx.closePath();
      ctx.fillStyle = look.roof;
      ctx.fill();
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = MAP_COLORS.building;
      ctx.stroke();
    }
  }
}
