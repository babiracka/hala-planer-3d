import React from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { photo } from '../photo/photoState';
import { localPlayerPose } from '../utils/playerPresence';
import { sway } from './needs';

const ROLL = 0.09;

/** Must follow whatever places the camera: that sets it anew every frame, this only tilts it */
export const DrunkCamera: React.FC = () => {
  const camera = useThree((s) => s.camera);
  useFrame(() => {
    if (photo.active || localPlayerPose.mode === 'plan') return;
    const s = sway();
    if (s) camera.rotateZ(s * ROLL);
  });
  return null;
};
