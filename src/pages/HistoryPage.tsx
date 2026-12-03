import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ensureAnonymousSession, supabase } from "../lib/supabase";
import type { Tables } from "../lib/database.types";
import { buildHistoryPreviews } from "../lib/history";

type Room = Pick<Tables<"rooms">, "id" | "code" | "created_at">;
type Player = Pick<Tables<"players">, "id" | "room_id" | "name" | "seat">;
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
type SetterPick = Pick<Tables<"picks">, "round_id" | "player_id" | "ranking">;

type PreviewRound = Round & { setterName: string; ranking: number[] | null };
type HistoryRoom = { room: Room; rounds: PreviewRound[] };

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G"];

export default function HistoryPage() {
  const [history, setHistory] = useState<HistoryRoom[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deletingRoomId, setDeletingRoomId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;

    async function loadHistory() {
      setLoading(true);
      setMessage("");
      try {
        const session = await ensureAnonymousSession();
        if (!session) throw new Error("認証セッションがありません。");

        const [roomsResult, playersResult, roundsResult, adminResult] =
          await Promise.all([
            supabase
              .from("rooms")
              .select("id, code, created_at")
              .order("created_at", { ascending: false }),
            supabase.from("players").select("id, room_id, name, seat"),
            supabase
              .from("rounds")
              .select(
                "id, room_id, number, setter_player_id, title, options, status",
              )
              .in("status", ["revealed", "done"]),
            supabase
              .from("admins")
              .select("user_id")
              .eq("user_id", session.user.id)
              .maybeSingle(),
          ]);
        const queryError =
          roomsResult.error ?? playersResult.error ?? roundsResult.error;
        if (queryError) throw queryError;

        const publicRounds = roundsResult.data ?? [];
        const playersById = new Map(
          (playersResult.data ?? []).map((player) => [player.id, player]),
        );
        const previews = buildHistoryPreviews(
          roomsResult.data ?? [],
          publicRounds,
        );

        const previewRounds = previews.flatMap((game) => game.rounds);
        const setterIds = [
          ...new Set(previewRounds.map((round) => round.setter_player_id)),
        ];
        const picksResult = previewRounds.length
          ? await supabase
              .from("picks")
              .select("round_id, player_id, ranking")
              .in(
                "round_id",
                previewRounds.map((round) => round.id),
              )
              .in("player_id", setterIds)
          : { data: [], error: null };
        if (picksResult.error) throw picksResult.error;

        const setterPicks = new Map(
          (picksResult.data ?? []).map((pick) => [
            `${pick.round_id}:${pick.player_id}`,
            pick,
          ]),
        );
        const populatedHistory = previews.map(({ room, rounds }) => ({
          room,
          rounds: rounds.map((round) => ({
            ...round,
            setterName:
              playersById.get(round.setter_player_id)?.name ?? "退室した出題者",
            ranking:
              setterPicks.get(`${round.id}:${round.setter_player_id}`)
                ?.ranking ?? null,
          })),
        }));

        if (active) {
          setHistory(populatedHistory);
          setIsAdmin(!adminResult.error && !!adminResult.data);
        }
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

  async function deleteHistory(room: Room) {
    if (!isAdmin || deletingRoomId) return;
    if (
      !window.confirm(
        `合言葉 ${room.code} のプレイ履歴と部屋データを削除します。この操作は取り消せません。`,
      )
    )
      return;

    setDeletingRoomId(room.id);
    setMessage("");
    const { error } = await supabase.rpc("admin_delete_room_history", {
      target_room_id: room.id,
    });
    if (error) {
      setMessage(
        "履歴を削除できませんでした。管理者SQLの適用状態を確認してください。",
      );
    } else {
      setHistory((current) =>
        current.filter((game) => game.room.id !== room.id),
      );
    }
    setDeletingRoomId(null);
  }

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
            <p className="home-kicker">GAME ARCHIVE</p>
            <h1>プレイ履歴</h1>
            <p>
              公開済みゲームの最新3ラウンドを表示しています。部屋を開くと全ラウンドの回答を見られます。
            </p>
          </div>
        </div>

        {message && (
          <p className="history-empty history-message" role="alert">
            {message}
          </p>
        )}
        {loading ? (
          <p className="history-empty">履歴を読み込んでいます…</p>
        ) : history.length === 0 ? (
          <p className="history-empty">
            公開済みのプレイ履歴はまだありません。
          </p>
        ) : (
          <div className="history-games">
            {history.map(({ room, rounds }) => (
              <section className="history-game" key={room.id}>
                <header className="history-game-heading">
                  <div>
                    <span>合言葉 {room.code}</span>
                    <strong>
                      {new Date(room.created_at).toLocaleString("ja-JP", {
                        year: "numeric",
                        month: "numeric",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </strong>
                  </div>
                  <Link
                    className="history-room-link"
                    to={`/history/${room.id}`}
                  >
                    全ラウンド →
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
                {isAdmin && (
                  <div className="history-admin-actions">
                    <button
                      className="button danger"
                      type="button"
                      onClick={() => void deleteHistory(room)}
                      disabled={deletingRoomId !== null}
                    >
                      {deletingRoomId === room.id
                        ? "削除中…"
                        : "管理者として履歴を削除"}
                    </button>
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
