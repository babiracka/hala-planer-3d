import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import '../utils/skyMaterialPatch';
import { CameraMode, HALL } from '../types';
import { SKY_H, SKY_W } from '../utils/atmosphere';
import { BRIGHT_STARS, GALACTIC_CENTER, GALACTIC_EAST, GALACTIC_POLE, raDecToVec, starColor } from '../utils/celestial';
import { CloudRenderer } from '../utils/cloudRenderer';
import { ENV } from '../utils/envState';
import { fogEnd, useGraphics } from '../utils/graphicsSettings';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { SKY_UNIFORMS } from '../utils/skyUniforms';
import { SKY_TIERS, SkyLoadWatch, SkyTier, isSkyPinned, lowerTier, pickSkyTier } from '../utils/skyQuality';
import { useContextEpoch } from '../utils/useContextEpoch';
import { FULLSCREEN_VERTEX, MILKY_WAY_FRAGMENT, SKY_FRAGMENT, SKY_VERTEX, STAR_FRAGMENT, STAR_VERTEX } from '../utils/skyShaders';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * The one sky used in every mode (normal, Ray Tracing, mirrors, floor reflection, reflection cube):
 * scattered sunlight from a table, volumetric clouds from CloudRenderer's map, sun, Moon and stars.
 * Drawn after the opaque scene, so covered pixels cost nothing.
 */

/** Deterministic pseudo-random sequence: every player sees the same star field */
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStarGeometry(count: number): THREE.BufferGeometry {
  const rnd = mulberry(20240611);
  const total = count + BRIGHT_STARS.length;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const flux = new Float32Array(total);
  const put = (i: number, p: readonly number[], mag: number, bv: number) => {
    pos.set(p, i * 3);
    col.set(starColor(bv), i * 3);
    // Compressed magnitude scale: real flux ratios would leave only a handful of stars visible
    flux[i] = 1.9 * 10 ** (-0.2 * (mag - 0.5));
  };
  BRIGHT_STARS.forEach(([ra, dec, mag, bv], i) => put(i, raDecToVec(ra * 15, dec), mag, bv));
  for (let i = BRIGHT_STARS.length; i < total; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    // Fainter stars crowd towards the galactic plane
    for (let tries = 0; tries < 6; tries++) {
      z = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      x = r * Math.cos(a);
      y = r * Math.sin(a);
      const b = x * GALACTIC_POLE[0] + y * GALACTIC_POLE[1] + z * GALACTIC_POLE[2];
      if (rnd() < 0.35 + 0.65 * Math.exp(-(b * b) / 0.09)) break;
    }
    // Star counts grow ~3x per magnitude
    const mag = 5.9 + Math.log(0.004 + 0.996 * rnd()) / 1.15;
    put(i, [x, y, z], Math.max(2.6, mag), rnd() ** 1.4 * 1.9 - 0.25);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aFlux', new THREE.BufferAttribute(flux, 1));
  return g;
}

/** Its shader takes most of a second to build, so that goes on off the main thread first. Call until it gives the picture */
function startMilkyWay(gl: THREE.WebGLRenderer, size: number): { bake: () => THREE.WebGLRenderTarget | null; cancel: () => void } {
  const rt = new THREE.WebGLRenderTarget(size, size / 2, { depthBuffer: false });
  rt.texture.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader: MILKY_WAY_FRAGMENT, depthTest: false, depthWrite: false });
  const quad = new FullScreenQuad(mat);
  const into = (draw: () => void) => {
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(rt);
    draw();
    gl.setRenderTarget(prev);
  };
  into(() => gl.compile(new THREE.Mesh(new THREE.BufferGeometry(), mat), new THREE.Camera()));
  const program = (gl.properties.get(mat) as { currentProgram?: { isReady: () => boolean } }).currentProgram;
  const clean = () => {
    mat.dispose();
    quad.dispose();
  };
  return {
    bake: () => {
      if (program && !program.isReady()) return null;
      into(() => quad.render(gl));
      clean();
      return rt;
    },
    cancel: () => {
      clean();
      rt.dispose();
    },
  };
}

const toHalf = THREE.DataUtils.toHalfFloat;
function writeTable(tex: THREE.DataTexture, src: Float32Array): void {
  const data = tex.image.data as unknown as Uint16Array;
  for (let i = 0, n = SKY_W * SKY_H; i < n; i++) {
    data[i * 4] = toHalf(src[i * 3]);
    data[i * 4 + 1] = toHalf(src[i * 3 + 1]);
    data[i * 4 + 2] = toHalf(src[i * 3 + 2]);
  }
  tex.needsUpdate = true;
}

const _fwd = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Matrix3();

/**
 * How fast the clouds need refreshing from this camera. 0: the sky is out of view (still redrawn after a
 * big change, for the shadows and reflections); negative: nothing outdoors is in view at all
 */
function skyPace(camera: THREE.Camera, cameraMode: CameraMode): number {
  if (cameraMode === '2d') return 0;
  camera.getWorldDirection(_fwd);
  const p = camera.position;
  const inHall = p.x > 0 && p.x < HALL.LENGTH && p.z > 0 && p.z < HALL.WIDTH && p.y < HALL.HEIGHT;
  // Indoors the sky shows only through the gate and windows in the x = 0 wall
  if (inHall) return _fwd.x > 0.45 ? -1 : 0.3;
  const persp = camera as THREE.PerspectiveCamera;
  if (persp.isPerspectiveCamera) {
    // Highest elevation reached by the picture's corners
    const t = Math.tan((persp.fov * Math.PI) / 360);
    const diag = Math.atan(t * Math.hypot(1, persp.aspect));
    if (Math.asin(_fwd.y) + diag < 0) return 0;
  }
  return 1;
}

interface SkyDomeProps {
  cameraMode: CameraMode;
  rayTracing: boolean;
  /** Reports the tier, so the reflection cube can follow it */
  onTier: (tier: SkyTier) => void;
}

export const SkyDome: React.FC<SkyDomeProps> = ({ cameraMode, rayTracing, onTier }) => {
  const gl = useThree((s) => s.gl);
  const domeRef = useRef<THREE.Mesh>(null);
  const starsRef = useRef<THREE.Points>(null);
  const { sky, view } = useGraphics();
  const [tier, setTier] = useState<SkyTier>(() => pickSkyTier(gl));
  const config = SKY_TIERS[tier];
  const watch = useMemo(() => (isSkyPinned() ? null : new SkyLoadWatch()), [sky]);
  const tierBefore = useRef(tier);
  useEffect(() => setTier(pickSkyTier(gl)), [gl, sky]);
  const shortView = view === 'short' && cameraMode === 'walkthrough';
  const contextEpoch = useContextEpoch(gl);
  useEffect(() => onTier(tier), [tier, onTier]);
  // The on-demand sun shadow map comes back empty too: everything would stay in shade until something moves
  useEffect(() => {
    if (contextEpoch > 0) requestShadowMapUpdate(3);
  }, [contextEpoch]);

  const cloudsRef = useRef<CloudRenderer | null>(null);
  useEffect(() => {
    const clouds = new CloudRenderer(gl, config);
    cloudsRef.current = clouds;
    return () => {
      cloudsRef.current = null;
      SKY_UNIFORMS.uCloudOn.value = 0;
      clouds.dispose();
    };
    // A restored context has lost the noise volume and every snapshot
  }, [gl, config, contextEpoch]);

  const domeMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: SKY_UNIFORMS,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    []
  );
  const starMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERTEX,
        fragmentShader: STAR_FRAGMENT,
        uniforms: SKY_UNIFORMS,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    []
  );
  const starGeometry = useMemo(() => buildStarGeometry(config.stars), [config.stars]);
  useEffect(() => () => starGeometry.dispose(), [starGeometry]);
  useEffect(
    () => () => {
      domeMaterial.dispose();
      starMaterial.dispose();
    },
    [domeMaterial, starMaterial]
  );

  // The Milky Way is baked on the first night of the session (and again after a lost context)
  const lastVersion = useRef(-1);
  const milkyRef = useRef<THREE.WebGLRenderTarget | null>(null);
  const milkyJob = useRef<ReturnType<typeof startMilkyWay> | null>(null);
  useEffect(
    () => () => {
      milkyRef.current?.dispose();
      milkyRef.current = null;
      milkyJob.current?.cancel();
      milkyJob.current = null;
      lastVersion.current = -1;
    },
    [contextEpoch]
  );

  // The haze over the horizon goes with the fog
  useEffect(() => { lastVersion.current = -1; }, [shortView]);

  const lastFlash = useRef(0);

  useFrame(({ camera, clock }, dt) => {
    const u = SKY_UNIFORMS;
    const show2D = cameraMode === '2d';
    if (domeRef.current) domeRef.current.visible = !show2D;
    if (starsRef.current) starsRef.current.visible = !show2D && ENV.palette.stars > 0.01 && ENV.palette.fogGrey < 0.97;

    const verdict = watch?.tick(dt, gl.getPixelRatio(), rayTracing);
    if (verdict === 'lower') {
      tierBefore.current = tier;
      setTier(lowerTier(tier) ?? tier);
    } else if (verdict === 'restore') setTier(tierBefore.current);

    // --- clouds ---
    const clouds = cloudsRef.current;
    if (clouds) {
      const pos = camera.position;
      clouds.update(dt, { keyDir: ENV.keyDir, look: ENV.air, cameraX: pos.x, cameraZ: pos.z, pace: skyPace(camera, cameraMode) });
      u.uCloudOn.value = clouds.ready ? 1 : 0;
      u.uCloudA.value = clouds.a.target.texture;
      u.uCloudB.value = clouds.b.target.texture;
      u.uCloudMix.value = clouds.mix;
      u.uCloudMid.value = ENV.air.base + ENV.air.thickness * 0.3;
      u.uCloudShift.value.set(
        clouds.offset.x - clouds.a.offset.x,
        clouds.offset.y - clouds.a.offset.y,
        clouds.offset.x - clouds.b.offset.x,
        clouds.offset.y - clouds.b.offset.y
      );
    }

    // --- per-frame values ---
    u.uTime.value = clock.elapsedTime % 1000;
    u.uPixelRatio.value = gl.getPixelRatio();
    // Horizon parallax: the layers sit at fixed world distances, so they need the camera's ground position
    u.uParallax.value = show2D ? 0 : 1;
    u.uCamXZ.value.set(camera.position.x, camera.position.z);
    if (ENV.flash > 0 && lastFlash.current === 0) {
      // Each lightning strike lights another part of the sky
      const a = Math.random() * Math.PI * 2;
      u.uFlashDir.value.set(Math.cos(a), 0.12 + Math.random() * 0.5, Math.sin(a)).normalize();
    }
    lastFlash.current = ENV.flash;
    u.uFlash.value = ENV.flash;

    const milky = milkyJob.current?.bake();
    if (milky) {
      milkyJob.current = null;
      milkyRef.current = milky;
      u.uMilky.value = milky.texture;
    }

    // --- sun, Moon and palette (~10 Hz while anything moves) ---
    if (lastVersion.current === ENV.paletteVersion) return;
    lastVersion.current = ENV.paletteVersion;
    const p = ENV.palette;
    writeTable(u.uSkyBase.value, ENV.sky.table.base);
    writeTable(u.uSkyMie.value, ENV.sky.table.mie);
    u.uSunDir.value.fromArray(ENV.sunDir);
    u.uKeyDir.value.fromArray(ENV.keyDir);
    u.uSunDisc.value.fromArray(p.sunDisc);
    u.uNightSky.value.fromArray(p.nightSky);
    u.uOvercast.value.fromArray(p.overcast);
    u.uOvercastMix.value = Math.min(1, ENV.air.cloudCover ** 2 * 0.95);
    u.uCloudKey.value.fromArray(p.cloudKey).multiplyScalar(Math.max(0.1, 1 - ENV.air.cloudCover * 0.75));
    u.uCloudAmbient.value.fromArray(p.cloudAmbient);
    u.uHazeHeight.value = 0.022 * (480 / Math.max(60, fogEnd(ENV.air.fogFar, shortView))) ** 2.1;
    u.uNight.value = 1 - p.daylight;
    u.uGroundColor.value.fromArray(p.fillDown).multiplyScalar(0.45);

    const [ex, ey, ez] = ENV.starBasis;
    u.uStarBasis.value.set(ex[0], ey[0], ez[0], ex[1], ey[1], ez[1], ex[2], ey[2], ez[2]);
    // world -> equatorial (transpose) -> galactic
    _col.set(...GALACTIC_CENTER, ...GALACTIC_EAST, ...GALACTIC_POLE);
    u.uToGalactic.value.copy(u.uStarBasis.value).transpose().premultiply(_col);
    u.uStars.value = p.stars * (1 - ENV.air.cloudCover * 0.6);
    if (p.stars > 0.01 && !milkyRef.current) milkyJob.current ??= startMilkyWay(gl, config.tier === 'high' ? 1024 : 512);

    u.uMoonDir.value.fromArray(ENV.moonDir);
    // Lunar north points roughly to the celestial pole
    u.uMoonUp.value.copy(_v.fromArray(ez));
    const up = THREE.MathUtils.smoothstep(ENV.moonDir[1], -0.03, 0.03);
    u.uMoonDisc.value = up * THREE.MathUtils.lerp(1.05, 0.22, p.daylight);
    u.uMoonGlow.value = up * p.moonlight;
  });

  return (
    <>
      <mesh ref={domeRef} material={domeMaterial} frustumCulled={false} renderOrder={1000}>
        <sphereGeometry args={[100, 32, 16]} />
      </mesh>
      <points ref={starsRef} geometry={starGeometry} material={starMaterial} frustumCulled={false} renderOrder={-1000} />
    </>
  );
};
