import React, { useEffect, useState } from 'react';
import { Flag, Navigation, Warehouse, X } from 'lucide-react';
import { zl } from '../economy/wallet';
import { setGpsGoal } from '../gps/navigation';
import type { SceneObject } from '../types';
import type { BannerId } from '../utils/bannerTextures';
import { localPlayerPose } from '../utils/playerPresence';
import { bannerDisplayName, MAIN_HALL_BANNERS, propertyDefaultBanner } from './banners';
import { isHaliniarstwoOn } from './enabled';
import { ALL_PROPERTIES, nearestProperty, PROPERTY_KIND_LABEL, propertyById, walkFront, type GarageProperty } from './properties';
import {
  clearJustRentedProperty,
  getGarageDisplayName,
  hasStolenFlagInBackpack,
  stealFlagToBackpack,
  useHaliniarstwo,
} from './store';
import './haliniarstwo.css';
import { WorldAct } from '../interact/WorldAct';

interface Props {
  active: boolean;
  objects: SceneObject[];
  onFoot: boolean;
  onRentProperty: (propertyId: string) => { ok: boolean; message: string };
  onStealSceneFlag: (flagObj: SceneObject) => void;
  onToast: (msg: string) => void;
}

interface FlagTarget {
  label: string;
  x: number;
  z: number;
  sceneObj?: SceneObject;
  propertyName?: string;
  bannerId?: BannerId;
  slotId?: string;
}

/** Whether the point is within the property's walls (the inverse of propertyLocalToWorld) */
function isInside(p: GarageProperty, x: number, z: number): boolean {
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  const dx = x - p.x;
  const dz = z - p.z;
  return Math.abs(dx * c - dz * s) <= p.length / 2 + 0.6 && Math.abs(dx * s + dz * c) <= p.width / 2 + 0.6;
}

/**
 * Walkthrough HUD overlays for Haliniarstwo:
 * 1. First-launch starter car prompt ("Wsiądź do auta, używając przycisku F...")
 * 2. Newly rented garage -> "Jedź do – [nazwa]" prompt
 * 3. "Ukradnij flagę" action when standing beside ANY motorsport flag in another hall/garage
 * 4. On-site rent card when you drive/walk up to a rentable blaszak/hall
 */
export const HaliniarstwoHud: React.FC<Props> = ({
  active,
  objects,
  onFoot,
  onRentProperty,
  onStealSceneFlag,
  onToast,
}) => {
  const hali = useHaliniarstwo();
  const [nearbyProp, setNearbyProp] = useState<GarageProperty | null>(null);
  const [flagTarget, setFlagTarget] = useState<FlagTarget | null>(null);

  const on = active && isHaliniarstwoOn();

  useEffect(() => {
    if (!on) {
      setNearbyProp(null);
      setFlagTarget(null);
      return;
    }
    const timer = window.setInterval(() => {
      if (!localPlayerPose.valid) return;
      const { x, z } = localPlayerPose;

      // 1. Check nearby rentable property (excluding parkings and current home)
      const hit = nearestProperty(x, z, 24);
      const nextProp =
        hit && hit.property.kind !== 'parking' && hit.property.id !== hali.homePropertyId
          ? hit.property
          : null;
      setNearbyProp((prev) => (prev?.id === nextProp?.id ? prev : nextProp));

      // 2. Check nearby stealable motorsport flag (on foot only)
      if (!onFoot) {
        setFlagTarget(null);
        return;
      }
      const stolenSlots = new Set(hali.stolenWallBannerSlots);
      let nextFlag: FlagTarget | null = null;

      // 2a. SceneObject flags owned by someone else, and not hanging in our own hall
      const home = propertyById(hali.homePropertyId);
      for (const o of objects) {
        if (o.kind !== 'halina_banner') continue;
        if (o.ownerId === hali.playerId || o.propertyId === hali.homePropertyId) continue;
        if (home && isInside(home, o.x, o.z)) continue;
        if (Math.hypot(o.x - x, o.z - z) < 3.4) {
          nextFlag = { label: o.label, x: o.x, z: o.z, sceneObj: o, bannerId: o.bannerId };
          break;
        }
      }

      // 2b. All 31 motorsport wall banners inside Smardzów Main Hall (ebisu, option, hks, mazdaspeed, bmw_m, etc.)
      if (!nextFlag && hali.homePropertyId !== 'hala-smardzow-main') {
        let bestD = 3.2;
        for (const b of MAIN_HALL_BANNERS) {
          if (stolenSlots.has(b.slotId)) continue;
          const d = Math.hypot(b.x - x, b.z - z);
          if (d < bestD) {
            bestD = d;
            nextFlag = {
              label: bannerDisplayName(b.bannerId),
              x: b.x,
              z: b.z,
              propertyName: 'Hala w Smardzowie',
              bannerId: b.bannerId,
              slotId: b.slotId,
            };
          }
        }
      }

      // 2c. Motorsport wall banners inside other Wrocław halls & blaszaki
      if (!nextFlag) {
        for (const p of ALL_PROPERTIES) {
          if (p.isMainHall || p.kind === 'parking' || p.id === hali.homePropertyId) continue;
          const fb = propertyDefaultBanner(p);
          if (stolenSlots.has(fb.slotId)) continue;
          if (Math.hypot(fb.x - x, fb.z - z) < 3.6) {
            nextFlag = {
              label: bannerDisplayName(fb.bannerId),
              x: fb.x,
              z: fb.z,
              propertyName: p.name,
              bannerId: fb.bannerId,
              slotId: fb.slotId,
            };
            break;
          }
        }
      }

      setFlagTarget((prev) =>
        // Two flags of the scene may carry the same label: told apart by id
        prev?.sceneObj?.id === nextFlag?.sceneObj?.id && prev?.label === nextFlag?.label && prev?.slotId === nextFlag?.slotId
          ? prev
          : nextFlag,
      );
    }, 250);
    return () => window.clearInterval(timer);
  }, [on, onFoot, objects, hali.homePropertyId, hali.playerId, hali.stolenWallBannerSlots]);

  if (!on) return null;

  // Priority 1: First-start car selection prompt
  if (!hali.starterChosen) {
    return (
      <div className="haliniarstwo-hud-card" role="status">
        <div>
          <strong>Wybierz swój pierwszy samochód</strong>
          <span>
            Wsiądź do auta, używając przycisku <kbd>F</kbd>, żeby wybrać swój pierwszy samochód
            (MX-5 NB · BMW E46 Compact · Smart Fortwo 0.9T)
          </span>
        </div>
      </div>
    );
  }

  // Priority 1.5: Newly rented hall/garage -> "Jedź do – [nazwa]" banner
  if (hali.justRentedPropertyId) {
    const rented = propertyById(hali.justRentedPropertyId);
    if (rented) {
      const label = getGarageDisplayName(rented);
      return (
        <div className="haliniarstwo-hud-card" role="status">
          <Navigation size={18} color="#60a5fa" />
          <div>
            <strong>Wynajęto nową miejscówkę!</strong>
            <span>{label} · {rented.district}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setGpsGoal({ x: rented.x, z: rented.z, name: label });
              clearJustRentedProperty();
              onToast(`Trasa GPS ustawiona: ${label}`);
            }}
          >
            Jedź do – {label}
          </button>
          <button
            type="button"
            style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.2)', padding: '7px 8px' }}
            aria-label="Zamknij"
            onClick={clearJustRentedProperty}
          >
            <X size={14} />
          </button>
        </div>
      );
    }
  }

  // Priority 2: Steal flag prompt
  if (flagTarget) {
    const alreadyHolding = hasStolenFlagInBackpack();
    const steal = (): void => {
      if (flagTarget.sceneObj) {
        onStealSceneFlag(flagTarget.sceneObj);
      } else if (flagTarget.propertyName) {
        const res = stealFlagToBackpack(flagTarget.propertyName, {
          bannerId: flagTarget.bannerId,
          slotId: flagTarget.slotId,
        });
        onToast(res.message);
      }
    };
    return (
      <WorldAct id="flag" at={{ x: flagTarget.x, z: flagTarget.z }} icon={Flag} label={alreadyHolding ? 'Masz już flagę w Plecaku' : 'Ukradnij flagę'} title={flagTarget.label} disabled={alreadyHolding} run={steal}>
      <div className="haliniarstwo-hud-card" role="status">
        <Flag size={18} color="#fb923c" />
        <div>
          <strong>{flagTarget.label}</strong>
          <span>
            {alreadyHolding
              ? 'Masz już skradzioną flagę w Plecaku (max 1 szt.)'
              : 'Możesz zwinąć tę flagę do swojego Plecaka'}
          </span>
        </div>
        <button
          type="button"
          disabled={alreadyHolding}
          onClick={steal}
        >
          Ukradnij flagę
        </button>
      </div>
      </WorldAct>
    );
  }

  // Priority 3: On-site property rental prompt
  if (nearbyProp) {
    const rent = (): void => { onToast(onRentProperty(nearbyProp.id).message); };
    return (
      <WorldAct id="rent-property" at={walkFront(nearbyProp)} icon={Warehouse} label={`Wynajmij: ${zl(nearbyProp.weeklyRent)}/tydz.`} title={`${nearbyProp.name}, ${nearbyProp.areaM2} m²`} run={rent}>
      <div className="haliniarstwo-hud-card" role="status">
        <Warehouse size={18} color="#fbbf24" />
        <div>
          <strong>{nearbyProp.name}</strong>
          <span>
            {PROPERTY_KIND_LABEL[nearbyProp.kind]} · {nearbyProp.areaM2} m² · Czynsz: <b>{zl(nearbyProp.weeklyRent)}/tydz.</b> (max {nearbyProp.maxCrew} os.)
          </span>
        </div>
        <button
          type="button"
          onClick={rent}
        >
          Wynajmij ({zl(nearbyProp.weeklyRent)})
        </button>
      </div>
      </WorldAct>
    );
  }

  return null;
};
