import type { Tables } from "./database.types";

export type HistoryRoom = Pick<Tables<"rooms">, "id" | "code" | "created_at">;
export type HistoryRound = Pick<
  Tables<"rounds">,
  | "id"
  | "room_id"
  | "number"
  | "status"
  | "setter_player_id"
  | "title"
  | "options"
>;

export function buildHistoryPreviews(
  rooms: readonly HistoryRoom[],
  rounds: readonly HistoryRound[],
  previewLimit = 3,
) {
  const roundsByRoom = new Map<string, HistoryRound[]>();
  for (const round of rounds) {
    if (round.status === "picking") continue;
    const roomRounds = roundsByRoom.get(round.room_id) ?? [];
    roomRounds.push(round);
    roundsByRoom.set(round.room_id, roomRounds);
  }

  return rooms
    .map((room) => ({
      room,
      rounds: [...(roundsByRoom.get(room.id) ?? [])]
        .sort((left, right) => right.number - left.number)
        .slice(0, previewLimit),
    }))
    .filter((game) => game.rounds.length > 0)
    .sort(
      (left, right) =>
        Date.parse(right.room.created_at) - Date.parse(left.room.created_at),
    );
}
