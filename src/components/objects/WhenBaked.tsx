import React, { useLayoutEffect, useRef, useState } from 'react';
import { PlayerAvatar, type AvatarRig } from './PlayerAvatar';
import { bakeFigure, isFigureBaked } from './seatedDriver';

/**
 * Mounts what draws a `SeatedDriver` of this colour and look. The first time anybody is dressed like this, the seated
 * figure is made here from the one on foot. Give it a new `key` along with another colour or look.
 */
export const WhenBaked: React.FC<{ color: string; look?: string; children: React.ReactNode }> = ({ color, look = '', children }) => {
  const template = useRef<AvatarRig>(null);
  const [baked, setBaked] = useState(() => isFigureBaked(color, look));
  useLayoutEffect(() => {
    if (baked || !template.current) return;
    bakeFigure(template.current, color, look);
    setBaked(true);
  }, [baked, color, look]);
  return baked ? <>{children}</> : <PlayerAvatar ref={template} color={color} look={look} hidden />;
};
