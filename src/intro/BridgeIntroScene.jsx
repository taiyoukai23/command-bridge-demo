import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { INTRO_PHASES, INTRO_SEGMENTS_SECONDS } from "./bridgeIntroTiming.js";

const INTRO_ASSET_URL = "/assets/intro/command-bridge-pedestal-assets-v2.glb";
const CAMERA_START = new THREE.Vector3(0, 1.62, 9.4);
const CAMERA_TABLE_STOP = new THREE.Vector3(0, 1.52, -1.82);
const CAMERA_FINAL = new THREE.Vector3(0, 1.5, -2.08);
const TABLE_LOOK_TARGET = new THREE.Vector3(0, 1.03, -3.86);
const VIEWPORT_LOOK_TARGET = new THREE.Vector3(0, 2.22, -8.8);
const HAND_START = new THREE.Vector3(1.06, 0.16, -1.08);
const HAND_TOUCH = new THREE.Vector3(0.55, 0.58, -2.74);
const LEFT_DOOR_CLOSED_X = -1.25;
const RIGHT_DOOR_CLOSED_X = 1.25;
const LEFT_DOOR_OPEN_X = -4.1;
const RIGHT_DOOR_OPEN_X = 4.1;
const CYAN = "#79fff1";
const AMBER = "#f1bd6f";
const METAL_DARK = "#101815";
const METAL_MID = "#1d2a25";

const ASSET_PART_NAMES = {
  leftDoor: "CB2_DOOR_LEFT_ROOT",
  rightDoor: "CB2_DOOR_RIGHT_ROOT",
  walkway: "CB2_WALKWAY_ROOT",
  sideConsoles: "CB2_SIDE_CONSOLES_ROOT",
  viewportFrame: "CB2_VIEWPORT_FRAME_ROOT",
  table: "CB2_COMMAND_TABLE_ROOT",
  tableControls: "CB2_TABLE_CONTROLS_ROOT",
  tableHologram: "CB2_TABLE_HOLOGRAM_ROOT",
  hand: "CB2_FIRST_PERSON_HAND_ROOT",
  centerArm: "CB2_CENTER_ARM_ROOT",
  leftArm: "CB2_LEFT_ARM_ROOT",
  rightArm: "CB2_RIGHT_ARM_ROOT",
};

function clamp01(value) {
  return Math.min(Math.max(value, 0), 1);
}

function smoothstep(value) {
  const clamped = clamp01(value);
  return clamped * clamped * (3 - 2 * clamped);
}

function segmentProgress(elapsedSeconds, segment) {
  return smoothstep((elapsedSeconds - segment.start) / segment.duration);
}

function getElapsedSeconds(introStartedAt, introPhase) {
  if (!introStartedAt || introPhase === INTRO_PHASES.WAITING) {
    return 0;
  }

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return Math.max(0, (now - introStartedAt) / 1000);
}

function getMaterialList(material) {
  if (!material) {
    return [];
  }

  return Array.isArray(material) ? material : [material];
}

function cloneMeshMaterials(mesh) {
  if (!mesh.material) {
    return;
  }

  mesh.material = Array.isArray(mesh.material)
    ? mesh.material.map((material) => material.clone())
    : mesh.material.clone();
}

function setObjectOpacity(object, opacity) {
  if (!object) {
    return;
  }

  object.traverse((child) => {
    if (!child.isMesh) {
      return;
    }

    getMaterialList(child.material).forEach((material) => {
      material.transparent = opacity < 1;
      material.opacity = opacity;
      material.needsUpdate = true;
    });
  });
}

function setArmScale(object, activationProgress) {
  if (!object) {
    return;
  }

  object.scale.set(1, THREE.MathUtils.lerp(0.08, 1, activationProgress), 1);
}

function findAssetParts(assetScene) {
  return Object.fromEntries(
    Object.entries(ASSET_PART_NAMES).map(([key, objectName]) => [
      key,
      assetScene?.getObjectByName(objectName) ?? null,
    ]),
  );
}

function useBridgeIntroAssets() {
  const [assetScene, setAssetScene] = useState(null);

  useEffect(() => {
    let active = true;
    const loader = new GLTFLoader();

    loader.load(
      INTRO_ASSET_URL,
      (gltf) => {
        if (!active) {
          return;
        }

        gltf.scene.name = "CB2_INTRO_ASSET_SCENE";
        gltf.scene.traverse((child) => {
          child.frustumCulled = false;

          if (!child.isMesh) {
            return;
          }

          child.castShadow = false;
          child.receiveShadow = false;
          cloneMeshMaterials(child);

          if (child.name.startsWith("CB2_HAND") || child.name.startsWith("CB2_HOLOGRAM")) {
            getMaterialList(child.material).forEach((material) => {
              material.transparent = true;
              material.opacity = 0;
              material.needsUpdate = true;
            });
          }
        });
        setAssetScene(gltf.scene);
      },
      undefined,
      () => {
        if (active) {
          setAssetScene(null);
        }
      },
    );

    return () => {
      active = false;
    };
  }, []);

  return assetScene;
}

function Starfield() {
  const stars = useMemo(() => {
    const positions = new Float32Array(420 * 3);

    for (let index = 0; index < 420; index += 1) {
      const stride = index * 3;
      const wave = Math.sin(index * 12.9898) * 43758.5453;
      const wave2 = Math.sin(index * 78.233) * 24634.6345;
      const wave3 = Math.sin(index * 37.719) * 11341.3151;
      positions[stride] = ((wave - Math.floor(wave)) - 0.5) * 16;
      positions[stride + 1] = (wave2 - Math.floor(wave2)) * 5.4 - 0.5;
      positions[stride + 2] = -8.7 - (wave3 - Math.floor(wave3)) * 5.6;
    }

    return positions;
  }, []);

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[stars, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#dffdfa" size={0.038} sizeAttenuation transparent opacity={0.8} />
    </points>
  );
}

function PanelMesh({
  position,
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
  color = "#10201e",
  emissive = "#000000",
  metalness = 0.18,
  roughness = 0.82,
}) {
  return (
    <mesh position={position} rotation={rotation} scale={scale}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial
        color={color}
        emissive={emissive}
        roughness={roughness}
        metalness={metalness}
      />
    </mesh>
  );
}

function LightStrip({
  position,
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
  color = CYAN,
  opacity = 0.82,
}) {
  return (
    <mesh position={position} rotation={rotation} scale={scale}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} toneMapped={false} />
    </mesh>
  );
}

function FallbackWalkway() {
  return (
    <group name="fallback-pedestal-walkway">
      <PanelMesh
        position={[0, 0.01, -1.4]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[2.7, 12.6, 1]}
        color="#101917"
        metalness={0.26}
      />
      {[-1.15, -0.58, 0.58, 1.15].map((x) => (
        <LightStrip
          key={`fallback-walkway-guide-${x}`}
          position={[x, 0.08, -1.4]}
          scale={[0.026, 0.018, 11.2]}
          opacity={0.42}
        />
      ))}
      {[-5.4, -4, -2.6, -1.2, 0.2, 1.6, 3].map((z) => (
        <PanelMesh
          key={`fallback-walkway-rib-${z}`}
          position={[0, 0.1, z]}
          scale={[2.8, 0.035, 0.055]}
          color="#29362f"
          metalness={0.32}
        />
      ))}
      {[-3.05, 3.05].map((x) => (
        <group key={`fallback-side-pit-${x}`}>
          <PanelMesh position={[x, -0.28, -1.5]} scale={[2.1, 0.16, 9.2]} color="#07100f" />
          <LightStrip position={[x * 0.52, 0.2, -1.5]} scale={[0.035, 0.035, 8.8]} opacity={0.32} />
        </group>
      ))}
    </group>
  );
}

function DoorDetails({ side }) {
  const x = side === "left" ? -0.32 : 0.32;

  return (
    <group position={[x, 0.02, -0.52]}>
      {[-0.74, -0.22, 0.32, 0.84].map((y) => (
        <LightStrip
          key={`${side}-door-line-${y}`}
          position={[0, y, -0.52]}
          scale={[0.8, 0.012, 0.012]}
          color="#39514a"
          opacity={0.34}
        />
      ))}
      <LightStrip
        position={[side === "left" ? 0.44 : -0.44, 0.02, -0.55]}
        scale={[0.02, 1.92, 0.012]}
        color={CYAN}
        opacity={0.18}
      />
    </group>
  );
}

function ViewportAtmosphere() {
  return (
    <group name="viewport-atmosphere">
      <mesh position={[-1.85, 2.26, -9.12]} scale={[2.2, 0.84, 0.025]}>
        <circleGeometry args={[1, 32]} />
        <meshBasicMaterial color="#163331" transparent opacity={0.2} toneMapped={false} />
      </mesh>
      <mesh position={[2.8, 1.78, -9.13]} scale={[0.9, 0.3, 0.025]}>
        <circleGeometry args={[1, 18]} />
        <meshBasicMaterial color="#4c3525" transparent opacity={0.28} toneMapped={false} />
      </mesh>
      {[-3.2, -1.6, 0, 1.6, 3.2].map((x) => (
        <LightStrip
          key={`viewport-scan-${x}`}
          position={[x, 2.08, -9.15]}
          scale={[0.012, 1.65, 0.012]}
          color={CYAN}
          opacity={0.07}
        />
      ))}
    </group>
  );
}

function FallbackCommandTable({ tableRef, hologramRef, handRef }) {
  return (
    <group name="fallback-command-table">
      <group ref={tableRef} position={[0, 0, -3.86]}>
        <mesh position={[0, 0.34, 0]}>
          <cylinderGeometry args={[0.46, 0.52, 0.68, 24]} />
          <meshStandardMaterial color="#27312c" roughness={0.72} metalness={0.36} />
        </mesh>
        <PanelMesh position={[0, 0.76, 0]} scale={[2.72, 0.28, 1.48]} color="#111c1d" metalness={0.42} />
        <PanelMesh position={[0, 0.93, 0]} scale={[2.18, 0.045, 1.0]} color="#031315" emissive="#031e22" />
        <LightStrip position={[0, 0.98, 0.78]} scale={[2.18, 0.04, 0.035]} />
        <LightStrip position={[0, 0.98, -0.78]} scale={[2.18, 0.04, 0.035]} />
        {[-0.8, -0.4, 0, 0.4, 0.8].map((x, index) => (
          <LightStrip
            key={`fallback-table-button-${x}`}
            position={[x, 1.02, 0.46]}
            scale={[0.18, 0.045, 0.12]}
            color={index % 2 ? AMBER : CYAN}
            opacity={0.92}
          />
        ))}
      </group>
      <group ref={hologramRef} position={[0, 0, -3.86]}>
        <mesh position={[0, 1.42, -0.02]} scale={[0.48, 0.38, 0.48]}>
          <sphereGeometry args={[1, 24, 12]} />
          <meshBasicMaterial color="#4da9ff" transparent opacity={0} toneMapped={false} />
        </mesh>
        <mesh position={[0, 1.42, -0.02]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.62, 0.012, 6, 36]} />
          <meshBasicMaterial color={CYAN} transparent opacity={0} toneMapped={false} />
        </mesh>
      </group>
      <group ref={handRef} position={HAND_START.toArray()}>
        <PanelMesh position={[0.24, -0.18, 0.26]} scale={[0.24, 0.2, 0.92]} color="#111a1c" metalness={0.18} />
        <PanelMesh position={[0.02, 0.04, -0.22]} scale={[0.34, 0.16, 0.26]} color="#111a1c" metalness={0.18} />
      </group>
    </group>
  );
}

function ScreenPanel({ frameRef, glowRef, position, rotation = [0, 0, 0], scale = [1, 1, 1] }) {
  return (
    <group ref={frameRef} position={position} rotation={rotation} scale={scale}>
      <mesh>
        <boxGeometry args={[1.9, 0.94, 0.08]} />
        <meshStandardMaterial color="#08100f" emissive="#031b19" roughness={0.52} metalness={0.34} />
      </mesh>
      <mesh position={[0, 0, -0.045]} scale={[0.88, 0.78, 1]}>
        <boxGeometry args={[1.9, 0.94, 0.035]} />
        <meshBasicMaterial
          ref={glowRef}
          color="#79fff1"
          transparent
          opacity={0}
          toneMapped={false}
        />
      </mesh>
      {[-0.28, -0.12, 0.05, 0.22, 0.39].map((y, index) => (
        <LightStrip
          key={`screen-scan-${y}`}
          position={[0, y, -0.067]}
          scale={[1.45 - index * 0.12, 0.012, 0.012]}
          color={index % 2 === 0 ? CYAN : AMBER}
          opacity={0.18}
        />
      ))}
      {[-0.72, 0.72].map((x) => (
        <LightStrip
          key={`screen-bracket-${x}`}
          position={[x, 0, -0.061]}
          scale={[0.035, 0.72, 0.014]}
          color={CYAN}
          opacity={0.2}
        />
      ))}
    </group>
  );
}

function CanvasLifecycle({ onContextLost, onSceneReady }) {
  const { gl } = useThree();

  useEffect(() => {
    onSceneReady?.();
    const canvas = gl.domElement;
    const handleContextLost = (event) => {
      event.preventDefault();
      onContextLost?.();
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    return () => canvas.removeEventListener("webglcontextlost", handleContextLost, false);
  }, [gl, onContextLost, onSceneReady]);

  return null;
}

function BridgeIntroRig({ introPhase, introStartedAt, prefersReducedMotion = false }) {
  const { camera } = useThree();
  const assetScene = useBridgeIntroAssets();
  const assetParts = useMemo(() => findAssetParts(assetScene), [assetScene]);
  const hasIntroAssets = Boolean(
    assetParts.leftDoor &&
      assetParts.rightDoor &&
      assetParts.table &&
      assetParts.tableControls &&
      assetParts.tableHologram &&
      assetParts.hand &&
      assetParts.centerArm &&
      assetParts.leftArm &&
      assetParts.rightArm,
  );
  const leftDoorRef = useRef(null);
  const rightDoorRef = useRef(null);
  const doorSeamMaterialRef = useRef(null);
  const tableRef = useRef(null);
  const hologramRef = useRef(null);
  const handRef = useRef(null);
  const centerScreenRef = useRef(null);
  const leftScreenRef = useRef(null);
  const rightScreenRef = useRef(null);
  const centerGlowRef = useRef(null);
  const leftGlowRef = useRef(null);
  const rightGlowRef = useRef(null);
  const leftArmRef = useRef(null);
  const rightArmRef = useRef(null);
  const centerArmRef = useRef(null);

  useFrame(() => {
    const elapsed = getElapsedSeconds(introStartedAt, introPhase);
    const doorProgress = segmentProgress(elapsed, INTRO_SEGMENTS_SECONDS.doorOpen);
    const walkProgress = segmentProgress(elapsed, INTRO_SEGMENTS_SECONDS.walkIn);
    const tableTouchProgress = segmentProgress(elapsed, INTRO_SEGMENTS_SECONDS.tableTouch);
    const activationProgress = segmentProgress(elapsed, INTRO_SEGMENTS_SECONDS.screenActivation);
    const walkBobStrength = prefersReducedMotion ? 0.012 : 0.052;
    const cameraRollStrength = prefersReducedMotion ? 0 : 0.007;
    const flickerSpeed = prefersReducedMotion ? 10 : 38;
    const flickerDepth = prefersReducedMotion ? 0.08 : 0.22;
    const walkBob = Math.sin(walkProgress * Math.PI * 7) * walkBobStrength * (1 - tableTouchProgress);
    const cameraWalkPosition = CAMERA_START.clone().lerp(CAMERA_TABLE_STOP, walkProgress);
    const cameraFinalPosition = cameraWalkPosition.clone().lerp(CAMERA_FINAL, tableTouchProgress * 0.38);
    const lookTarget = TABLE_LOOK_TARGET.clone().lerp(
      VIEWPORT_LOOK_TARGET,
      smoothstep(activationProgress * 1.15),
    );

    camera.position.copy(cameraFinalPosition);
    camera.position.y += walkBob;
    camera.lookAt(lookTarget.x, lookTarget.y, lookTarget.z);
    camera.rotation.z += Math.sin(walkProgress * Math.PI * 4) * cameraRollStrength * (1 - tableTouchProgress);

    if (hasIntroAssets) {
      assetParts.leftDoor.position.x = THREE.MathUtils.lerp(
        LEFT_DOOR_CLOSED_X,
        LEFT_DOOR_OPEN_X,
        doorProgress,
      );
      assetParts.rightDoor.position.x = THREE.MathUtils.lerp(
        RIGHT_DOOR_CLOSED_X,
        RIGHT_DOOR_OPEN_X,
        doorProgress,
      );
    } else if (leftDoorRef.current && rightDoorRef.current) {
      leftDoorRef.current.position.x = THREE.MathUtils.lerp(
        LEFT_DOOR_CLOSED_X,
        LEFT_DOOR_OPEN_X,
        doorProgress,
      );
      rightDoorRef.current.position.x = THREE.MathUtils.lerp(
        RIGHT_DOOR_CLOSED_X,
        RIGHT_DOOR_OPEN_X,
        doorProgress,
      );
    }

    if (doorSeamMaterialRef.current) {
      doorSeamMaterialRef.current.opacity = 0.44 * (1 - doorProgress);
    }

    const hologramOpacity = THREE.MathUtils.clamp(tableTouchProgress * 0.55 + activationProgress * 0.85, 0, 0.92);
    const handOpacity = tableTouchProgress * (1 - activationProgress * 0.86);

    if (hasIntroAssets) {
      setObjectOpacity(assetParts.tableHologram, hologramOpacity);
      setObjectOpacity(assetParts.hand, handOpacity);
      assetParts.hand.visible = handOpacity > 0.02;
      assetParts.hand.position.copy(HAND_START.clone().lerp(HAND_TOUCH, tableTouchProgress));
      assetParts.hand.rotation.set(
        THREE.MathUtils.lerp(0.2, -0.18, tableTouchProgress),
        THREE.MathUtils.lerp(-0.55, -0.12, tableTouchProgress),
        THREE.MathUtils.lerp(-0.18, 0.04, tableTouchProgress),
      );
      assetParts.table.scale.setScalar(THREE.MathUtils.lerp(0.98, 1.015, activationProgress));
      assetParts.tableControls.position.y = THREE.MathUtils.lerp(0, 0.04, tableTouchProgress);
    } else {
      if (hologramRef.current) {
        hologramRef.current.traverse((child) => {
          if (child.material) {
            getMaterialList(child.material).forEach((material) => {
              material.opacity = hologramOpacity;
            });
          }
        });
        hologramRef.current.scale.setScalar(THREE.MathUtils.lerp(0.82, 1.1, activationProgress));
      }
      if (handRef.current) {
        handRef.current.visible = handOpacity > 0.02;
        handRef.current.position.copy(HAND_START.clone().lerp(HAND_TOUCH, tableTouchProgress));
      }
      if (tableRef.current) {
        tableRef.current.scale.setScalar(THREE.MathUtils.lerp(0.98, 1.015, activationProgress));
      }
    }

    const screenFlicker =
      activationProgress > 0
        ? THREE.MathUtils.clamp(0.64 + Math.sin(elapsed * flickerSpeed) * flickerDepth, 0.35, 1)
        : 0;
    const screenOpacity = activationProgress * screenFlicker;

    [centerGlowRef, leftGlowRef, rightGlowRef].forEach((materialRef) => {
      if (materialRef.current) {
        materialRef.current.opacity = screenOpacity;
      }
    });

    if (centerScreenRef.current) {
      centerScreenRef.current.position.y = THREE.MathUtils.lerp(3.38, 2.32, activationProgress);
      centerScreenRef.current.rotation.x = THREE.MathUtils.lerp(0.42, 0.02, activationProgress);
      centerScreenRef.current.scale.setScalar(THREE.MathUtils.lerp(0.72, 1, activationProgress));
    }

    if (leftScreenRef.current) {
      leftScreenRef.current.position.x = THREE.MathUtils.lerp(-4.9, -2.75, activationProgress);
      leftScreenRef.current.rotation.y = THREE.MathUtils.lerp(-0.8, 0.36, activationProgress);
      leftScreenRef.current.scale.setScalar(THREE.MathUtils.lerp(0.68, 0.9, activationProgress));
    }

    if (rightScreenRef.current) {
      rightScreenRef.current.position.x = THREE.MathUtils.lerp(4.9, 2.75, activationProgress);
      rightScreenRef.current.rotation.y = THREE.MathUtils.lerp(0.8, -0.36, activationProgress);
      rightScreenRef.current.scale.setScalar(THREE.MathUtils.lerp(0.68, 0.9, activationProgress));
    }

    if (hasIntroAssets) {
      setArmScale(assetParts.centerArm, activationProgress);
      setArmScale(assetParts.leftArm, activationProgress);
      setArmScale(assetParts.rightArm, activationProgress);
    } else {
      [leftArmRef, rightArmRef, centerArmRef].forEach((armRef) => {
        if (armRef.current) {
          armRef.current.scale.y = THREE.MathUtils.lerp(0.08, 1, activationProgress);
        }
      });
    }
  });

  return (
    <>
      <ambientLight intensity={0.68} />
      <hemisphereLight skyColor="#335d58" groundColor="#17100a" intensity={0.72} />
      <directionalLight position={[0, 4.8, 3.8]} intensity={1.65} color="#aefef1" />
      <pointLight position={[0, 1.7, -3.6]} intensity={3.7} color={CYAN} distance={7.5} />
      <pointLight position={[0, 2.8, -8.1]} intensity={3.0} color={CYAN} distance={9.5} />
      <pointLight position={[-3.2, 1.2, -1.6]} intensity={1.0} color={AMBER} distance={5.8} />
      <pointLight position={[3.2, 1.2, -1.6]} intensity={1.0} color={AMBER} distance={5.8} />
      <fog attach="fog" args={["#020706", 11, 25]} />

      <Starfield />
      {hasIntroAssets ? <primitive object={assetScene} /> : null}

      <group name="fallback-bridge-shell">
        <mesh position={[0, -0.04, -1.35]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[9.8, 15.8, 1, 8]} />
          <meshStandardMaterial color="#0f1816" emissive="#020403" roughness={0.94} metalness={0.18} />
        </mesh>
        {!hasIntroAssets ? <FallbackWalkway /> : null}
        {[-4.4, 4.4].map((x) => (
          <PanelMesh
            key={x}
            position={[x, 1.45, -1.4]}
            rotation={[0, 0, x < 0 ? -0.12 : 0.12]}
            scale={[0.34, 2.9, 12.8]}
            color={METAL_MID}
          />
        ))}
        <PanelMesh position={[0, 3.55, -1.4]} scale={[8.8, 0.26, 12.8]} color={METAL_DARK} emissive="#020807" />
        {[-3.6, -2.1, 2.1, 3.6].map((x) => (
          <LightStrip
            key={`ceiling-light-${x}`}
            position={[x, 3.24, -1.4]}
            scale={[0.08, 0.045, 8.8]}
            color={CYAN}
            opacity={0.18}
          />
        ))}
      </group>

      {!hasIntroAssets ? (
        <group name="fallback-bridge-door">
          <mesh ref={leftDoorRef} position={[LEFT_DOOR_CLOSED_X, 1.58, 5.9]} scale={[2.5, 3.55, 0.18]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#15201d" emissive="#061110" roughness={0.74} metalness={0.42} />
            <DoorDetails side="left" />
          </mesh>
          <mesh ref={rightDoorRef} position={[RIGHT_DOOR_CLOSED_X, 1.58, 5.9]} scale={[2.5, 3.55, 0.18]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#111b19" emissive="#061110" roughness={0.74} metalness={0.42} />
            <DoorDetails side="right" />
          </mesh>
          <mesh position={[0, 1.58, 5.78]} scale={[0.035, 3.6, 0.08]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial
              ref={doorSeamMaterialRef}
              color="#79fff1"
              transparent
              opacity={0.44}
              toneMapped={false}
            />
          </mesh>
        </group>
      ) : null}

      <group name="fallback-front-viewport">
        <mesh position={[0, 2.08, -9.2]} scale={[8.7, 2.4, 0.07]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#071211" transparent opacity={0.72} />
        </mesh>
        <ViewportAtmosphere />
        {!hasIntroAssets ? (
          <>
            <PanelMesh position={[0, 3.42, -8.96]} scale={[9.45, 0.28, 0.38]} color="#1b2420" emissive="#06100e" />
            <PanelMesh position={[0, 0.78, -8.96]} scale={[9.45, 0.28, 0.38]} color="#1b2420" emissive="#06100e" />
            <PanelMesh position={[-4.72, 2.1, -8.96]} scale={[0.3, 2.78, 0.38]} color="#1b2420" emissive="#06100e" />
            <PanelMesh position={[4.72, 2.1, -8.96]} scale={[0.3, 2.78, 0.38]} color="#1b2420" emissive="#06100e" />
            <LightStrip position={[0, 3.2, -8.74]} scale={[8.6, 0.038, 0.04]} color={CYAN} opacity={0.2} />
            <LightStrip position={[0, 0.98, -8.74]} scale={[8.6, 0.032, 0.04]} color={CYAN} opacity={0.16} />
          </>
        ) : null}
      </group>

      {!hasIntroAssets ? (
        <FallbackCommandTable tableRef={tableRef} hologramRef={hologramRef} handRef={handRef} />
      ) : null}

      {!hasIntroAssets ? (
        <group name="fallback-screen-arms">
          <mesh ref={centerArmRef} position={[0, 2.9, -4.6]} scale={[0.08, 0.08, 0.08]}>
            <boxGeometry args={[1, 1.2, 1]} />
            <meshStandardMaterial color="#31362e" emissive="#241706" roughness={0.78} metalness={0.32} />
          </mesh>
          <mesh ref={leftArmRef} position={[-3.05, 2.0, -3.1]} rotation={[0, 0, -0.72]} scale={[0.08, 0.08, 0.08]}>
            <boxGeometry args={[1, 1.2, 1]} />
            <meshStandardMaterial color="#31362e" emissive="#241706" roughness={0.78} metalness={0.32} />
          </mesh>
          <mesh ref={rightArmRef} position={[3.05, 2.0, -3.1]} rotation={[0, 0, 0.72]} scale={[0.08, 0.08, 0.08]}>
            <boxGeometry args={[1, 1.2, 1]} />
            <meshStandardMaterial color="#31362e" emissive="#241706" roughness={0.78} metalness={0.32} />
          </mesh>
        </group>
      ) : null}

      <group name="dashboard-screen-placeholders">
        <ScreenPanel
          frameRef={centerScreenRef}
          glowRef={centerGlowRef}
          position={[0, 3.38, -4.62]}
          rotation={[0.42, 0, 0]}
          scale={[0.72, 0.72, 0.72]}
        />
        <ScreenPanel
          frameRef={leftScreenRef}
          glowRef={leftGlowRef}
          position={[-4.9, 1.82, -3.12]}
          rotation={[0.04, -0.8, 0]}
          scale={[0.68, 0.68, 0.68]}
        />
        <ScreenPanel
          frameRef={rightScreenRef}
          glowRef={rightGlowRef}
          position={[4.9, 1.82, -3.12]}
          rotation={[0.04, 0.8, 0]}
          scale={[0.68, 0.68, 0.68]}
        />
      </group>
    </>
  );
}

export function BridgeIntroScene({
  introPhase,
  introStartedAt,
  onContextLost,
  onSceneReady,
  prefersReducedMotion = false,
}) {
  return (
    <div className="bridge-intro-three" aria-hidden="true">
      <Canvas
        camera={{ fov: 62, near: 0.1, far: 70, position: CAMERA_START.toArray() }}
        dpr={prefersReducedMotion ? [1, 1] : [1, 1.5]}
        gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
        fallback={<div className="bridge-intro-three__fallback" />}
      >
        <color attach="background" args={["#030706"]} />
        <CanvasLifecycle onContextLost={onContextLost} onSceneReady={onSceneReady} />
        <BridgeIntroRig
          introPhase={introPhase}
          introStartedAt={introStartedAt}
          prefersReducedMotion={prefersReducedMotion}
        />
      </Canvas>
    </div>
  );
}
