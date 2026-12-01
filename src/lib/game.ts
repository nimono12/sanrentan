import type { RoomStatus, Tables } from "./database.types";
import { calculateScore, type Ranking } from "./scoring";

export type GamePhase = "lobby" | "topic" | "picking" | "revealed" | "finished";
export type PlayerRow = Pick<
  Tables<"players">,
  "id" | "name" | "seat" | "user_id"
>;
export type RoundRow = Pick<
  Tables<"rounds">,
  | "id"
  | "number"
  | "setter_player_id"
  | "status"
  | "title"
  | "options"
  | "odai_id"
>;
export type PickRow = Pick<
  Tables<"picks">,
  "round_id" | "player_id" | "ranking"
>;

function toRanking(values: number[]): Ranking | null {
  if (values.length !== 3) return null;
  return [values[0], values[1], values[2]];
}

export function getGamePhase(
  roomStatus: RoomStatus,
  rounds: readonly RoundRow[],
): GamePhase {
  if (roomStatus === "finished") return "finished";
  if (roomStatus === "lobby") return "lobby";

  const latestRound = [...rounds].sort((a, b) => b.number - a.number)[0];
  if (!latestRound || latestRound.status === "done") return "topic";
  return latestRound.status;
}

export function getTopicSetter(
  players: readonly PlayerRow[],
  rounds: readonly RoundRow[],
): PlayerRow | null {
  const orderedPlayers = [...players].sort((a, b) => a.seat - b.seat);
  if (orderedPlayers.length === 0) return null;

  const latestRound = [...rounds].sort((a, b) => b.number - a.number)[0];
  if (!latestRound) return orderedPlayers[0];

  const previousSetterIndex = orderedPlayers.findIndex(
    (player) => player.id === latestRound.setter_player_id,
  );
  if (previousSetterIndex < 0) return orderedPlayers[0];
  return orderedPlayers[(previousSetterIndex + 1) % orderedPlayers.length];
}

export type ScoreRow = {
  playerId: string;
  role: string;
  points: number;
  hasPick: boolean;
};

export function getRoundScores(
  players: readonly PlayerRow[],
  round: RoundRow,
  picks: readonly PickRow[],
): ScoreRow[] {
  const roundPicks = picks.filter((pick) => pick.round_id === round.id);
  const answer = roundPicks.find(
    (pick) => pick.player_id === round.setter_player_id,
  );
  if (!answer) return [];
  const answerRanking = toRanking(answer.ranking);
  if (!answerRanking) return [];

  const byPlayer = new Map(
    roundPicks.map((pick) => [pick.player_id, pick.ranking]),
  );
  return players.map((player) => {
    const ranking = byPlayer.get(player.id);
    if (!ranking)
      return { playerId: player.id, role: "未提出", points: 0, hasPick: false };
    const guessRanking = toRanking(ranking);
    if (!guessRanking)
      return {
        playerId: player.id,
        role: "無効な回答",
        points: 0,
        hasPick: true,
      };

    const result = calculateScore(
      answerRanking,
      guessRanking,
      player.id === round.setter_player_id,
    );
    return {
      playerId: player.id,
      role: result.name,
      points: result.points,
      hasPick: true,
    };
  });
}

export function getTotalScores(
  players: readonly PlayerRow[],
  rounds: readonly RoundRow[],
  picks: readonly PickRow[],
): Map<string, number> {
  const totals = new Map(players.map((player) => [player.id, 0]));
  const closedRounds = rounds.filter((round) => round.status !== "picking");

  for (const round of closedRounds) {
    for (const row of getRoundScores(players, round, picks)) {
      totals.set(row.playerId, (totals.get(row.playerId) ?? 0) + row.points);
    }
  }

  return totals;
}
