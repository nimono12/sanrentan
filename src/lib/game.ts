import type { RoomStatus, Tables } from "./database.types";
import { calculateScore, type Ranking } from "./scoring";

export type GamePhase = "lobby" | "topic" | "picking" | "revealed" | "finished";
export type PlayerRow = Pick<
  Tables<"players">,
  "id" | "name" | "seat" | "user_id" | "is_active"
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

export function getSetterPick(
  round: RoundRow,
  picks: readonly PickRow[],
): PickRow | undefined {
  return picks.find(
    (pick) =>
      pick.round_id === round.id && pick.player_id === round.setter_player_id,
  );
}

export function getActivePlayers(players: readonly PlayerRow[]) {
  return players.filter((player) => player.is_active);
}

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
  const activePlayers = orderedPlayers.filter((player) => player.is_active);
  if (activePlayers.length === 0) return null;

  const latestRound = [...rounds].sort((a, b) => b.number - a.number)[0];
  if (!latestRound) return activePlayers[0];

  const previousSetterIndex = orderedPlayers.findIndex(
    (player) => player.id === latestRound.setter_player_id,
  );
  if (previousSetterIndex < 0) return activePlayers[0];

  for (let offset = 1; offset <= orderedPlayers.length; offset += 1) {
    const candidate =
      orderedPlayers[(previousSetterIndex + offset) % orderedPlayers.length];
    if (candidate.is_active) return candidate;
  }

  return null;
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

export type RoundScoreBreakdown = {
  roundId: string;
  roundNumber: number;
  title: string;
  setterPlayerId: string;
  setterName: string;
  scores: Array<ScoreRow & { playerName: string }>;
};

export function getScoreBreakdown(
  players: readonly PlayerRow[],
  rounds: readonly RoundRow[],
  picks: readonly PickRow[],
): RoundScoreBreakdown[] {
  const playerById = new Map(players.map((player) => [player.id, player]));

  return [...rounds]
    .filter((round) => round.status !== "picking")
    .sort((left, right) => left.number - right.number)
    .flatMap((round) => {
      const setter = playerById.get(round.setter_player_id);
      if (!setter) return [];

      const scores = getRoundScores(players, round, picks).map((score) => ({
        ...score,
        playerName:
          playerById.get(score.playerId)?.name ?? "退室したプレイヤー",
      }));
      if (scores.length === 0) return [];

      return [
        {
          roundId: round.id,
          roundNumber: round.number,
          title: round.title,
          setterPlayerId: setter.id,
          setterName: setter.name,
          scores,
        },
      ];
    });
}

export type PlayerScoreBreakdown = {
  playerId: string;
  playerName: string;
  totalPoints: number;
  rounds: Array<{
    roundId: string;
    roundNumber: number;
    title: string;
    setterName: string;
    points: number;
  }>;
};

export function getPlayerScoreBreakdown(
  players: readonly PlayerRow[],
  rounds: readonly RoundRow[],
  picks: readonly PickRow[],
): PlayerScoreBreakdown[] {
  const playerById = new Map(players.map((player) => [player.id, player]));
  const breakdowns = new Map<string, PlayerScoreBreakdown>(
    players.map((player) => [
      player.id,
      {
        playerId: player.id,
        playerName: player.name,
        totalPoints: 0,
        rounds: [],
      },
    ]),
  );

  for (const round of rounds) {
    if (round.status === "picking") continue;
    const setter = playerById.get(round.setter_player_id);
    if (!setter) continue;

    for (const score of getRoundScores(players, round, picks)) {
      if (score.points <= 0) continue;
      const breakdown = breakdowns.get(score.playerId);
      if (!breakdown) continue;
      breakdown.totalPoints += score.points;
      breakdown.rounds.push({
        roundId: round.id,
        roundNumber: round.number,
        title: round.title,
        setterName: setter.name,
        points: score.points,
      });
    }
  }

  return [...breakdowns.values()].sort(
    (left, right) =>
      right.totalPoints - left.totalPoints ||
      players.findIndex((player) => player.id === left.playerId) -
        players.findIndex((player) => player.id === right.playerId),
  );
}
