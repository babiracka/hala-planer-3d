/** The page that scripts/catalog-thumbs/run.cjs photographs */
import { Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { CATALOG, type ObjectKind } from '../../src/types';
import { CATALOG_GROUPS } from '../../src/planner/catalog';
import { CarModel } from '../../src/components/objects/CarModel';
import { FurnitureModel } from '../../src/components/objects/FurnitureModel';
import { LiftModel } from '../../src/components/objects/LiftModel';

const Model = ({ kind }: { kind: ObjectKind }) => {
  const { gl, scene, camera } = useThree();
  const ref = useRef<THREE.Group>(null);
  useEffect(() => {
    (window as any).shoot = () => {
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3();
      ref.current!.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) box.expandByObject(m);
      });
      // Three quarters from the front, fitted to the picture
      const flat = CATALOG[kind].length < 0.4;
      const dir = new THREE.Vector3(flat ? 0.35 : 0.85, flat ? 0.15 : 0.5, 1).normalize();
      const cam = camera as THREE.PerspectiveCamera;
      const mid = box.getCenter(new THREE.Vector3());
      cam.position.copy(mid).addScaledVector(dir, 30);
      cam.lookAt(mid);
      cam.fov = 20;
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      let most = 0;
      for (let i = 0; i < 8; i++) {
        const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
        most = Math.max(most, Math.abs(v.x), Math.abs(v.y));
      }
      cam.fov = (Math.atan(Math.tan(Math.PI / 18) * most * 1.02) * 360) / Math.PI;
      cam.updateProjectionMatrix();
      gl.render(scene, cam);
      return gl.domElement.toDataURL('image/webp', 0.82);
    };
  });
  const spec = CATALOG[kind];
  return (
    <group ref={ref}>
      {spec.category === 'car' && <CarModel kind={kind} color={spec.defaultColor} showOpenDoors={false} selected={false} />}
      {spec.category === 'lift' && <LiftModel liftId="thumb" carOnLiftHeight={null} carOnLiftName={null} selected={false} controlMode={null} />}
      {spec.category === 'equipment' && <FurnitureModel kind={kind} selected={false} color={spec.defaultColor} />}
    </group>
  );
};

const App = () => {
  const [kind, setKind] = useState<ObjectKind>('sofa');
  (window as any).show = setKind;
  (window as any).kinds = CATALOG_GROUPS.flatMap((g) => g.kinds);
  return (
    <Canvas dpr={1} gl={{ alpha: true, preserveDrawingBuffer: true, antialias: true }}>
      <hemisphereLight args={['#ffffff', '#8a8f96', 3]} />
      <directionalLight position={[6, 9, 7]} intensity={3.4} />
      <Suspense fallback={null}><Model key={kind} kind={kind} /></Suspense>
    </Canvas>
  );
};

(window as any).loading = 0;
THREE.DefaultLoadingManager.onStart = () => { (window as any).loading = 1; };
THREE.DefaultLoadingManager.onLoad = () => { (window as any).loading = 0; };
createRoot(document.getElementById('root')!).render(<App />);
