"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  ARENA_LIMIT,
  ARENA_OBSTACLES,
  EYE_HEIGHT,
  PLAYER_RADIUS,
  resolveArenaCollision,
  vec3DistanceSquared,
} from "@/lib/game/arena";
import { calculatePlayerStats, createEmptyAbilityLevels } from "@/lib/game/abilities";
import type { PublicPlayerState, PublicRoomState, TransformState } from "@/lib/game/types";

type ArenaSceneProps = {
  snapshot: PublicRoomState | null;
  currentPlayer: PublicPlayerState | null;
  playerId: string | null;
  onTransformChange: (transform: TransformState) => void;
  onShoot: () => void;
  onPointerLockChange: (locked: boolean) => void;
};

type ControllerProps = {
  currentPlayer: PublicPlayerState | null;
  enabled: boolean;
  onTransformChange: (transform: TransformState) => void;
  onShoot: () => void;
  onPointerLockChange: (locked: boolean) => void;
};

function ArenaMeshes() {
  return (
    <>
      <color attach="background" args={["#07111c"]} />
      <fog attach="fog" args={["#07111c", 18, 80]} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[18, 24, 8]} intensity={2.8} castShadow />
      <directionalLight position={[-12, 14, -18]} intensity={1.2} color="#8be9d6" />

      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[ARENA_LIMIT * 2, ARENA_LIMIT * 2, 1, 1]} />
        <meshStandardMaterial color="#122130" roughness={0.95} metalness={0.05} />
      </mesh>

      <gridHelper args={[ARENA_LIMIT * 2, 28, "#2bd9b6", "#1a3246"]} position={[0, 0.02, 0]} />

      {ARENA_OBSTACLES.map((obstacle) => (
        <mesh
          key={obstacle.id}
          castShadow
          receiveShadow
          position={[obstacle.x, obstacle.height / 2, obstacle.z]}
        >
          <boxGeometry args={[obstacle.width, obstacle.height, obstacle.depth]} />
          <meshStandardMaterial color="#26394f" roughness={0.7} metalness={0.15} />
        </mesh>
      ))}

      <mesh position={[0, 3, -ARENA_LIMIT]} receiveShadow castShadow>
        <boxGeometry args={[ARENA_LIMIT * 2 + 4, 6, 1]} />
        <meshStandardMaterial color="#1a2b3d" />
      </mesh>
      <mesh position={[0, 3, ARENA_LIMIT]} receiveShadow castShadow>
        <boxGeometry args={[ARENA_LIMIT * 2 + 4, 6, 1]} />
        <meshStandardMaterial color="#1a2b3d" />
      </mesh>
      <mesh position={[-ARENA_LIMIT, 3, 0]} receiveShadow castShadow>
        <boxGeometry args={[1, 6, ARENA_LIMIT * 2 + 4]} />
        <meshStandardMaterial color="#1a2b3d" />
      </mesh>
      <mesh position={[ARENA_LIMIT, 3, 0]} receiveShadow castShadow>
        <boxGeometry args={[1, 6, ARENA_LIMIT * 2 + 4]} />
        <meshStandardMaterial color="#1a2b3d" />
      </mesh>
    </>
  );
}

function RemotePlayer({ player }: { player: PublicPlayerState }) {
  const bodyColor = player.connected ? player.color : "#455468";
  const opacity = player.alive ? 1 : 0.38;

  return (
    <group position={[player.transform.position.x, 0, player.transform.position.z]}>
      <mesh castShadow position={[0, 1.05, 0]}>
        <capsuleGeometry args={[0.72, 1.2, 6, 12]} />
        <meshStandardMaterial color={bodyColor} transparent opacity={opacity} />
      </mesh>

      <Text
        position={[0, 2.7, 0]}
        fontSize={0.35}
        color="#f6fbff"
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.04}
        outlineColor="#04080e"
      >
        {player.name}
      </Text>
    </group>
  );
}

function BulletMeshes({ snapshot }: { snapshot: PublicRoomState }) {
  return (
    <>
      {snapshot.bullets.map((bullet) => (
        <mesh key={bullet.id} position={[bullet.position.x, bullet.position.y, bullet.position.z]}>
          <sphereGeometry args={[0.16, 12, 12]} />
          <meshStandardMaterial color="#ff7b54" emissive="#ff7b54" emissiveIntensity={1.2} />
        </mesh>
      ))}
    </>
  );
}

function CameraController({
  currentPlayer,
  enabled,
  onTransformChange,
  onShoot,
  onPointerLockChange,
}: ControllerProps) {
  const { camera, gl } = useThree();
  const transformRef = useRef<TransformState | null>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const firingRef = useRef(false);
  const lastShotAtRef = useRef(0);
  const initializedRef = useRef(false);
  const pointerLockedRef = useRef(false);

  const moveSpeed = useMemo(
    () => calculatePlayerStats(currentPlayer?.abilityLevels ?? createEmptyAbilityLevels()).moveSpeed,
    [currentPlayer?.abilityLevels],
  );
  const fireCooldownMs = useMemo(
    () => calculatePlayerStats(currentPlayer?.abilityLevels ?? createEmptyAbilityLevels()).fireCooldownMs,
    [currentPlayer?.abilityLevels],
  );

  useEffect(() => {
    if (!currentPlayer) {
      return;
    }

    const nextTransform = {
      position: { ...currentPlayer.transform.position },
      yaw: currentPlayer.transform.yaw,
      pitch: currentPlayer.transform.pitch,
    };

    if (!transformRef.current) {
      transformRef.current = nextTransform;
      initializedRef.current = true;
      return;
    }

    const current = transformRef.current;
    const drift = vec3DistanceSquared(current.position, nextTransform.position);
    if (drift > 9 || !enabled || !currentPlayer.alive) {
      transformRef.current = nextTransform;
      return;
    }

    if (drift > 0.3) {
      current.position.x += (nextTransform.position.x - current.position.x) * 0.18;
      current.position.y = nextTransform.position.y;
      current.position.z += (nextTransform.position.z - current.position.z) * 0.18;
    }
  }, [currentPlayer, enabled]);

  useEffect(() => {
    const handlePointerLock = () => {
      const locked = document.pointerLockElement === gl.domElement;
      pointerLockedRef.current = locked;
      onPointerLockChange(locked);
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!pointerLockedRef.current || !transformRef.current) {
        return;
      }

      transformRef.current.yaw -= event.movementX * 0.0026;
      transformRef.current.pitch = THREE.MathUtils.clamp(
        transformRef.current.pitch - event.movementY * 0.0022,
        -1.1,
        1.05,
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      keysRef.current[event.code] = true;
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      keysRef.current[event.code] = false;
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (event.button === 0) {
        firingRef.current = true;
      }
    };

    const handleMouseUp = (event: MouseEvent) => {
      if (event.button === 0) {
        firingRef.current = false;
      }
    };

    document.addEventListener("pointerlockchange", handlePointerLock);
    document.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("pointerlockchange", handlePointerLock);
      document.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [gl.domElement, onPointerLockChange]);

  useEffect(() => {
    if (!enabled) {
      firingRef.current = false;
    }
  }, [enabled]);

  useFrame((_, delta) => {
    if (!transformRef.current) {
      return;
    }

    const transform = transformRef.current;

    if (enabled && currentPlayer?.alive && pointerLockedRef.current) {
      const forward = new THREE.Vector3(Math.sin(transform.yaw), 0, -Math.cos(transform.yaw));
      const right = new THREE.Vector3(Math.cos(transform.yaw), 0, Math.sin(transform.yaw));

      const movement = new THREE.Vector3();
      if (keysRef.current.KeyW) movement.add(forward);
      if (keysRef.current.KeyS) movement.sub(forward);
      if (keysRef.current.KeyD) movement.add(right);
      if (keysRef.current.KeyA) movement.sub(right);

      if (movement.lengthSq() > 0) {
        movement.normalize().multiplyScalar(moveSpeed * delta);
        const attempted = {
          x: transform.position.x + movement.x,
          y: 0,
          z: transform.position.z + movement.z,
        };
        transform.position = resolveArenaCollision(transform.position, attempted, PLAYER_RADIUS);
      }

      if (firingRef.current) {
        const now = performance.now();
        if (now - lastShotAtRef.current >= fireCooldownMs) {
          lastShotAtRef.current = now;
          onShoot();
        }
      }
    }

    camera.rotation.order = "YXZ";
    camera.rotation.y = transform.yaw;
    camera.rotation.x = transform.pitch;
    camera.position.set(transform.position.x, EYE_HEIGHT, transform.position.z);

    if (initializedRef.current) {
      onTransformChange({
        position: { ...transform.position },
        yaw: transform.yaw,
        pitch: transform.pitch,
      });
    }
  });

  return null;
}

export function ArenaScene({
  snapshot,
  currentPlayer,
  playerId,
  onTransformChange,
  onShoot,
  onPointerLockChange,
}: ArenaSceneProps) {
  return (
    <Canvas
      className="arena-canvas"
      camera={{ fov: 74, near: 0.1, far: 150 }}
      onCreated={({ gl }) => {
        gl.setPixelRatio(Math.min(window.devicePixelRatio, 1.7));
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.requestPointerLock();
      }}
      shadows
    >
      <ArenaMeshes />

      <CameraController
        currentPlayer={currentPlayer}
        enabled={snapshot?.phase === "playing" && Boolean(currentPlayer?.alive)}
        onTransformChange={onTransformChange}
        onShoot={onShoot}
        onPointerLockChange={onPointerLockChange}
      />

      {snapshot?.players
        .filter((player) => player.id !== playerId)
        .map((player) => <RemotePlayer key={player.id} player={player} />)}

      {snapshot ? <BulletMeshes snapshot={snapshot} /> : null}
    </Canvas>
  );
}
