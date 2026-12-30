import React from 'react';
import { isDeadTrabant } from '../barn/trabant';
import { useWallet, zl } from '../economy/wallet';
import type { ObjectKind } from '../types';
import { isNormalMode } from './gameMode';
import { levelFor } from './levels';
import { carBlock, powerOf, shopPrice } from './shop';

/** Under a thing of the catalogue: its price, or the level that opens it. In the creative mode what was always there */
export const PriceTag: React.FC<{ kind: ObjectKind; fallback: string }> = ({ kind, fallback }) => {
  useWallet();
  if (!isNormalMode()) return <>{fallback}</>;
  const price = zl(shopPrice(kind)) + (isDeadTrabant({ kind }) ? ', nie odpala' : '');
  return <>{carBlock(kind) ? `${price}, poziom ${levelFor(powerOf(kind))}` : price}</>;
};
