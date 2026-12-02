import type { RoomStatus } from "./database.types";

export const LOBBY_TIMEOUT_MS = 30 * 60 * 1000;

export function isLobbyExpired(
  status: RoomStatus,
  createdAt: string,
  now = Date.now(),
) {
  return status === "lobby" && Date.parse(createdAt) + LOBBY_TIMEOUT_MS <= now;
}

export function getLobbyMinutesRemaining(createdAt: string, now = Date.now()) {
  return Math.max(
    0,
    Math.ceil((Date.parse(createdAt) + LOBBY_TIMEOUT_MS - now) / 60_000),
  );
}
