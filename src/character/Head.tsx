import React from 'react';
import * as THREE from 'three';
import { CHAR_GEO } from '../components/objects/characterParts';
import type { Look } from './look';
import { FIXED, type Outfit } from './outfit';

/** Everything above the collar. Space of the avatar's head group: the pivot is at the base of the neck, +Z = forward */

const BEHIND = Math.PI / 2;
/** The face looks out of the helmet through this angle (rad) */
const OPENING = 2;
const shell = (r: number, from: number, to: number): THREE.BufferGeometry =>
  new THREE.SphereGeometry(r, 24, 10, BEHIND + OPENING / 2, Math.PI * 2 - OPENING, Math.PI * from, Math.PI * (to - from));

const GEO = {
  hairTop: new THREE.SphereGeometry(0.144, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  hairLong: new THREE.CapsuleGeometry(0.118, 0.17, 8, 16),
  tail: new THREE.CapsuleGeometry(0.036, 0.16, 6, 12),
  ball: new THREE.SphereGeometry(0.15, 18, 14),
  moustache: new THREE.CapsuleGeometry(0.011, 0.055, 6, 10).rotateZ(Math.PI / 2),
  rim: new THREE.TorusGeometry(0.029, 0.0045, 6, 18),
  lens: new THREE.CylinderGeometry(0.031, 0.031, 0.008, 18).rotateX(Math.PI / 2),
  bridge: new THREE.BoxGeometry(0.034, 0.007, 0.006),
  temple: new THREE.BoxGeometry(0.006, 0.01, 0.15),
  beanie: new THREE.SphereGeometry(0.152, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  beanieCuff: new THREE.TorusGeometry(0.139, 0.021, 8, 22).rotateX(Math.PI / 2),
  helmetTop: new THREE.SphereGeometry(0.178, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.36),
  helmetSides: shell(0.178, 0.36, 0.72),
  helmetPadding: shell(0.158, 0.36, 0.7),
  visor: new THREE.SphereGeometry(0.184, 20, 4, BEHIND - OPENING / 2 - 0.1, OPENING + 0.2, Math.PI * 0.3, Math.PI * 0.09),
  brim: new THREE.CylinderGeometry(0.25, 0.25, 0.012, 28),
  crown: new THREE.CylinderGeometry(0.115, 0.146, 0.13, 22),
  band: new THREE.CylinderGeometry(0.146, 0.149, 0.03, 22),
};

const SIDES = [-1, 1];
const EYE_X = 0.044;

const Hair: React.FC<{ look: Look; m: THREE.Material }> = ({ look, m }) => {
  const style = look.hair;
  const covered = look.hat !== 1;
  if (style === 1) return null;
  if (style === 4) {
    return covered ? null : <mesh geometry={GEO.ball} material={m} position={[0, 0.17, -0.025]} scale={[0.16, 1, 0.98]} castShadow />;
  }
  return (
    <>
      <mesh geometry={CHAR_GEO.hairBack} material={m} position={[0, 0.125, -0.045]} scale={[1.04, 0.92, 0.96]} />
      {SIDES.map((s) => <mesh key={s} geometry={CHAR_GEO.hairSide} material={m} position={[s * 0.115, 0.135, 0.02]} />)}
      {/* Tipped back, off the forehead */}
      {!covered && <mesh geometry={GEO.hairTop} material={m} position={[0, 0.13, -0.008]} rotation={[-0.3, 0, 0]} scale={[1, 1.02, 1]} castShadow />}
      {style === 2 && <mesh geometry={GEO.hairLong} material={m} position={[0, 0.03, -0.085]} scale={[1.16, 1, 0.66]} castShadow />}
      {style === 3 && <mesh geometry={GEO.tail} material={m} position={[0, 0.06, -0.185]} rotation={[0.35, 0, 0]} castShadow />}
      {style === 5 && (
        <mesh
          geometry={GEO.ball} material={m} castShadow
          position={covered ? [0, 0.1, -0.06] : [0, 0.19, -0.065]} scale={covered ? [1.25, 0.65, 0.95] : [1.3, 1.15, 1.12]}
        />
      )}
    </>
  );
};

const Beard: React.FC<{ kind: number; m: THREE.Material }> = ({ kind, m }) => (
  <>
    {(kind === 1 || kind === 3) && <mesh geometry={GEO.moustache} material={m} position={[0, 0.074, 0.132]} />}
    {kind === 2 && <mesh geometry={CHAR_GEO.ear} material={m} position={[0, 0, 0.108]} scale={[0.95, 1.1, 0.8]} />}
    {kind === 3 && <mesh geometry={CHAR_GEO.chin} material={m} position={[0, 0.012, 0.055]} scale={[1.5, 0.98, 1.22]} />}
  </>
);

const Glasses: React.FC<{ dark: boolean }> = ({ dark }) => (
  <>
    {SIDES.map((s) => (
      <React.Fragment key={s}>
        <mesh geometry={dark ? GEO.lens : GEO.rim} material={FIXED.dark} position={[s * 0.047, 0.134, 0.139]} rotation={[0, s * 0.16, 0]} />
        <mesh geometry={GEO.temple} material={FIXED.dark} position={[s * 0.108, 0.142, 0.064]} rotation={[0, s * -0.4, 0]} />
      </React.Fragment>
    ))}
    <mesh geometry={GEO.bridge} material={FIXED.dark} position={[0, 0.142, 0.143]} />
  </>
);

const Hat: React.FC<{ kind: number; m: THREE.Material }> = ({ kind, m }) => {
  if (kind === 1) return null;
  if (kind === 3) {
    return (
      <>
        <mesh geometry={GEO.beanie} material={m} position={[0, 0.178, -0.01]} scale={[1, 0.92, 1.02]} castShadow />
        <mesh geometry={GEO.beanieCuff} material={m} position={[0, 0.187, -0.008]} castShadow />
        <mesh geometry={CHAR_GEO.hairSide} material={FIXED.white} position={[0, 0.332, -0.012]} scale={1.15} />
      </>
    );
  }
  if (kind === 4) {
    return (
      <group position={[0, 0.125, -0.008]}>
        <mesh geometry={GEO.helmetTop} material={m} castShadow />
        <mesh geometry={GEO.helmetSides} material={m} castShadow />
        <mesh geometry={GEO.helmetPadding} material={FIXED.dark} />
        <mesh geometry={GEO.visor} material={FIXED.dark} />
      </group>
    );
  }
  if (kind === 5) {
    return (
      <group position={[0, 0.2, -0.01]} rotation={[-0.06, 0, 0]}>
        <mesh geometry={GEO.brim} material={m} castShadow />
        <mesh geometry={GEO.crown} material={m} position={[0, 0.07, 0]} castShadow />
        <mesh geometry={GEO.band} material={FIXED.dark} position={[0, 0.021, 0]} />
      </group>
    );
  }
  return (
    <group position={[0, kind === 2 ? 0.014 : 0, 0]} rotation={[0, kind === 2 ? Math.PI : 0, 0]}>
      <mesh geometry={CHAR_GEO.capDome} material={m} position={[0, 0.172, -0.005]} scale={[1.04, 0.88, 1.06]} castShadow />
      <mesh geometry={CHAR_GEO.capBrim} material={m} position={[0, 0.175, 0.145]} rotation={[0.18, 0, 0]} scale={[1.05, 0.18, 1.05]} castShadow />
      <mesh geometry={CHAR_GEO.capButton} material={m} position={[0, 0.296, -0.005]} />
      <mesh geometry={CHAR_GEO.capStrap} material={m} position={[0, 0.175, -0.145]} />
    </group>
  );
};

export const Head: React.FC<{ look: Look; outfit: Outfit }> = ({ look, outfit }) => (
  <>
    <mesh geometry={CHAR_GEO.neck} material={outfit.skin} position={[0, -0.02, 0]} />
    <mesh geometry={CHAR_GEO.head} material={outfit.skin} position={[0, 0.115, 0]} scale={[0.97, 1.07, 0.98]} castShadow />
    <mesh geometry={CHAR_GEO.chin} material={outfit.skin} position={[0, 0.02, 0.065]} scale={[1.05, 0.8, 0.9]} />
    <mesh geometry={CHAR_GEO.nose} material={outfit.nose} position={[0, 0.105, 0.135]} scale={[1.0, 0.92, 1.0]} />
    {SIDES.map((s) => (
      <React.Fragment key={s}>
        <mesh geometry={CHAR_GEO.ear} material={outfit.skin} position={[s * 0.132, 0.105, -0.008]} scale={[0.65, 1.15, 0.85]} />
        <group position={[s * EYE_X, 0.136, 0.116]}>
          <mesh geometry={CHAR_GEO.eyeWhite} material={FIXED.eyeWhite} scale={[1.1, 0.85, 0.7]} />
          <mesh geometry={CHAR_GEO.pupil} material={FIXED.eyeIris} position={[0, 0, 0.009]} />
        </group>
        <mesh geometry={CHAR_GEO.eyebrow} material={outfit.hair} position={[s * 0.046, 0.167, 0.121]} rotation={[0, 0, Math.PI / 2 - s * 0.14]} />
      </React.Fragment>
    ))}
    <Hair look={look} m={outfit.hair} />
    <Beard kind={look.beard} m={outfit.hair} />
    {look.glasses > 0 && <Glasses dark={look.glasses === 2} />}
    <Hat kind={look.hat} m={outfit.hat} />
  </>
);
