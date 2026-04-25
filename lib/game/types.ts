export type AbilityId = "damage" | "rapid" | "vitality" | "speed";

export type Phase = "lobby" | "countdown" | "playing" | "draft" | "gameover";

export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type TransformState = {
  position: Vec3;
  yaw: number;
  pitch: number;
};

export type RoomSettings = {
  livesPerRound: number;
  roundSeconds: number;
  totalRounds: number;
};

export type AbilityLevels = Record<AbilityId, number>;

export type AbilityOffer = {
  id: AbilityId;
  label: string;
  level: number;
  maxLevel: number;
  description: string;
};

export type PublicPlayerState = {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  isHost: boolean;
  score: number;
  kills: number;
  deaths: number;
  alive: boolean;
  livesLeft: number;
  health: number;
  maxHealth: number;
  abilityLevels: AbilityLevels;
  transform: TransformState;
  respawnAt: number | null;
  offeredAbilities: AbilityOffer[];
  selectedAbilityId: AbilityId | null;
};

export type PublicBulletState = {
  id: string;
  ownerId: string;
  position: Vec3;
  previousPosition: Vec3;
};

export type PublicRoomState = {
  roomId: string;
  phase: Phase;
  settings: RoomSettings;
  currentRound: number;
  hostId: string | null;
  roundWinnerId: string | null;
  roundEndsAt: number | null;
  countdownEndsAt: number | null;
  draftEndsAt: number | null;
  updatedAt: number;
  message: string | null;
  players: PublicPlayerState[];
  bullets: PublicBulletState[];
};

export type ClientMessage =
  | {
      type: "join";
      name: string;
    }
  | {
      type: "host/update-settings";
      settings: RoomSettings;
    }
  | {
      type: "host/start-match";
    }
  | {
      type: "player/update-transform";
      transform: TransformState;
    }
  | {
      type: "player/shoot";
    }
  | {
      type: "player/select-ability";
      abilityId: AbilityId;
    };

export type ServerMessage =
  | {
      type: "joined";
      playerId: string;
    }
  | {
      type: "snapshot";
      state: PublicRoomState;
    }
  | {
      type: "error";
      message: string;
    };
