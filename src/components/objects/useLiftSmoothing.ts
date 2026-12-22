import { useLayoutEffect, useRef } from 'react';
import type { Object3D } from 'three';
import { useFrame } from '@react-three/fiber';
import { getLiftHeight } from '../../utils/liftMotion';
import { requestShadowMapUpdate } from '../../utils/renderControl';

/**
 * React renders the lift in whole centimetres (useLiftHeight); this adds the remaining millimetres
 * every frame, so the motion is smooth without a render per frame. Put the returned ref on a group
 * around whatever is placed at `renderedHeight`; `liftId` null = not on a lift.
 */
export function useLiftSmoothing<T extends Object3D>(renderedHeight: number, liftId: string | null) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (liftId !== null) requestShadowMapUpdate(1);
  }, [renderedHeight, liftId]);
  useFrame(() => {
    if (ref.current) ref.current.position.y = liftId !== null ? getLiftHeight(liftId) - renderedHeight : 0;
  });
  return ref;
}
