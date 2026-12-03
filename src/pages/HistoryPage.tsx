import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ensureAnonymousSession, supabase } from "../lib/supabase";
import type { Tables } from "../lib/database.types";

type Player = Pick<Tables<"players">, "id" | "room_id" | "user_id" | "name">;
type Room = Pick<Tables<"rooms">, "id" | "code" | "created_at">;
type Round = Pick<
  Tables<"rounds">,
  | "id"
  | "room_id"
  | "number"
  | "setter_player_id"
  | "title"
  | "options"
  | "status"
>;
type PickRow = Pick<Tables<"picks">, "round_id" | "player_id" | "ranking">;

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G"];

type GameHistory = {
  room: Room;
  rounds: Array<Round & { setterName: string; ranking: number[] | null }>;
};

export default function HistoryPage() {
  const [history, setHistory] = useState<GameHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;

    async function loadHistory() {
      setLoading(true);
      setMessage("");
      try {
        const session = await ensureAnonymousSession();
        if (!session) throw new Error("認証セッションがありません。");

        const { data: memberships, error: membershipsError } = await supabase
          .from("players")
          .select("id, room_id, user_id, name")
          .eq("user_id", session.user.id);
        if (membershipsError) throw membershipsError;

        const roomIds = [
          ...new Set((memberships ?? []).map((player) => player.room_id)),
        ];
        if (roomIds.length === 0) {
          if (active) setHistory([]);
          return;
        }

        const [roomsResult, playersResult, roundsResult] = await Promise.all([
          supabase
            .from("rooms")
            .select("id, code, created_at")
            .in("id", roomIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("players")
            .select("id, room_id, user_id, name")
            .in("room_id", roomIds),
          supabase
            .from("rounds")
            .select(
              "id, room_id, number, setter_player_id, title, options, status",
            )
            .in("room_id", roomIds)
            .in("status", ["revealed", "done"])
            .order("number"),
        ]);
        const error =
          roomsResult.error ?? playersResult.error ?? roundsResult.error;
        if (error) throw error;

        const rounds = roundsResult.data ?? [];
        const picksResult = rounds.length
          ? await supabase
              .from("picks")
              .select("round_id, player_id, ranking")
              .in(
                "round_id",
                rounds.map((round) => round.id),
              )
          : { data: [], error: null };
        if (picksResult.error) throw picksResult.error;

        const roomById = new Map(
          (roomsResult.data ?? []).map((room) => [room.id, room]),
        );
        const playerById = new Map(
          (playersResult.data ?? []).map((player) => [player.id, player]),
        );
        const pickByRoundAndPlayer = new Map(
          (picksResult.data ?? []).map((pick) => [
            `${pick.round_id}:${pick.player_id}`,
            pick,
          ]),
        );
        const gameIds = [...new Set(rounds.map((round) => round.room_id))];
        const result = gameIds.flatMap((roomId) => {
          const room = roomById.get(roomId);
          if (!room) return [];
          const gameRounds = rounds
            .filter((round) => round.room_id === roomId)
            .map((round) => ({
              ...round,
              setterName:
                playerById.get(round.setter_player_id)?.name ??
                "退室した出題者",
              ranking:
                pickByRoundAndPlayer.get(
                  `${round.id}:${round.setter_player_id}`,
                )?.ranking ?? null,
            }));
          return [{ room, rounds: gameRounds }];
        });

        if (active) setHistory(result);
      } catch {
        if (active)
          setMessage(
            "プレイ履歴を読み込めませんでした。時間をおいて再度お試しください。",
          );
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadHistory();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="history-page">
      <header className="home-header">
        <Link className="home-brand" to="/">
          <span className="home-brand-mark">三</span>
          <span>サンレンタン</span>
        </Link>
        <Link className="home-admin-link" to="/">
          トップへ戻る
        </Link>
      </header>
      <div className="history-main">
        <div className="history-heading">
          <div>
            <p className="home-kicker">YOUR GAME ARCHIVE</p>
            <h1>プレイ履歴</h1>
            <p>公開済みラウンドのお題と、出題者のランキングを見返せます。</p>
          </div>
        </div>

        {loading ? (
          <p className="history-empty">履歴を読み込んでいます…</p>
        ) : message ? (
          <p className="history-empty" role="alert">
            {message}
          </p>
        ) : history.length === 0 ? (
          <p className="history-empty">まだプレイ履歴がありません。</p>
        ) : (
          <div className="history-games">
            {history.map(({ room, rounds }) => (
              <section className="history-game" key={room.id}>
                <header className="history-game-heading">
                  <div>
                    <span>合言葉 {room.code}</span>
                    <strong>
                      {new Date(room.created_at).toLocaleDateString("ja-JP")}
                    </strong>
                  </div>
                  <Link className="history-room-link" to={`/room/${room.code}`}>
                    部屋へ →
                  </Link>
                </header>
                <ol className="history-round-list">
                  {rounds.map((round) => (
                    <li className="history-round" key={round.id}>
                      <div className="history-round-title">
                        <span>
                          ROUND {String(round.number).padStart(2, "0")}
                        </span>
                        <h2>{round.title}</h2>
                        <small>出題者: {round.setterName}</small>
                      </div>
                      {round.ranking ? (
                        <ol className="history-ranking">
                          {round.ranking.map((optionIndex, rank) => (
                            <li key={`${round.id}-${rank}`}>
                              <span>{rank + 1}位</span>
                              <b>{OPTION_LETTERS[optionIndex] ?? "?"}</b>
                              <strong>
                                {round.options[optionIndex] ?? "選択肢"}
                              </strong>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="history-ranking-missing">
                          出題者の回答は表示できません。
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
