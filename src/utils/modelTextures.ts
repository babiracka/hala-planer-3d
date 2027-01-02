import type * as THREE from 'three';
import { detectMobileDevice } from './mobileControls';

/**
 * Textures of the models on phones: at most this wide. A car of ours has up to 20 of 1024 px, and on the graphics card each
 * takes 5.6 MB with its mipmaps, however small its file is. A phone whose memory runs out closes the page without a word.
 */
const MAX_SIZE = 512;
const phone = typeof window !== 'undefined' && detectMobileDevice();

const isTexture = (v: unknown): v is THREE.Texture => (v as THREE.Texture | null)?.isTexture === true;

async function shrink(source: THREE.Source): Promise<void> {
  const image: unknown = source.data;
  // Old browsers give an <img>: they get it as it is
  if (typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)) return;
  const k = MAX_SIZE / Math.max(image.width, image.height);
  if (k >= 1) return;
  try {
    source.data = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * k)), resizeHeight: Math.max(1, Math.round(image.height * k)),
      resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    });
    image.close();
  } catch { /* cannot be resized: stays as it is */ }
}

interface Loader { register: (plugin: () => { name: string; afterRoot: (model: { scenes: THREE.Object3D[] }) => Promise<void> }) => unknown }
/** For `useGLTF`: before anybody sees the model, so that the full size never reaches the graphics card */
export function capTextures(loader: Loader): void {
  if (!phone) return;
  loader.register(() => ({
    name: 'phone_textures',
    afterRoot: async ({ scenes }) => {
      // Textures may share a picture
      const sources = new Set<THREE.Source>();
      scenes.forEach((s) => s.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const one of Array.isArray(m) ? m : m ? [m] : []) for (const v of Object.values(one)) if (isTexture(v)) sources.add(v.source);
      }));
      await Promise.all([...sources].map(shrink));
    },
  }));
}
