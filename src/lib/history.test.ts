import { describe, expect, it } from "vitest";
import { buildHistoryPreviews } from "./history";

describe("buildHistoryPreviews", () => {
  it("orders all rooms newest-first and keeps at most the three newest public rounds", () => {
    const rooms = [
      { id: "old", code: "1000", created_at: "2026-01-01T00:00:00Z" },
      { id: "new", code: "2000", created_at: "2026-02-01T00:00:00Z" },
    ];
    const rounds = [
      {
        id: "old-1",
        room_id: "old",
        number: 1,
        status: "done" as const,
        setter_player_id: "p1",
        title: "old 1",
        options: [],
      },
      {
        id: "old-2",
        room_id: "old",
        number: 2,
        status: "revealed" as const,
        setter_player_id: "p1",
        title: "old 2",
        options: [],
      },
      {
        id: "new-1",
        room_id: "new",
        number: 1,
        status: "done" as const,
        setter_player_id: "p1",
        title: "new 1",
        options: [],
      },
      {
        id: "new-2",
        room_id: "new",
        number: 2,
        status: "done" as const,
        setter_player_id: "p1",
        title: "new 2",
        options: [],
      },
      {
        id: "new-3",
        room_id: "new",
        number: 3,
        status: "revealed" as const,
        setter_player_id: "p1",
        title: "new 3",
        options: [],
      },
      {
        id: "new-4",
        room_id: "new",
        number: 4,
        status: "done" as const,
        setter_player_id: "p1",
        title: "new 4",
        options: [],
      },
      {
        id: "new-5",
        room_id: "new",
        number: 5,
        status: "picking" as const,
        setter_player_id: "p1",
        title: "new 5",
        options: [],
      },
    ];

    expect(
      buildHistoryPreviews(rooms, rounds).map((game) => game.room.id),
    ).toEqual(["new", "old"]);
    expect(
      buildHistoryPreviews(rooms, rounds)[0].rounds.map(
        (round) => round.number,
      ),
    ).toEqual([4, 3, 2]);
  });
});
