import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ensureAnonymousSession, supabase } from "../lib/supabase";
import type { Tables } from "../lib/database.types";
import { getRoundScores, type PlayerRow, type RoundRow } from "../lib/game";

type Room = Pick<Tables<"rooms">, "id" | "code" | "created_at">;
type PickRow = Pick<Tables<"picks">, "round_id" | "player_id" | "ranking">;
type Player = PlayerRow;

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G"];

export default function HistoryDetailPage() {
  const { roomId = "" } = useParams();
  const navigate = useNavigate();
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [rounds, setRounds] = useState<RoundRow[]>([]);
  const [picks, setPicks] = useState<PickRow[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadDetail() {
      setLoading(true);
      setMessage("");
      try {
        const session = await ensureAnonymousSession();
        if (!session) throw new Error("認証セッションがありません。");

        const [roomResult, playersResult, roundsResult, adminResult] =
          await Promise.all([
            supabase
              .from("rooms")
              .select("id, code, created_at")
              .eq("id", roomId)
              .maybeSingle(),
            supabase
              .from("players")
              .select("id, room_id, user_id, name, seat, is_active")
              .eq("room_id", roomId)
              .order("seat"),
            supabase
              .from("rounds")
              .select(
                "id, room_id, number, setter_player_id, title, options, status, odai_id",
              )
              .eq("room_id", roomId)
              .in("status", ["revealed", "done"])
              .order("number"),
            supabase
              .from("admins")
              .select("user_id")
              .eq("user_id", session.user.id)
              .maybeSingle(),
          ]);
        const queryError =
          roomResult.error ?? playersResult.error ?? roundsResult.error;
        if (queryError) throw queryError;
        if (!roomResult.data) throw new Error("履歴が見つかりません。");

        const publicRounds = roundsResult.data ?? [];
        const picksResult = publicRounds.length
          ? await supabase
              .from("picks")
              .select("round_id, player_id, ranking")
              .in(
                "round_id",
                publicRounds.map((round) => round.id),
              )
          : { data: [], error: null };
        if (picksResult.error) throw picksResult.error;

        if (active) {
          setRoom(roomResult.data);
          setPlayers((playersResult.data ?? []) as Player[]);
          setRounds(publicRounds as RoundRow[]);
          setPicks((picksResult.data ?? []) as PickRow[]);
          setIsAdmin(!adminResult.error && !!adminResult.data);
        }
      } catch {
        if (active) setMessage("部屋の履歴を読み込めませんでした。");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDetail();
    return () => {
      active = false;
    };
  }, [roomId]);

  async function deleteHistory() {
    if (!room || !isAdmin || deleting) return;
    if (
      !window.confirm(
        `合言葉 ${room.code} の履歴と部屋データを削除します。この操作は取り消せません。`,
      )
    )
      return;
    setDeleting(true);
    const { error } = await supabase.rpc("admin_delete_room_history", {
      target_room_id: room.id,
    });
    if (error) {
      setMessage(
        "履歴を削除できませんでした。管理者用SQLの適用状態を確認してください。",
      );
      setDeleting(false);
      return;
    }
    navigate("/history", { replace: true });
  }

  return (
    <main className="history-page">
      <header className="home-header">
        <Link className="home-brand" to="/history">
          <span className="home-brand-mark">三</span>
          <span>プレイ履歴</span>
        </Link>
        <Link className="home-admin-link" to="/">
          トップへ戻る
        </Link>
      </header>
      <div className="history-main">
        {loading ? (
          <p className="history-empty">部屋の履歴を読み込んでいます…</p>
        ) : message || !room ? (
          <p className="history-empty" role="alert">
            {message || "履歴が見つかりません。"}
          </p>
        ) : (
          <>
            <div className="history-heading history-detail-heading">
              <div>
                <p className="home-kicker">ROOM ARCHIVE / {room.code}</p>
                <h1>部屋のプレイ履歴</h1>
                <p>
                  {new Date(room.created_at).toLocaleString("ja-JP")} 開始 ・ 全
                  {rounds.length}ラウンド
                </p>
              </div>
              <div className="history-detail-actions">
                <Link className="button secondary" to="/history">
                  履歴一覧
                </Link>
                {isAdmin && (
                  <button
                    className="button danger"
                    type="button"
                    onClick={() => void deleteHistory()}
                    disabled={deleting}
                  >
                    {deleting ? "削除中…" : "履歴を削除"}
                  </button>
                )}
              </div>
            </div>

            {rounds.length === 0 ? (
              <p className="history-empty">公開済みラウンドがありません。</p>
            ) : (
              <div className="history-detail-rounds">
                {rounds.map((round) => {
                  const setter = players.find(
                    (player) => player.id === round.setter_player_id,
                  );
                  const roundPicks = picks
                    .filter((pick) => pick.round_id === round.id)
                    .sort(
                      (left, right) =>
                        (players.find((player) => player.id === left.player_id)
                          ?.seat ?? 0) -
                        (players.find((player) => player.id === right.player_id)
                          ?.seat ?? 0),
                    );
                  const scoreByPlayer = new Map(
                    getRoundScores(players, round, picks).map((score) => [
                      score.playerId,
                      score,
                    ]),
                  );

                  return (
                    <section className="history-detail-round" key={round.id}>
                      <header>
                        <span>
                          ROUND {String(round.number).padStart(2, "0")}
                        </span>
                        <h2>{round.title}</h2>
                        <p>出題者: {setter?.name ?? "退室した出題者"}</p>
                      </header>
                      {roundPicks.length === 0 ? (
                        <p className="history-empty">
                          このラウンドの回答がありません。
                        </p>
                      ) : (
                        <div className="history-answer-list">
                          {roundPicks.map((pick) => {
                            const player = players.find(
                              (entry) => entry.id === pick.player_id,
                            );
                            const score = scoreByPlayer.get(pick.player_id);
                            return (
                              <article
                                className="history-answer-row"
                                key={`${pick.round_id}:${pick.player_id}`}
                              >
                                <div className="history-answer-player">
                                  <span>
                                    {player?.name ?? "退室したプレイヤー"}
                                  </span>
                                  {pick.player_id ===
                                    round.setter_player_id && (
                                    <small>出題者</small>
                                  )}
                                </div>
                                <ol className="history-answer-ranking">
                                  {pick.ranking.map((optionIndex, rank) => (
                                    <li key={`${pick.player_id}:${rank}`}>
                                      <span>{rank + 1}位</span>
                                      <b>
                                        {OPTION_LETTERS[optionIndex] ?? "?"}
                                      </b>
                                      <strong>
                                        {round.options[optionIndex] ?? "選択肢"}
                                      </strong>
                                    </li>
                                  ))}
                                </ol>
                                <div className="history-answer-score">
                                  <span>{score?.role ?? "得点なし"}</span>
                                  <b>+{score?.points ?? 0}</b>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
