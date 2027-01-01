import * as THREE from 'three';
import { colorOf, type Look } from './look';

/** Materials of one character. Shared: there is one per colour and kind of cloth, and they live for the whole session */
export interface Outfit {
  skin: THREE.Material;
  nose: THREE.Material;
  hair: THREE.Material;
  hat: THREE.Material;
  /** Chest and belly */
  top: THREE.Material;
  /** Shoulder to elbow, collar, hood */
  sleeve: THREE.Material;
  /** Elbow to wrist: bare under a T-shirt */
  forearm: THREE.Material;
  bottom: THREE.Material;
  /** Knee to ankle: bare in shorts */
  calf: THREE.Material;
  /** Round the ankle: the turned-up trousers, or a sock */
  cuff: THREE.Material;
  boot: THREE.Material;
}

const cache = new Map<string, THREE.MeshStandardMaterial>();
function cloth(color: string, roughness: number, metalness: number, shade = 1): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}|${shade}`;
  let m = cache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const { r, g, b } = m.color;
    m.color.setRGB(Math.min(1, r * shade), Math.min(1, g * shade), Math.min(1, b * shade));
    cache.set(key, m);
  }
  return m;
}

/** What is the same for everybody */
export const FIXED = {
  eyeWhite: cloth('#f1f5f9', 0.3, 0),
  eyeIris: cloth('#14171c', 0.25, 0),
  sole: cloth('#121417', 0.92, 0),
  zip: cloth('#d9dde3', 0.35, 0.6),
  white: cloth('#eceff1', 0.7, 0),
  vest: cloth('#d3ee1c', 0.7, 0),
  reflective: cloth('#dfe3e6', 0.3, 0.3),
  dark: cloth('#14161a', 0.3, 0.1),
};

/** `color`: of the top, as the room gave it or the player chose it */
export function outfitOf(look: Look, color: string): Outfit {
  const skinColor = colorOf(look, 'skin')!;
  const skin = cloth(skinColor, 0.68, 0.02);
  const sleeve = cloth(color, 0.74, 0.03);
  const trousers = colorOf(look, 'bottomColor')!;
  const bottom = cloth(trousers, 0.84, 0.04);
  const shorts = look.bottom === 1;
  const hat = colorOf(look, 'hatColor');
  return {
    skin,
    nose: cloth(skinColor, 0.72, 0.02, 0.82),
    hair: cloth(colorOf(look, 'hairColor')!, 0.85, 0.02),
    // Slightly darker than the jacket, so that they read as two garments
    hat: hat ? cloth(hat, 0.78, 0.05) : cloth(color, 0.78, 0.05, 0.72),
    top: look.top === 3 ? FIXED.vest : sleeve,
    sleeve,
    forearm: look.top === 2 ? skin : sleeve,
    bottom,
    calf: shorts ? skin : bottom,
    cuff: shorts ? FIXED.white : cloth(trousers, 0.86, 0.03, 1.6),
    boot: cloth(colorOf(look, 'shoeColor')!, 0.72, 0.08),
  };
}
