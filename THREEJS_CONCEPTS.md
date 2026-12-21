# Three.js Concepts Used in ZIG RACE

This document explains every Three.js, React Three Fiber (`@react-three/fiber`), Drei (`@react-three/drei`), and Rapier (`@react-three/rapier`) 3D concept used across this racing game, mapped directly to the exact files and implementations in `src/`.

---

## 1. Scene, Canvas, Renderer & Frame Loop

- **WebGL `<Canvas>` Setup** (`src/App.tsx`):
  - Creates the WebGL renderer, default `PerspectiveCamera` (`fov: 46`, `near: 0.2`, `far: 1000`), and dynamic shadow map (`shadows`, `dpr={[1, 2]}`).
  - Wraps 3D scene components in React `<Suspense fallback={null}>` so asset downloads wait cleanly without blocking the UI thread.
- **`useFrame` & Delta Clamping** (`GameScene.tsx`, `GarageShowroom.tsx`, `DriftEffects.tsx`, `NitroEffects.tsx`, `BoostPad.tsx`, `RealisticSky.tsx`, `VehicleLights.tsx`, `InteractiveProps.tsx`):
  - Every animated 3D system runs inside R3F's `useFrame((state, rawDelta) => ...)` render loop at display refresh rate, mutating Three.js transforms, uniforms, and buffers directly without triggering React re-renders.
  - Frame delta `dt` is clamped (`Math.min(0.05, rawDelta)`) so tab switches or frame hitches never destabilize physics, camera smoothing, or particle integration.
- **Imperative `useThree()` Access** (`GameScene.tsx`, `GarageShowroom.tsx`):
  - Accesses the active camera (`state.camera` / `useThree()`) to dynamically interpolate Field of View (`fov` + `updateProjectionMatrix()`), drive chase/wide/cockpit camera rigs, and lock the `OrbitControls` turntable in the Garage.

---

## 2. Asset Loading, Preloading & Cloning

- **`useGLTF` & `useGLTF.preload`** (`GameScene.tsx`, `GarageShowroom.tsx`, `RoadSigns.tsx`):
  - Loads binary `.glb` models (`classic_map.glb`, 7 car models in `public/models/`, `biker_rigged_tpose.glb`, and the 3 road sign GLBs).
  - `useGLTF.preload(...)` starts downloading the 3D road signs ahead of mount so assets are ready as soon as needed.
- **`useProgress` Real Asset Loader** (`src/components/RacingLoader.tsx`):
  - Reads `@react-three/drei`'s `useProgress()` (`active`, `progress`, `total`) backed by Three.js `DefaultLoadingManager`, combined with `SceneReadySignal` (`isSceneReady`), so the `Assets preparing..` loading screen only reaches `100%` after all GLBs, HDRIs, textures, and shaders finish loading and compiling.
- **Scene Cloning & Rigged Character Cloning (`SkeletonUtils.clone`)**:
  - Static/rigid vehicle models are cloned per instance via `scene.clone(true)` (`GarageShowroom.tsx`) or cloned with isolated deform/paint buffers (`prepareDamageableCar` in `src/utils/carDamage.ts`).
  - Rigged skeletal characters (`biker_rigged_tpose.glb`) are cloned using `SkeletonUtils.clone(scene)` in `SeatedDriver` (`GameScene.tsx`) so each driver (`player` and all 4 bots) gets independent `SkinnedMesh` bone hierarchies (`Shoulder`, `UpperArm`, `ForeArm`, `Hand`, finger bones, `Spine`, `Thigh`, `Calf`).

---

## 3. Coordinate Math, Curves & Camera Systems

- **`Vector3`, `Euler`, `Quaternion`, `Matrix4`, `Matrix3`** (`GameScene.tsx`, `RoadSigns.tsx`, `carDamage.ts`, `DriftEffects.tsx`, `NitroEffects.tsx`):
  - Used for heading/tangent projection, world-to-local impact damage conversion (`_dmgInvQuat`), wheel spin & steering (`YXZ` Euler order so yaw steering and pitch wheel rotation never gimbal-lock), and transform baking (`applyMatrix4`).
  - Scratch math objects (`scratchPos`, `scratchTangent`, `scratchQuat`, etc.) are allocated once with `useMemo` and reused every frame to avoid garbage collection spikes.
- **Closed Track Spline (`CatmullRomCurve3`)** (`GameScene.tsx`, `BoostPad.tsx`, `RoadSigns.tsx`):
  - `extractTrackCurve` builds a closed centripetal `CatmullRomCurve3(centers, true, 'centripetal')` directly from `TRACK_ROAD` asphalt vertices.
  - `curve.getPointAt(t)`, `curve.getTangentAt(t)`, `curve.getLength()`, and `curve.getSpacedPoints(N)` power:
    - Lobby cinematic autopilot & drifting camera shots.
    - Race starting grid placement, lap counting, live standings progress, and minimap track outline.
    - Curvature calculation ($\kappa = |\Delta \theta| / \Delta s$) for Race Bot corner braking and `TrackRoadSigns` curve-sign placement.
- **Three Driving Camera Modes & Exponential Damping** (`GameScene.tsx`):
  - **Chase**, **Wide**, and **Inside Car (`cockpit`)** cameras smoothly track the vehicle using frame-rate-independent exponential smoothing (`1 - Math.exp(-k * dt)`), speed-reactive FOV expansion, suspension pitch/roll coupling in cockpit view, and high-frequency nitro/crash camera shake.

---

## 4. Lighting, Shadows & Image-Based Lighting (IBL / HDRI)

- **Three-Point & Atmospheric Lighting** (`GameScene.tsx`, `GarageShowroom.tsx`):
  - `ambientLight` + `hemisphereLight` provide sky/ground fill bounce.
  - Shadow-casting `directionalLight` uses `2048x2048` shadow maps (`shadow-camera-*`, `shadow-bias`, `shadow-normalBias`). In `GameScene.tsx`, the sun target and light follow the player snapped to texel increments (`snapX`, `snapZ`) to keep crisp shadows everywhere on the circuit without shadow shimmer.
  - `pointLight` attaches dynamically to vehicle rear brakes (`VehicleLights.tsx`) and nitro exhaust flames (`NitroEffects.tsx`) to cast red brake light or electric blue nitro glow onto the asphalt.
- **HDRI Environment (`Environment`, `useEnvironment`)** (`src/components/SceneEnvironment.tsx`, `GarageShowroom.tsx`):
  - `SceneEnvironment` preloads and caches `/environment/purple_foil_room_1k.hdr` via `useEnvironment` (`RGBELoader`, `EquirectangularReflectionMapping`) and supplies it to `<Environment map={envMap} />` so cars, glass, and signs catch realistic dusk metallic reflections without disposing the shared cache when switching between Race and Garage.
  - `GarageShowroom.tsx` uses a dedicated neutral `<Environment>` with procedural `<Lightformer>` studio softboxes for clean showroom paint inspection.
- **Distance Fog (`<fog>`)**:
  - Linear scene fog (`#432c52`, `175..480` in `GameScene.tsx`; `#1a2844`, `12..32` in `GarageShowroom.tsx`) blends distant buildings into the horizon haze.

---

## 5. Custom GLSL Shaders (`ShaderMaterial`)

- **Atmospheric Dusk Sky Dome** (`src/components/RealisticSky.tsx`):
  - Renders a camera-centered `BackSide` sphere (`radius = 620`, `depthWrite = false`, `fog = false`) with a custom GLSL fragment shader featuring:
    - Zenith-to-horizon twilight gradient matched in linear RGB to scene fog (`#432c52`).
    - Sunward Mie horizon scattering and solar disc aligned to `DUSK_SUN_OFFSET`.
    - Perspective-projected 4-octave FBM procedural dusk clouds with sunlit undersides and horizon fade.
    - Procedural twinkling high-altitude stars.
    - `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` so shader output matches R3F's ACES Filmic tone mapping and sRGB output.
- **Volumetric Nitro Exhaust Jets** (`src/components/NitroEffects.tsx`):
  - `NitroTailFlames` renders crossed 3D plume vanes (`JET_VANE_FRAGMENT_SHADER`) + throat flare using `ShaderMaterial` with `AdditiveBlending`, `DoubleSide`, `depthWrite: false`, view-angle edge fade (`ndotv`), advected FBM turbulence, Mach shock diamonds, and blue-to-white plasma color ramps.

---

## 6. Procedural Textures, Box-Projected UVs & Dynamic Materials

- **Procedural `CanvasTexture` Generation**:
  - **Road, Sidewalk, Curb & Building Surfaces** (`createSurfaceTexture` in `GameScene.tsx`): Generates `256x256` tileable asphalt, sidewalk paver, curb, hazard stripe, and concrete grain textures with deterministic `hash2d` noise, `RepeatWrapping`, `SRGBColorSpace`, and `anisotropy = 8`.
  - **Cracked Windshield Glass** (`src/utils/carDamage.ts`): Draws radial spiderweb cracks onto a `512x512` `CanvasTexture` (stages 1 & 2) applied dynamically to `Glass` materials on impact.
  - **Boost Pad Arrows** (`src/components/BoostPad.tsx`): Generates scrolling animated chevron arrow strips on a `CanvasTexture`, animating `texture.offset.y` inside `useFrame` (accelerating when the player approaches).
  - **Glow & Smoke Sprites** (`DriftEffects.tsx`, `NitroEffects.tsx`, `VehicleLights.tsx`): Radial gradient `CanvasTexture` maps for tire smoke puffs, exhaust plasma sparks, and brake taillight lens flares.
- **Box-Projected (Triplanar-Style) UVs** (`applyBoxProjectedUVs` in `GameScene.tsx`):
  - Computes `uv` coordinates from mesh vertex positions and dominant face normal axes (`nx`, `ny`, `nz`) so roads, curbs, barriers, and buildings without authored UVs receive crisp, undistorted textures.
- **Per-Instance Material Isolation & Dynamic Emissives**:
  - `carDamage.ts` clones car paint and glass `MeshStandardMaterial`s per car so bot colors (`BOT_PAINT_SWATCHES`), scratches (`roughness`/`metalness`/color darkening), and windshield cracks never leak across vehicle instances.
  - `carLights.ts` isolates `LED_Red` / `Lamp_RedDark` taillight materials and modulates `emissive` + `emissiveIntensity` when braking or reversing (`polygonOffset` is also set on road markings to prevent Z-fighting).

---

## 7. Procedural Geometry, Mesh Deformation & Instanced Particles

- **`BufferGeometry` & `BufferAttribute` Manipulation**:
  - **Real-Time Vehicle Denting** (`src/utils/carDamage.ts`): Clones each vehicle's body `BufferGeometry`, stores `origPositions`, and displaces vertices inward on collision impact with Gaussian radial falloff + deterministic surface crease ripple, clamping displacement inside wheel wells/cabin floor and recomputing vertex normals (`computeVertexNormals()`).
  - **Bendable Street Poles & Road Signs** (`InteractiveProps.tsx`, `RoadSigns.tsx`, `extractStreetPolesFromNode`): Splits multi-pole map meshes into individual `BufferGeometry` rigs (and transforms sign GLB geometries via `Matrix4.makeRotationY` + UV horizontal mirroring `u -> 1 - u` for left turns). On collision, vertices bend progressively above `yPivot` via Rodrigues' rotation formula around an axis perpendicular to impact velocity.
  - **Custom Crossed Exhaust Plume Geometry** (`NitroEffects.tsx`): Builds multi-vane tapered ribbon planes from raw `Float32BufferAttribute` position, normal, UV, and index arrays.
- **GPU Instancing (`InstancedMesh`)**:
  - High-count effects render in single draw calls using pooled `InstancedMesh` buffers (`setMatrixAt`, `setColorAt`, `instanceMatrix.needsUpdate = true`):
    - **Tire Smoke** (`96` instances) & **Asphalt Skid Marks** (`220` instances) in `DriftEffects.tsx`.
    - **Nitro Exhaust Sparks** (`112` instances) in `NitroEffects.tsx`.
    - **Collision & Pole Impact Sparks** (`140` instances) in `InteractiveProps.tsx`.
- **Billboarding (`Sprite` / `SpriteMaterial`)**:
  - Used for taillight brake halos (`VehicleLights.tsx`) and glowing nitro nozzle flares (`NitroEffects.tsx`) with `AdditiveBlending` and `toneMapped: false`.
- **Bounding Boxes (`Box3`)**:
  - Used to ground every vehicle, driver, showroom car, and sign cleanly (`groundOffsetY = -box.min.y`), compute cockpit camera eye height from `Glass` bounds, and measure `BLDG_*` / `TOWER_*` building footprints for physics colliders and minimap rectangles.

---

## 8. Three.js + Rapier Physics & Raycasting Bridge

- **Geometry-Derived Colliders** (`GameScene.tsx`):
  - **Vehicles (`ConvexHullCollider`)**: `getVehicleGeometryHulls` samples and quantizes (`0.09 m` grid) vehicle mesh vertices into three tight convex hulls (`lower`, `mid`, `upper`), beveling lower tire corners to prevent road-seam snagging.
  - **Track & Buildings (`TrimeshCollider`, `CuboidCollider`)**: `extractTrimeshFromMesh` and `buildSidewalkTrimesh` convert road, ramp, barrier, and beveled sidewalk meshes into static Rapier trimeshes (`RigidBody type="fixed"`), while buildings use oriented `CuboidCollider` boxes.
- **5-Point Vertical Raycasting (`world.castRay`)** (`sampleVehicleGroundSurface` in `GameScene.tsx`):
  - Casts downward Rapier rays at front, rear, left, right, and center wheel offsets to measure exact road/curb/ramp support elevation, compute ramp slope pitch (`Math.atan2(frontY - rearY, 3.0)`), curb roll, and prevent tunneling/sinking.
- **Sensor Colliders & Kinematic Bots**:
  - `BoostPad.tsx` and `InteractiveStreetPoleItem` (`InteractiveProps.tsx`) use `sensor` colliders (`onIntersectionEnter`) so triggers fire without halting car velocity.
  - Race bots and traffic vehicles run on `type="kinematicPosition"` `RigidBody` instances (`setNextKinematicTranslation`, `setNextKinematicRotation`) synced every `useFrame` with their visual `Group`s.
