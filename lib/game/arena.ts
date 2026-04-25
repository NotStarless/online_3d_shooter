import type { TransformState, Vec3 } from "./types";

export type ArenaObstacle = {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
};

export const ARENA_LIMIT = 28;
export const PLAYER_RADIUS = 0.85;
export const EYE_HEIGHT = 1.55;

export const SPAWN_POINTS: Vec3[] = [
  { x: -20, y: 0, z: -20 },
  { x: 20, y: 0, z: -20 },
  { x: -20, y: 0, z: 20 },
  { x: 20, y: 0, z: 20 },
  { x: 0, y: 0, z: -22 },
  { x: 0, y: 0, z: 22 },
  { x: -22, y: 0, z: 0 },
  { x: 22, y: 0, z: 0 },
];

export const ARENA_OBSTACLES: ArenaObstacle[] = [
  { id: "center", x: 0, z: 0, width: 7, depth: 7, height: 4.5 },
  { id: "north", x: 0, z: -14, width: 12, depth: 3, height: 3 },
  { id: "south", x: 0, z: 14, width: 12, depth: 3, height: 3 },
  { id: "west", x: -14, z: 0, width: 3, depth: 12, height: 3 },
  { id: "east", x: 14, z: 0, width: 3, depth: 12, height: 3 },
  { id: "north-west", x: -11, z: -11, width: 4, depth: 4, height: 2.5 },
  { id: "north-east", x: 11, z: -11, width: 4, depth: 4, height: 2.5 },
  { id: "south-west", x: -11, z: 11, width: 4, depth: 4, height: 2.5 },
  { id: "south-east", x: 11, z: 11, width: 4, depth: 4, height: 2.5 },
];

export function cloneVec3(vector: Vec3): Vec3 {
  return { x: vector.x, y: vector.y, z: vector.z };
}

export function transformFromPosition(position: Vec3): TransformState {
  return {
    position: cloneVec3(position),
    yaw: 0,
    pitch: 0,
  };
}

export function vec3DistanceSquared(a: Vec3, b: Vec3) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function getForwardVector(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cosPitch,
    y: Math.sin(-pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function circleIntersectsObstacle(position: Vec3, radius: number, obstacle: ArenaObstacle) {
  const nearestX = clamp(position.x, obstacle.x - obstacle.width / 2, obstacle.x + obstacle.width / 2);
  const nearestZ = clamp(position.z, obstacle.z - obstacle.depth / 2, obstacle.z + obstacle.depth / 2);
  const dx = position.x - nearestX;
  const dz = position.z - nearestZ;
  return dx * dx + dz * dz < radius * radius;
}

export function isInsideArena(position: Vec3, radius = 0) {
  return (
    position.x >= -ARENA_LIMIT + radius &&
    position.x <= ARENA_LIMIT - radius &&
    position.z >= -ARENA_LIMIT + radius &&
    position.z <= ARENA_LIMIT - radius
  );
}

export function resolveArenaCollision(previous: Vec3, attempted: Vec3, radius = PLAYER_RADIUS): Vec3 {
  const bounded = {
    x: clamp(attempted.x, -ARENA_LIMIT + radius, ARENA_LIMIT - radius),
    y: attempted.y,
    z: clamp(attempted.z, -ARENA_LIMIT + radius, ARENA_LIMIT - radius),
  };

  let resolved = cloneVec3(previous);

  const moveX = { x: bounded.x, y: bounded.y, z: previous.z };
  if (!ARENA_OBSTACLES.some((obstacle) => circleIntersectsObstacle(moveX, radius, obstacle))) {
    resolved.x = moveX.x;
  }

  const moveZ = { x: resolved.x, y: bounded.y, z: bounded.z };
  if (!ARENA_OBSTACLES.some((obstacle) => circleIntersectsObstacle(moveZ, radius, obstacle))) {
    resolved.z = moveZ.z;
  }

  return resolved;
}

function pointInObstacle(position: Vec3, obstacle: ArenaObstacle, padding = 0) {
  return (
    position.x >= obstacle.x - obstacle.width / 2 - padding &&
    position.x <= obstacle.x + obstacle.width / 2 + padding &&
    position.z >= obstacle.z - obstacle.depth / 2 - padding &&
    position.z <= obstacle.z + obstacle.depth / 2 + padding
  );
}

export function segmentHitsArena(from: Vec3, to: Vec3) {
  if (!isInsideArena(to)) {
    return true;
  }

  const steps = Math.max(2, Math.ceil(Math.sqrt(vec3DistanceSquared(from, to)) / 0.35));

  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const sample = {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      z: from.z + (to.z - from.z) * t,
    };

    if (ARENA_OBSTACLES.some((obstacle) => pointInObstacle(sample, obstacle, 0.2))) {
      return true;
    }
  }

  return false;
}

export function distancePointToSegmentSquared(point: Vec3, start: Vec3, end: Vec3) {
  const segment = {
    x: end.x - start.x,
    y: end.y - start.y,
    z: end.z - start.z,
  };

  const lengthSquared = segment.x * segment.x + segment.y * segment.y + segment.z * segment.z;
  if (lengthSquared === 0) {
    return vec3DistanceSquared(point, start);
  }

  const t = clamp(
    ((point.x - start.x) * segment.x + (point.y - start.y) * segment.y + (point.z - start.z) * segment.z) /
      lengthSquared,
    0,
    1,
  );

  const projection = {
    x: start.x + segment.x * t,
    y: start.y + segment.y * t,
    z: start.z + segment.z * t,
  };

  return vec3DistanceSquared(point, projection);
}
