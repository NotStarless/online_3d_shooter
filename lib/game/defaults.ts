import type { RoomSettings } from "./types";

export const DEFAULT_SETTINGS: RoomSettings = {
  livesPerRound: 3,
  roundSeconds: 75,
  totalRounds: 5,
};

export const PLAYER_COLORS = [
  "#ff7b72",
  "#74c0fc",
  "#ffd166",
  "#8ce99a",
  "#f4a261",
  "#b197fc",
  "#ff9f1c",
  "#90e0ef",
];

export const ROUND_COUNTDOWN_MS = 3500;
export const RESPAWN_DELAY_MS = 1800;
export const DRAFT_DURATION_MS = 20000;
