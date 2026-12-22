import { useLayoutEffect, useRef } from 'react';
import type { Object3D } from 'three';
import { useFrame } from '@react-three/fiber';
import { getLiftHeight } from '../../utils/liftMotion';
import { requestShadowMapUpdate } from '../../utils/renderControl';

/**
 * React renders the lift in whole centimetres (useLiftHeight); this adds the remaining millimetres
 * every frame, so the motion is smooth without a render per frame. Put the returned ref on a group
 * around whatever is placed at `renderedHeight`.
 */
export function useLiftSmoothing<T extends Object3D>(renderedHeight: number, active: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (active) requestShadowMapUpdate(1);
  }, [renderedHeight, active]);
  useFrame(() => {
    if (ref.current) ref.current.position.y = active ? getLiftHeight() - renderedHeight : 0;
  });
  return ref;
}
