import { describe, expect, it } from "vitest";
import {
  getActivePlayers,
  getGamePhase,
  getPlayerScoreBreakdown,
  getRoundScores,
  getScoreBreakdown,
  getSetterPick,
  getTotalScores,
  getTopicSetter,
  type PlayerRow,
  type RoundRow,
} from "./game";

const players: PlayerRow[] = [
  { id: "p1", user_id: "u1", name: "あお", seat: 1, is_active: true },
  { id: "p2", user_id: "u2", name: "あか", seat: 2, is_active: true },
  { id: "p3", user_id: "u3", name: "きいろ", seat: 3, is_active: true },
];

const firstRound: RoundRow = {
  id: "r1",
  number: 1,
  setter_player_id: "p1",
  status: "revealed",
  title: "お題",
  options: ["A", "B", "C", "D", "E", "F", "G"],
  odai_id: "o1",
};

describe("game phase and score helpers", () => {
  it("latest round status determines the playing phase", () => {
    expect(getGamePhase("lobby", [])).toBe("lobby");
    expect(getGamePhase("playing", [])).toBe("topic");
    expect(getGamePhase("playing", [firstRound])).toBe("revealed");
    expect(getGamePhase("finished", [firstRound])).toBe("finished");
  });

  it("advances the setter by seat and wraps around", () => {
    expect(getTopicSetter(players, [])?.id).toBe("p1");
    const nextRound = {
      ...firstRound,
      setter_player_id: "p3",
      status: "done" as const,
    };
    expect(getTopicSetter(players, [nextRound])?.id).toBe("p1");
  });

  it("skips inactive players when selecting the next setter", () => {
    const allPlayers = [
      players[0],
      { ...players[1], is_active: false },
      players[2],
    ];
    const activePlayers = getActivePlayers(allPlayers);
    expect(activePlayers.map((player) => player.id)).toEqual(["p1", "p3"]);
    expect(getTopicSetter(allPlayers, [firstRound])?.id).toBe("p3");
    expect(
      getTopicSetter(allPlayers, [{ ...firstRound, setter_player_id: "p2" }])
        ?.id,
    ).toBe("p3");
  });

  it("calculates round scores and totals only from closed rounds", () => {
    const picks = [
      { round_id: "r1", player_id: "p1", ranking: [0, 1, 2] },
      { round_id: "r1", player_id: "p2", ranking: [2, 0, 1] },
      { round_id: "r1", player_id: "p3", ranking: [0, 4, 5] },
    ];
    expect(
      getRoundScores(players, firstRound, picks).map(({ role, points }) => [
        role,
        points,
      ]),
    ).toEqual([
      ["出題者", 0],
      ["サンレンプク", 4],
      ["タン", 1],
    ]);
    expect([...getTotalScores(players, [firstRound], picks).values()]).toEqual([
      0, 4, 1,
    ]);
    expect([
      ...getTotalScores(
        players,
        [{ ...firstRound, status: "picking" }],
        picks,
      ).values(),
    ]).toEqual([0, 0, 0]);
  });

  it("uses the setter's pick from the current round as the canonical answer", () => {
    const picks = [
      { round_id: "old", player_id: "p1", ranking: [6, 5, 4] },
      { round_id: "r1", player_id: "p2", ranking: [2, 0, 1] },
      { round_id: "r1", player_id: "p1", ranking: [3, 4, 5] },
    ];

    expect(getSetterPick(firstRound, picks)).toEqual({
      round_id: "r1",
      player_id: "p1",
      ranking: [3, 4, 5],
    });
  });

  it("attributes each closed-round score to that round's setter", () => {
    const picks = [
      { round_id: "r1", player_id: "p1", ranking: [0, 1, 2] },
      { round_id: "r1", player_id: "p2", ranking: [2, 0, 1] },
      { round_id: "r1", player_id: "p3", ranking: [0, 4, 5] },
    ];

    expect(getScoreBreakdown(players, [firstRound], picks)).toEqual([
      {
        roundId: "r1",
        roundNumber: 1,
        title: "お題",
        setterPlayerId: "p1",
        setterName: "あお",
        scores: [
          {
            playerId: "p1",
            playerName: "あお",
            role: "出題者",
            points: 0,
            hasPick: true,
          },
          {
            playerId: "p2",
            playerName: "あか",
            role: "サンレンプク",
            points: 4,
            hasPick: true,
          },
          {
            playerId: "p3",
            playerName: "きいろ",
            role: "タン",
            points: 1,
            hasPick: true,
          },
        ],
      },
    ]);
  });

  it("groups only earned points under each player with matching round setters", () => {
    const secondRound: RoundRow = {
      ...firstRound,
      id: "r2",
      number: 2,
      setter_player_id: "p3",
      status: "done",
      title: "二つ目のお題",
    };
    const picks = [
      { round_id: "r1", player_id: "p1", ranking: [0, 1, 2] },
      { round_id: "r1", player_id: "p2", ranking: [2, 0, 1] },
      { round_id: "r1", player_id: "p3", ranking: [0, 4, 5] },
      { round_id: "r2", player_id: "p1", ranking: [0, 1, 2] },
      { round_id: "r2", player_id: "p2", ranking: [0, 1, 5] },
      { round_id: "r2", player_id: "p3", ranking: [0, 1, 2] },
    ];

    expect(
      getPlayerScoreBreakdown(players, [firstRound, secondRound], picks),
    ).toEqual([
      {
        playerId: "p2",
        playerName: "あか",
        totalPoints: 7,
        rounds: [
          {
            roundId: "r1",
            roundNumber: 1,
            title: "お題",
            setterName: "あお",
            points: 4,
          },
          {
            roundId: "r2",
            roundNumber: 2,
            title: "二つ目のお題",
            setterName: "きいろ",
            points: 3,
          },
        ],
      },
      {
        playerId: "p1",
        playerName: "あお",
        totalPoints: 6,
        rounds: [
          {
            roundId: "r2",
            roundNumber: 2,
            title: "二つ目のお題",
            setterName: "きいろ",
            points: 6,
          },
        ],
      },
      {
        playerId: "p3",
        playerName: "きいろ",
        totalPoints: 1,
        rounds: [
          {
            roundId: "r1",
            roundNumber: 1,
            title: "お題",
            setterName: "あお",
            points: 1,
          },
        ],
      },
    ]);
  });
});
