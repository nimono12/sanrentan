import { describe, expect, it } from "vitest";
import {
  getLobbyMinutesRemaining,
  isLobbyExpired,
  LOBBY_TIMEOUT_MS,
} from "./roomLifecycle";

const createdAt = "2026-12-02T10:00:00.000Z";
const createdAtMs = Date.parse(createdAt);

describe("lobby expiry", () => {
  it("expires a lobby at 30 minutes but does not expire an active game", () => {
    expect(
      isLobbyExpired("lobby", createdAt, createdAtMs + LOBBY_TIMEOUT_MS - 1),
    ).toBe(false);
    expect(
      isLobbyExpired("lobby", createdAt, createdAtMs + LOBBY_TIMEOUT_MS),
    ).toBe(true);
    expect(
      isLobbyExpired("playing", createdAt, createdAtMs + LOBBY_TIMEOUT_MS),
    ).toBe(false);
    expect(
      isLobbyExpired("finished", createdAt, createdAtMs + LOBBY_TIMEOUT_MS),
    ).toBe(false);
  });

  it("shows a rounded-up remaining minute count", () => {
    expect(getLobbyMinutesRemaining(createdAt, createdAtMs)).toBe(30);
    expect(
      getLobbyMinutesRemaining(createdAt, createdAtMs + 29 * 60_000 + 1),
    ).toBe(1);
    expect(
      getLobbyMinutesRemaining(createdAt, createdAtMs + LOBBY_TIMEOUT_MS),
    ).toBe(0);
  });
});
