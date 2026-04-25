import type * as Party from "partykit/server";
import {
  BASE_STATS,
  calculatePlayerStats,
  createEmptyAbilityLevels,
  rollAbilityOffers,
} from "../lib/game/abilities";
import {
  EYE_HEIGHT,
  PLAYER_RADIUS,
  SPAWN_POINTS,
  cloneVec3,
  distancePointToSegmentSquared,
  getForwardVector,
  resolveArenaCollision,
  segmentHitsArena,
  transformFromPosition,
} from "../lib/game/arena";
import { DEFAULT_SETTINGS, DRAFT_DURATION_MS, PLAYER_COLORS, RESPAWN_DELAY_MS, ROUND_COUNTDOWN_MS } from "../lib/game/defaults";
import type {
  AbilityId,
  AbilityOffer,
  ClientMessage,
  PublicBulletState,
  PublicPlayerState,
  PublicRoomState,
  RoomSettings,
  ServerMessage,
  TransformState,
  Vec3,
} from "../lib/game/types";

type RuntimeBullet = PublicBulletState & {
  velocity: Vec3;
  damage: number;
  expiresAt: number;
};

type RuntimePlayer = PublicPlayerState & {
  nextFireAt: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function sanitizeName(name: string) {
  const trimmed = name.replace(/\s+/g, " ").trim();
  return (trimmed || "Guest").slice(0, 18);
}

function clampSettings(settings: RoomSettings): RoomSettings {
  return {
    livesPerRound: clamp(settings.livesPerRound, 1, 7),
    roundSeconds: clamp(settings.roundSeconds, 20, 180),
    totalRounds: clamp(settings.totalRounds, 1, 12),
  };
}

function shuffle<T>(values: T[]) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

export default class GameRoom implements Party.Server {
  private readonly players = new Map<string, RuntimePlayer>();
  private bullets: RuntimeBullet[] = [];
  private settings: RoomSettings = { ...DEFAULT_SETTINGS };
  private phase: PublicRoomState["phase"] = "lobby";
  private currentRound = 0;
  private hostId: string | null = null;
  private roundWinnerId: string | null = null;
  private roundEndsAt: number | null = null;
  private countdownEndsAt: number | null = null;
  private draftEndsAt: number | null = null;
  private message: string | null = "Waiting in lobby";
  private loopHandle: ReturnType<typeof setInterval> | null = null;
  private lastTick = Date.now();

  constructor(readonly room: Party.Room) {}

  onStart() {
    this.ensureLoop();
  }

  onConnect(connection: Party.Connection) {
    this.ensureLoop();
    connection.send(JSON.stringify({ type: "joined", playerId: connection.id } satisfies ServerMessage));
    this.broadcastSnapshot();
  }

  onClose(connection: Party.Connection) {
    const player = this.players.get(connection.id);
    if (!player) {
      return;
    }

    player.connected = false;
    player.alive = false;
    player.health = 0;
    player.livesLeft = 0;
    player.respawnAt = null;

    if (this.hostId === player.id) {
      this.hostId = this.getConnectedPlayers()[0]?.id ?? null;
      if (this.hostId) {
        const nextHost = this.players.get(this.hostId);
        if (nextHost) {
          nextHost.isHost = true;
        }
      }
    }

    this.evaluateRoundEnd();
    this.broadcastSnapshot();
  }

  onMessage(message: string | ArrayBuffer | ArrayBufferView, sender: Party.Connection) {
    const parsed = JSON.parse(String(message)) as ClientMessage;

    switch (parsed.type) {
      case "join":
        this.handleJoin(sender.id, parsed.name);
        break;
      case "host/update-settings":
        this.handleSettingsUpdate(sender.id, parsed.settings);
        break;
      case "host/start-match":
        this.handleStartMatch(sender.id);
        break;
      case "player/update-transform":
        this.handleTransformUpdate(sender.id, parsed.transform);
        break;
      case "player/shoot":
        this.handleShoot(sender.id);
        break;
      case "player/select-ability":
        this.handleAbilitySelect(sender.id, parsed.abilityId);
        break;
      default:
        break;
    }
  }

  onRequest() {
    return new Response(`Arena room ${this.room.id} is running.`, {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  private ensureLoop() {
    if (this.loopHandle) {
      return;
    }

    this.lastTick = Date.now();
    this.loopHandle = setInterval(() => this.tick(), 50);
  }

  private tick() {
    const now = Date.now();
    const deltaSeconds = Math.min(0.08, (now - this.lastTick) / 1000);
    this.lastTick = now;

    if (this.phase === "countdown" && this.countdownEndsAt && now >= this.countdownEndsAt) {
      this.phase = "playing";
      this.countdownEndsAt = null;
      this.roundEndsAt = now + this.settings.roundSeconds * 1000;
      this.message = `Round ${this.currentRound} live`;
    }

    if (this.phase === "playing") {
      this.updateBullets(deltaSeconds, now);
      this.updateRespawns(now);

      if (this.roundEndsAt && now >= this.roundEndsAt) {
        this.finishRound(null, "Time is up.");
      } else {
        this.evaluateRoundEnd();
      }
    }

    if (this.phase === "draft" && this.draftEndsAt && now >= this.draftEndsAt) {
      this.autoPickDrafts();
      this.beginRound();
    }

    this.broadcastSnapshot();
  }

  private handleJoin(playerId: string, name: string) {
    const existing = this.players.get(playerId);

    if (existing) {
      existing.connected = true;
      existing.name = sanitizeName(name);
      this.broadcastSnapshot();
      return;
    }

    const player: RuntimePlayer = {
      id: playerId,
      name: sanitizeName(name),
      color: PLAYER_COLORS[this.players.size % PLAYER_COLORS.length],
      connected: true,
      isHost: this.hostId === null,
      score: 0,
      kills: 0,
      deaths: 0,
      alive: false,
      livesLeft: 0,
      health: 0,
      maxHealth: BASE_STATS.health,
      abilityLevels: createEmptyAbilityLevels(),
      transform: transformFromPosition({ x: 0, y: 0, z: 0 }),
      respawnAt: null,
      offeredAbilities: [],
      selectedAbilityId: null,
      nextFireAt: 0,
    };

    this.players.set(playerId, player);

    if (!this.hostId) {
      this.hostId = playerId;
    }

    this.message = "Waiting in lobby";
    this.broadcastSnapshot();
  }

  private handleSettingsUpdate(playerId: string, settings: RoomSettings) {
    if (playerId !== this.hostId || this.phase !== "lobby") {
      return;
    }

    this.settings = clampSettings(settings);
    this.broadcastSnapshot();
  }

  private handleStartMatch(playerId: string) {
    if (playerId !== this.hostId) {
      return;
    }

    if (this.getConnectedPlayers().length < 2) {
      this.sendError(playerId, "At least two connected players are required.");
      return;
    }

    this.resetMatch();
    this.beginRound();
  }

  private resetMatch() {
    this.phase = "lobby";
    this.currentRound = 0;
    this.roundEndsAt = null;
    this.countdownEndsAt = null;
    this.draftEndsAt = null;
    this.roundWinnerId = null;
    this.bullets = [];

    for (const player of this.players.values()) {
      player.score = 0;
      player.kills = 0;
      player.deaths = 0;
      player.abilityLevels = createEmptyAbilityLevels();
      player.offeredAbilities = [];
      player.selectedAbilityId = null;
      player.alive = false;
      player.livesLeft = 0;
      player.health = 0;
      player.maxHealth = BASE_STATS.health;
      player.respawnAt = null;
      player.nextFireAt = 0;
    }
  }

  private beginRound() {
    this.phase = "countdown";
    this.currentRound += 1;
    this.roundWinnerId = null;
    this.roundEndsAt = null;
    this.draftEndsAt = null;
    this.countdownEndsAt = Date.now() + ROUND_COUNTDOWN_MS;
    this.bullets = [];
    this.message = `Round ${this.currentRound} starting`;

    const activePlayers = shuffle(this.getConnectedPlayers());
    const shuffledSpawns = shuffle(SPAWN_POINTS);

    activePlayers.forEach((player, index) => {
      const stats = calculatePlayerStats(player.abilityLevels);
      const spawn = shuffledSpawns[index % shuffledSpawns.length];
      player.transform = transformFromPosition(spawn);
      player.alive = true;
      player.livesLeft = this.settings.livesPerRound;
      player.health = stats.maxHealth;
      player.maxHealth = stats.maxHealth;
      player.respawnAt = null;
      player.offeredAbilities = [];
      player.selectedAbilityId = null;
      player.nextFireAt = 0;
    });

    for (const player of this.players.values()) {
      if (!player.connected) {
        player.alive = false;
        player.livesLeft = 0;
        player.health = 0;
        player.maxHealth = calculatePlayerStats(player.abilityLevels).maxHealth;
      }
    }
  }

  private handleTransformUpdate(playerId: string, transform: TransformState) {
    if (this.phase !== "playing") {
      return;
    }

    const player = this.players.get(playerId);
    if (!player || !player.alive) {
      return;
    }

    const sanitized = resolveArenaCollision(
      player.transform.position,
      {
        x: clamp(transform.position.x, -40, 40),
        y: 0,
        z: clamp(transform.position.z, -40, 40),
      },
      PLAYER_RADIUS,
    );

    player.transform = {
      position: cloneVec3(sanitized),
      yaw: transform.yaw,
      pitch: clamp(transform.pitch, -1.1, 1.05),
    };
  }

  private handleShoot(playerId: string) {
    if (this.phase !== "playing") {
      return;
    }

    const player = this.players.get(playerId);
    if (!player || !player.alive) {
      return;
    }

    const now = Date.now();
    const stats = calculatePlayerStats(player.abilityLevels);
    if (now < player.nextFireAt) {
      return;
    }

    player.nextFireAt = now + stats.fireCooldownMs;

    const direction = getForwardVector(player.transform.yaw, player.transform.pitch);
    const origin = {
      x: player.transform.position.x + direction.x * 1.2,
      y: EYE_HEIGHT + direction.y * 0.4,
      z: player.transform.position.z + direction.z * 1.2,
    };

    const bullet: RuntimeBullet = {
      id: `${playerId}-${now}-${Math.random().toString(36).slice(2, 7)}`,
      ownerId: playerId,
      position: cloneVec3(origin),
      previousPosition: cloneVec3(origin),
      velocity: {
        x: direction.x * stats.bulletSpeed,
        y: direction.y * stats.bulletSpeed,
        z: direction.z * stats.bulletSpeed,
      },
      damage: stats.damage,
      expiresAt: now + stats.bulletLifetimeMs,
    };

    this.bullets.push(bullet);
  }

  private handleAbilitySelect(playerId: string, abilityId: AbilityId) {
    if (this.phase !== "draft") {
      return;
    }

    const player = this.players.get(playerId);
    if (!player || player.selectedAbilityId) {
      return;
    }

    const offer = player.offeredAbilities.find((entry) => entry.id === abilityId);
    if (!offer) {
      return;
    }

    player.abilityLevels[abilityId] += 1;
    player.selectedAbilityId = abilityId;
    player.maxHealth = calculatePlayerStats(player.abilityLevels).maxHealth;

    if (this.getConnectedPlayers().every((entry) => entry.selectedAbilityId || entry.offeredAbilities.length === 0)) {
      this.beginRound();
    }
  }

  private updateBullets(deltaSeconds: number, now: number) {
    const nextBullets: RuntimeBullet[] = [];

    for (const bullet of this.bullets) {
      if (now >= bullet.expiresAt) {
        continue;
      }

      const nextPosition = {
        x: bullet.position.x + bullet.velocity.x * deltaSeconds,
        y: bullet.position.y + bullet.velocity.y * deltaSeconds,
        z: bullet.position.z + bullet.velocity.z * deltaSeconds,
      };

      if (segmentHitsArena(bullet.position, nextPosition)) {
        continue;
      }

      let didHitPlayer = false;

      for (const player of this.players.values()) {
        if (!player.alive || player.id === bullet.ownerId) {
          continue;
        }

        const bodyCenter = {
          x: player.transform.position.x,
          y: EYE_HEIGHT - 0.15,
          z: player.transform.position.z,
        };

        const hitDistanceSquared = distancePointToSegmentSquared(bodyCenter, bullet.position, nextPosition);
        if (hitDistanceSquared <= 1.2 * 1.2) {
          didHitPlayer = true;
          this.applyDamage(player.id, bullet.ownerId, bullet.damage, now);
          break;
        }
      }

      if (didHitPlayer) {
        continue;
      }

      nextBullets.push({
        ...bullet,
        previousPosition: cloneVec3(bullet.position),
        position: nextPosition,
      });
    }

    this.bullets = nextBullets;
  }

  private applyDamage(targetId: string, attackerId: string, damage: number, now: number) {
    const target = this.players.get(targetId);
    if (!target || !target.alive) {
      return;
    }

    target.health = Math.max(0, target.health - damage);

    if (target.health > 0) {
      return;
    }

    target.deaths += 1;
    target.livesLeft -= 1;
    target.alive = false;

    const attacker = this.players.get(attackerId);
    if (attacker && attacker.id !== target.id) {
      attacker.score += 1;
      attacker.kills += 1;
      this.message = `${attacker.name} dropped ${target.name}`;
    } else {
      this.message = `${target.name} was eliminated`;
    }

    if (target.livesLeft > 0) {
      target.respawnAt = now + RESPAWN_DELAY_MS;
    } else {
      target.respawnAt = null;
    }
  }

  private updateRespawns(now: number) {
    const openSpawns = shuffle(SPAWN_POINTS);

    for (const player of this.players.values()) {
      if (!player.connected || player.alive || !player.respawnAt || now < player.respawnAt || player.livesLeft <= 0) {
        continue;
      }

      const spawn = openSpawns[Math.floor(Math.random() * openSpawns.length)];
      const stats = calculatePlayerStats(player.abilityLevels);
      player.transform = transformFromPosition(spawn);
      player.health = stats.maxHealth;
      player.maxHealth = stats.maxHealth;
      player.alive = true;
      player.respawnAt = null;
      this.message = `${player.name} respawned`;
    }
  }

  private evaluateRoundEnd() {
    if (this.phase !== "playing") {
      return;
    }

    const contenders = this.getConnectedPlayers().filter((player) => player.livesLeft > 0);
    if (contenders.length > 1) {
      return;
    }

    const winner = contenders[0] ?? null;
    this.finishRound(winner?.id ?? null, winner ? `${winner.name} wins the round.` : "Round drawn.");
  }

  private finishRound(winnerId: string | null, message: string) {
    if (this.phase !== "playing") {
      return;
    }

    this.phase = this.currentRound >= this.settings.totalRounds ? "gameover" : "draft";
    this.roundWinnerId = winnerId;
    this.roundEndsAt = null;
    this.countdownEndsAt = null;
    this.message = message;
    this.bullets = [];

    for (const player of this.players.values()) {
      player.alive = false;
      player.health = Math.max(0, player.health);
      player.respawnAt = null;
    }

    if (this.phase === "draft") {
      this.draftEndsAt = Date.now() + DRAFT_DURATION_MS;

      for (const player of this.getConnectedPlayers()) {
        const offers = rollAbilityOffers(player.abilityLevels, Math.random);
        player.offeredAbilities = offers;
        player.selectedAbilityId = null;
      }

      if (this.getConnectedPlayers().every((player) => player.offeredAbilities.length === 0)) {
        this.beginRound();
      }
    } else {
      this.draftEndsAt = null;
    }
  }

  private autoPickDrafts() {
    for (const player of this.getConnectedPlayers()) {
      if (player.selectedAbilityId || player.offeredAbilities.length === 0) {
        continue;
      }

      const fallback = player.offeredAbilities[0];
      player.abilityLevels[fallback.id] += 1;
      player.selectedAbilityId = fallback.id;
    }
  }

  private getConnectedPlayers() {
    return [...this.players.values()].filter((player) => player.connected);
  }

  private sendError(playerId: string, message: string) {
    this.room.getConnection(playerId)?.send(JSON.stringify({ type: "error", message } satisfies ServerMessage));
  }

  private toPublicState(): PublicRoomState {
    return {
      roomId: this.room.id,
      phase: this.phase,
      settings: this.settings,
      currentRound: this.currentRound,
      hostId: this.hostId,
      roundWinnerId: this.roundWinnerId,
      roundEndsAt: this.roundEndsAt,
      countdownEndsAt: this.countdownEndsAt,
      draftEndsAt: this.draftEndsAt,
      updatedAt: Date.now(),
      message: this.message,
      players: [...this.players.values()].map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        connected: player.connected,
        isHost: player.id === this.hostId,
        score: player.score,
        kills: player.kills,
        deaths: player.deaths,
        alive: player.alive,
        livesLeft: player.livesLeft,
        health: player.health,
        maxHealth: player.maxHealth,
        abilityLevels: player.abilityLevels,
        transform: player.transform,
        respawnAt: player.respawnAt,
        offeredAbilities: player.offeredAbilities,
        selectedAbilityId: player.selectedAbilityId,
      })),
      bullets: this.bullets.map((bullet) => ({
        id: bullet.id,
        ownerId: bullet.ownerId,
        position: bullet.position,
        previousPosition: bullet.previousPosition,
      })),
    };
  }

  private broadcastSnapshot() {
    this.room.broadcast(
      JSON.stringify({
        type: "snapshot",
        state: this.toPublicState(),
      } satisfies ServerMessage),
    );
  }
}
