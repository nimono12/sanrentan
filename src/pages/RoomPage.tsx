import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useParams } from "react-router-dom";
import {
  ensureAnonymousSession,
  getAnonymousSessionErrorMessage,
  supabase,
} from "../lib/supabase";
import type { Tables } from "../lib/database.types";
import {
  getActivePlayers,
  getGamePhase,
  getPlayerScoreBreakdown,
  getRoundScores,
  getSetterPick,
  getTotalScores,
  getTopicSetter,
  type PlayerRow,
  type RoundRow,
} from "../lib/game";
import { isLobbyExpired, LOBBY_TIMEOUT_MS } from "../lib/roomLifecycle";

type Room = Tables<"rooms">;
type PickFlag = Tables<"pick_flags">;
type Odai = Pick<Tables<"odai">, "id" | "title" | "options">;
type GamePick = Pick<Tables<"picks">, "round_id" | "player_id" | "ranking">;

const NAME_KEY = "sanrentan.playerName";
const ROOM_KEY = "sanrentan.lastRoomCode";
const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G"];
const ROLE_CLASS: Record<string, string> = {
  サンレンタン: "role-sanrentan",
  サンレンプク: "role-sanrenpuku",
  ニレンタン: "role-nirentan",
  プクプク: "role-pukupuku",
  タン: "role-tan",
  ハズレ: "role-miss",
  出題者: "role-setter",
  未提出: "role-pending",
  未参加: "role-pending",
};

function randomTopic<T>(items: readonly T[]): T | null {
  if (items.length === 0) return null;
  const index = Math.floor(Math.random() * items.length);
  return items[index];
}

export default function RoomPage() {
  const { code = "" } = useParams();
  const roomCode = /^\d{4}$/.test(code) ? code : "";
  const [userId, setUserId] = useState<string | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [rounds, setRounds] = useState<RoundRow[]>([]);
  const [flags, setFlags] = useState<PickFlag[]>([]);
  const [picks, setPicks] = useState<GamePick[]>([]);
  const [topics, setTopics] = useState<Odai[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [roomLoading, setRoomLoading] = useState(true);
  const hasLoadedRoom = useRef(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [removingPlayerId, setRemovingPlayerId] = useState<string | null>(null);
  const [pageMessage, setPageMessage] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [joinName, setJoinName] = useState(
    () => localStorage.getItem(NAME_KEY) ?? "",
  );
  const [rankingDraft, setRankingDraft] = useState<number[]>([]);
  const [isEditingPick, setIsEditingPick] = useState(false);
  const [memo, setMemo] = useState("");
  const [showUsedTopics, setShowUsedTopics] = useState(false);
  const [copyMessage, setCopyMessage] = useState("");

  useEffect(() => {
    let active = true;
    void ensureAnonymousSession()
      .then((session) => {
        if (active && session) setUserId(session.user.id);
      })
      .catch((error: unknown) => {
        if (active) {
          setPageMessage(getAnonymousSessionErrorMessage(error));
          setAuthLoading(false);
          setRoomLoading(false);
        }
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadRoom = useCallback(async () => {
    if (!userId || roomCode.length !== 4) return;
    if (!hasLoadedRoom.current) setRoomLoading(true);
    const { data: roomData, error: roomError } = await supabase
      .from("rooms")
      .select("*")
      .eq("code", roomCode)
      .maybeSingle();

    if (roomError || !roomData) {
      setRoom(null);
      setPageMessage(
        roomError
          ? "部屋を読み込めませんでした。"
          : "その合言葉の部屋は見つかりませんでした。",
      );
      setRoomLoading(false);
      return;
    }

    if (isLobbyExpired(roomData.status, roomData.created_at)) {
      setRoom(null);
      setPageMessage(
        "この待合室は開設から30分が経過したため、自動的に終了しました。",
      );
      setRoomLoading(false);
      return;
    }

    const [playersResult, roundsResult, flagsResult] = await Promise.all([
      supabase
        .from("players")
        .select("*")
        .eq("room_id", roomData.id)
        .order("seat"),
      supabase
        .from("rounds")
        .select("*")
        .eq("room_id", roomData.id)
        .order("number"),
      supabase.from("pick_flags").select("*").eq("room_id", roomData.id),
    ]);
    const roundIds = roundsResult.data?.map((round) => round.id) ?? [];
    const picksResult = roundIds.length
      ? await supabase.from("picks").select("*").in("round_id", roundIds)
      : { data: [], error: null };
    const readError =
      playersResult.error ??
      roundsResult.error ??
      flagsResult.error ??
      picksResult.error;
    if (readError) {
      setPageMessage(
        "部屋の状態を読み込めませんでした。ページを再読み込みしてください。",
      );
      setRoomLoading(false);
      return;
    }

    setRoom(roomData);
    setPlayers((playersResult.data ?? []) as PlayerRow[]);
    setRounds((roundsResult.data ?? []) as RoundRow[]);
    setFlags(flagsResult.data ?? []);
    setPicks((picksResult.data ?? []) as GamePick[]);
    setPageMessage("");
    hasLoadedRoom.current = true;
    setRoomLoading(false);
  }, [roomCode, userId]);

  useEffect(() => {
    if (roomCode.length !== 4) {
      setPageMessage("合言葉は4桁の数字です。");
      setRoomLoading(false);
      return;
    }
    if (userId) void loadRoom();
  }, [loadRoom, roomCode, userId]);

  useEffect(() => {
    if (!room || room.status !== "lobby") return;
    const expiresIn =
      Date.parse(room.created_at) + LOBBY_TIMEOUT_MS - Date.now();
    const timer = window.setTimeout(
      () => void loadRoom(),
      Math.max(0, expiresIn) + 50,
    );
    return () => window.clearTimeout(timer);
  }, [loadRoom, room?.created_at, room?.status]);

  useEffect(() => {
    if (!room?.id) return;
    let refreshTimer: number | undefined;
    const refresh = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadRoom(), 100);
    };
    const channel = supabase
      .channel(`room-${room.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rooms",
          filter: `id=eq.${room.id}`,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "players",
          filter: `room_id=eq.${room.id}`,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rounds",
          filter: `room_id=eq.${room.id}`,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "pick_flags",
          filter: `room_id=eq.${room.id}`,
        },
        refresh,
      )
      .subscribe();

    return () => {
      window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadRoom, room?.id]);

  const phase = room ? getGamePhase(room.status, rounds) : null;
  const currentPlayer =
    players.find((player) => player.user_id === userId) ?? null;
  const activePlayers = getActivePlayers(players);
  const activePlayerIds = new Set(activePlayers.map((player) => player.id));
  const topicSetter = getTopicSetter(players, rounds);
  const currentRound = rounds.length ? rounds[rounds.length - 1] : null;
  const isHost = !!room && room.host_user_id === userId;
  const isTopicSetter = !!currentPlayer && topicSetter?.id === currentPlayer.id;
  const isRoundSetter =
    !!currentPlayer && currentRound?.setter_player_id === currentPlayer.id;
  const currentRoundFlags = currentRound
    ? flags.filter(
        (flag) =>
          flag.round_id === currentRound.id &&
          flag.submitted &&
          activePlayerIds.has(flag.player_id),
      )
    : [];
  const readyPlayerIds = new Set(
    currentRoundFlags.map((flag) => flag.player_id),
  );
  const ownPick =
    currentRound && currentPlayer
      ? picks.find(
          (pick) =>
            pick.round_id === currentRound.id &&
            pick.player_id === currentPlayer.id,
        )
      : undefined;
  const ownPickKey = ownPick?.ranking.join(",") ?? "";
  const usedTopicIds = new Set(
    rounds.flatMap((round) => (round.odai_id ? [round.odai_id] : [])),
  );
  const availableTopics = topics.filter((topic) => !usedTopicIds.has(topic.id));
  const usedTopics = [
    ...new Map(
      rounds
        .filter((round) => round.odai_id)
        .map((round) => [
          round.odai_id!,
          { id: round.odai_id!, title: round.title, options: round.options },
        ]),
    ).values(),
  ];
  const memoKey =
    room && currentRound && currentPlayer
      ? `sanrentan.memo.${room.id}.${currentRound.id}.${currentPlayer.id}`
      : null;
  const allPlayersReady =
    activePlayers.length > 0 && readyPlayerIds.size >= activePlayers.length;
  const totalScores = getTotalScores(players, rounds, picks);
  const playerScoreBreakdown = getPlayerScoreBreakdown(players, rounds, picks);
  const scoreboard = [...players].sort((a, b) => {
    const scoreDifference =
      (totalScores.get(b.id) ?? 0) - (totalScores.get(a.id) ?? 0);
    return scoreDifference || a.seat - b.seat;
  });

  useEffect(() => {
    if (phase === "topic" && isTopicSetter) {
      void supabase
        .from("odai")
        .select("id, title, options")
        .order("created_at", { ascending: false })
        .then(({ data, error }) => {
          if (error) setActionMessage("お題を読み込めませんでした。");
          else setTopics(data ?? []);
        });
    } else {
      setTopics([]);
    }
  }, [phase, isTopicSetter]);

  useEffect(() => {
    if (!isEditingPick) setRankingDraft(ownPick?.ranking ?? []);
  }, [currentRound?.id, isEditingPick, ownPickKey]);

  useEffect(() => {
    setIsEditingPick(false);
  }, [currentRound?.id]);

  useEffect(() => {
    setMemo(memoKey ? (localStorage.getItem(memoKey) ?? "") : "");
  }, [memoKey]);

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!room || !userId) return;
    if (isLobbyExpired(room.status, room.created_at)) {
      setActionMessage("この待合室は開設から30分が経過し、参加できません。");
      await loadRoom();
      return;
    }
    const name = joinName.trim();
    if (!name) {
      setActionMessage("プレイヤー名を入力してください。");
      return;
    }
    setActionBusy(true);
    setActionMessage("");
    const { error } = await supabase.from("players").insert({
      room_id: room.id,
      user_id: userId,
      name,
      seat: 1,
    });
    if (error) {
      setActionMessage(
        "部屋に参加できませんでした。合言葉を確認してください。",
      );
    } else {
      localStorage.setItem(NAME_KEY, name);
      localStorage.setItem(ROOM_KEY, room.code);
      await loadRoom();
    }
    setActionBusy(false);
  }

  async function deactivatePlayer(player: PlayerRow) {
    if (!isHost || !room || player.user_id === userId || !player.is_active) {
      return;
    }
    if (
      !window.confirm(
        `席${player.seat}の${player.name}さんをこのゲームから外しますか？過去の得点は残ります。`,
      )
    ) {
      return;
    }

    setRemovingPlayerId(player.id);
    setActionMessage("");
    const { error } = await supabase.rpc("deactivate_room_player", {
      target_player_id: player.id,
    });
    if (error) {
      setActionMessage(
        "参加者を不参加にできませんでした。部屋の状態を再読み込みしてください。",
      );
    } else {
      await loadRoom();
    }
    setRemovingPlayerId(null);
  }

  async function reactivateSelf() {
    setActionBusy(true);
    setActionMessage("");
    const { error } = await supabase.rpc("reactivate_room_player");
    if (error) {
      setActionMessage(
        "参加状態を戻せませんでした。ホストに確認してください。",
      );
    } else {
      await loadRoom();
    }
    setActionBusy(false);
  }

  async function startGame() {
    if (!room || !isHost || activePlayers.length < 2) return;
    if (isLobbyExpired(room.status, room.created_at)) {
      setActionMessage(
        "この待合室は開設から30分が経過したため、開始できません。",
      );
      await loadRoom();
      return;
    }
    setActionBusy(true);
    setActionMessage("");
    const { data, error } = await supabase
      .from("rooms")
      .update({ status: "playing" })
      .eq("id", room.id)
      .eq("status", "lobby")
      .select("id")
      .maybeSingle();
    if (error || !data)
      setActionMessage(
        "ゲームを開始できませんでした。部屋の状態を再確認してください。",
      );
    await loadRoom();
    setActionBusy(false);
  }

  async function chooseTopic(topic: Odai) {
    if (!room || !currentPlayer || !isTopicSetter || actionBusy) return;
    setActionBusy(true);
    setActionMessage("");
    const nextNumber = Math.max(0, ...rounds.map((round) => round.number)) + 1;
    const { error } = await supabase.from("rounds").insert({
      room_id: room.id,
      number: nextNumber,
      setter_player_id: currentPlayer.id,
      odai_id: topic.id,
      title: topic.title,
      options: topic.options,
    });
    if (error)
      setActionMessage("お題を決定できませんでした。もう一度お試しください。");
    await loadRoom();
    setActionBusy(false);
  }

  function chooseRandomTopic() {
    const topic = randomTopic(availableTopics);
    if (topic) void chooseTopic(topic);
  }

  function toggleOption(optionIndex: number) {
    setRankingDraft((current) => {
      if (current.includes(optionIndex))
        return current.filter((value) => value !== optionIndex);
      if (current.length >= 3) return current;
      return [...current, optionIndex];
    });
  }

  async function beginPickChange() {
    if (!currentRound || actionBusy) return;
    setActionBusy(true);
    setActionMessage("");
    setIsEditingPick(true);
    const { error } = await supabase.rpc("reset_own_pick", {
      target_round_id: currentRound.id,
    });
    if (error) {
      setIsEditingPick(false);
      setActionMessage(
        "回答状況をリセットできませんでした。もう一度お試しください。",
      );
    } else {
      await loadRoom();
      setActionMessage(
        "回答状況を取り消しました。選び直して「決定」を押してください。",
      );
    }
    setActionBusy(false);
  }

  async function submitPick() {
    if (
      !room ||
      !currentRound ||
      !currentPlayer ||
      rankingDraft.length !== 3 ||
      actionBusy
    )
      return;
    setActionBusy(true);
    setActionMessage("");
    const { error } = await supabase.from("picks").upsert(
      {
        round_id: currentRound.id,
        player_id: currentPlayer.id,
        user_id: userId ?? undefined,
        ranking: rankingDraft,
      },
      { onConflict: "round_id,player_id" },
    );
    if (error)
      setActionMessage("決定を送信できませんでした。選択を確認してください。");
    else {
      setIsEditingPick(false);
      setActionMessage("");
    }
    await loadRoom();
    setActionBusy(false);
  }

  async function revealResults() {
    if (
      !currentRound ||
      (!isHost && !isRoundSetter) ||
      readyPlayerIds.size < activePlayers.length
    )
      return;
    setActionBusy(true);
    setActionMessage("");
    const { data, error } = await supabase
      .from("rounds")
      .update({ status: "revealed" })
      .eq("id", currentRound.id)
      .eq("status", "picking")
      .select("id")
      .maybeSingle();
    if (error || !data)
      setActionMessage(
        "結果を公開できませんでした。部屋の状態を再確認してください。",
      );
    await loadRoom();
    setActionBusy(false);
  }

  async function nextRound() {
    if (!currentRound || (!isHost && !isRoundSetter)) return;
    setActionBusy(true);
    setActionMessage("");
    const { error } = await supabase
      .from("rounds")
      .update({ status: "done" })
      .eq("id", currentRound.id)
      .eq("status", "revealed");
    if (error) setActionMessage("次のラウンドへ進めませんでした。");
    await loadRoom();
    setActionBusy(false);
  }

  async function finishGame() {
    if (!room || !isHost) return;
    if (!window.confirm("ゲームを終了して最終順位を表示しますか？")) return;
    setActionBusy(true);
    setActionMessage("");
    const { error } = await supabase
      .from("rooms")
      .update({ status: "finished" })
      .eq("id", room.id);
    if (error) setActionMessage("ゲームを終了できませんでした。");
    await loadRoom();
    setActionBusy(false);
  }

  async function copyRoomCode() {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopyMessage("コピーしました");
      window.setTimeout(() => setCopyMessage(""), 1800);
    } catch {
      setCopyMessage("番号を長押ししてコピー");
    }
  }

  if (authLoading || roomLoading) {
    return (
      <main className="room-loading">
        <span className="loading-mark">三</span>
        <p>部屋につないでいます…</p>
      </main>
    );
  }

  if (!room || !phase) {
    return (
      <main className="room-error-page">
        <p className="home-kicker">ROOM / {roomCode || "----"}</p>
        <h1>部屋に入れませんでした</h1>
        <p>{pageMessage || "部屋の情報を読み込めません。"}</p>
        <Link className="button secondary" to="/">
          トップへ戻る
        </Link>
      </main>
    );
  }

  const roundScores = currentRound
    ? getRoundScores(players, currentRound, picks)
    : [];
  const setterPick = currentRound
    ? getSetterPick(currentRound, picks)
    : undefined;
  const resultRows = currentRound
    ? players.map((player) => ({
        player,
        score: roundScores.find((row) => row.playerId === player.id),
        pick:
          player.id === currentRound.setter_player_id
            ? setterPick
            : picks.find(
                (pick) =>
                  pick.round_id === currentRound.id &&
                  pick.player_id === player.id,
              ),
      }))
    : [];
  const setter = currentRound
    ? players.find((player) => player.id === currentRound.setter_player_id)
    : topicSetter;

  return (
    <main className="room-page">
      <header className="room-header">
        <Link className="home-brand room-brand" to="/">
          <span className="home-brand-mark">三</span>
          <span>サンレンタン</span>
        </Link>
        <button
          className="room-code-button"
          type="button"
          onClick={() => void copyRoomCode()}
        >
          <span>合言葉</span>
          <strong>{room.code}</strong>
          <span className="copy-label">{copyMessage || "コピー"}</span>
        </button>
      </header>

      <div className="room-layout">
        <section className="room-main-column">
          <div className="room-phase-line">
            <span className="room-round-label">
              {phase === "lobby"
                ? "待合室"
                : phase === "finished"
                  ? "ゲーム終了"
                  : `ROUND ${String(currentRound?.number ?? rounds.length + 1).padStart(2, "0")}`}
            </span>
            <span className="room-phase-label">
              {phase === "lobby"
                ? "参加者が集まっています"
                : phase === "topic"
                  ? "お題を決めよう"
                  : phase === "picking"
                    ? "順位を予想しよう"
                    : phase === "revealed"
                      ? "答え合わせ"
                      : "最終結果"}
            </span>
          </div>

          {pageMessage && (
            <p className="room-notice error" role="alert">
              {pageMessage}
            </p>
          )}
          {actionMessage && (
            <p className="room-notice error" role="alert">
              {actionMessage}
            </p>
          )}

          {!currentPlayer ? (
            <section className="join-room-panel">
              <p className="home-kicker">JOIN ROOM</p>
              <h1>この部屋に参加する</h1>
              <p className="room-subtitle">
                ゲームの途中からでも参加できます。
              </p>
              <form className="join-room-form" onSubmit={handleJoin}>
                <label htmlFor="join-name">プレイヤー名</label>
                <input
                  id="join-name"
                  value={joinName}
                  maxLength={24}
                  onChange={(event) => setJoinName(event.target.value)}
                  required
                />
                <button
                  className="button primary"
                  type="submit"
                  disabled={actionBusy}
                >
                  {actionBusy ? "参加中…" : "参加する"}
                </button>
              </form>
            </section>
          ) : !currentPlayer.is_active ? (
            <section className="join-room-panel inactive-player-panel">
              <p className="home-kicker">PLAYER INACTIVE</p>
              <h1>このゲームから外れています</h1>
              <p className="room-subtitle">
                同じセッションで戻る場合は、参加状態を戻してください。過去の得点は保持されています。
              </p>
              <button
                className="button secondary"
                type="button"
                onClick={() => void reactivateSelf()}
                disabled={actionBusy}
              >
                {actionBusy ? "更新中…" : "参加に戻る"}
              </button>
            </section>
          ) : phase === "lobby" ? (
            <section className="phase-panel lobby-panel">
              <p className="home-kicker">ROOM IS OPEN</p>
              <h1>
                みんなが集まるのを
                <br className="mobile-break" />
                待っています。
              </h1>
              <p className="room-subtitle">
                合言葉を共有して、参加者を招待しましょう。
              </p>
              <button
                className="lobby-code-display"
                type="button"
                onClick={() => void copyRoomCode()}
              >
                <span>合言葉</span>
                <strong>{room.code}</strong>
                <span>{copyMessage || "タップしてコピー"}</span>
              </button>
              <div className="lobby-player-list">
                {players.map((player) => (
                  <div className="lobby-player-row" key={player.id}>
                    <span className="player-seat">
                      {String(player.seat).padStart(2, "0")}
                    </span>
                    <strong>{player.name}</strong>
                    {player.user_id === room.host_user_id && (
                      <span className="host-tag">HOST</span>
                    )}
                    {player.id === currentPlayer.id && (
                      <span className="you-tag">あなた</span>
                    )}
                  </div>
                ))}
              </div>
              <div className="lobby-footer">
                {isHost ? (
                  <button
                    className="button primary wide-button"
                    type="button"
                    onClick={() => void startGame()}
                    disabled={players.length < 2 || actionBusy}
                  >
                    {actionBusy ? "準備中…" : "ゲーム開始"}
                  </button>
                ) : (
                  <p>ホストがゲームを開始するまでお待ちください。</p>
                )}
                {isHost && players.length < 2 && (
                  <p className="inline-hint">2人以上で開始できます</p>
                )}
              </div>
            </section>
          ) : phase === "topic" ? (
            <section className="phase-panel topic-phase-panel">
              {isTopicSetter ? (
                <>
                  <p className="home-kicker">SETTER'S CHOICE</p>
                  <h1>今日のお題を選んでください。</h1>
                  <p className="room-subtitle">
                    未使用のお題か、過去に使ったお題を選べます。
                  </p>
                  <div className="topic-action-toolbar">
                    <button
                      className="button primary random-topic-button"
                      type="button"
                      onClick={chooseRandomTopic}
                      disabled={!availableTopics.length || actionBusy}
                    >
                      <span aria-hidden="true">⤨</span> ランダムで選ぶ
                    </button>
                    {usedTopics.length > 0 && (
                      <button
                        className="button secondary used-topic-toggle"
                        type="button"
                        aria-expanded={showUsedTopics}
                        onClick={() => setShowUsedTopics((visible) => !visible)}
                      >
                        {showUsedTopics
                          ? "過去のお題を閉じる"
                          : `過去のお題（${usedTopics.length}）`}
                      </button>
                    )}
                  </div>
                  {showUsedTopics && usedTopics.length > 0 && (
                    <div className="topic-choice-list used-topic-list">
                      {usedTopics.map((topic) => (
                        <button
                          className="topic-choice used-topic-choice"
                          type="button"
                          key={`used-${topic.id}`}
                          onClick={() => void chooseTopic(topic)}
                          disabled={actionBusy}
                        >
                          <span className="topic-choice-number">再</span>
                          <strong>{topic.title}</strong>
                          <span
                            className="topic-choice-arrow"
                            aria-hidden="true"
                          >
                            ↗
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="topic-choice-list">
                    {availableTopics.map((topic, index) => (
                      <button
                        className="topic-choice"
                        type="button"
                        key={topic.id}
                        onClick={() => void chooseTopic(topic)}
                        disabled={actionBusy}
                      >
                        <span className="topic-choice-number">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <strong>{topic.title}</strong>
                        <span className="topic-choice-arrow" aria-hidden="true">
                          ↗
                        </span>
                      </button>
                    ))}
                  </div>
                  {!topics.length && (
                    <p className="empty-topics">お題を読み込んでいます…</p>
                  )}
                  {topics.length > 0 && !availableTopics.length && (
                    <p className="empty-topics">
                      使えるお題がありません。管理者に追加を依頼してください。
                    </p>
                  )}
                  <p className="setter-caption">
                    今回の出題者: {currentPlayer.name}
                  </p>
                </>
              ) : (
                <div className="waiting-state">
                  <span className="waiting-orbit" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <p className="home-kicker">NEXT QUESTION</p>
                  <h1>
                    {topicSetter?.name ?? "出題者"}さんが
                    <br />
                    お題を選んでいます
                  </h1>
                  <p className="room-subtitle">
                    決まったら、みんなで順位を予想します。
                  </p>
                </div>
              )}
            </section>
          ) : phase === "picking" && currentRound ? (
            <section className="phase-panel picking-panel">
              <p className="home-kicker">
                ROUND {String(currentRound.number).padStart(2, "0")} / PICK
                THREE
              </p>
              <h1>{currentRound.title}</h1>
              <p className="picking-prompt">
                {isRoundSetter
                  ? "あなたの1〜3位を選んでください"
                  : `${setter?.name ?? "出題者"}さんの1〜3位を予想しよう`}
              </p>
              <div
                className="ranking-progress"
                aria-label={`${rankingDraft.length}個選択済み`}
              >
                {[1, 2, 3].map((rank) => (
                  <span
                    className={
                      rankingDraft.length >= rank
                        ? "progress-slot filled"
                        : "progress-slot"
                    }
                    key={rank}
                  >
                    <small>{rank}位</small>
                    <strong>
                      {rankingDraft[rank - 1] === undefined
                        ? "·"
                        : OPTION_LETTERS[rankingDraft[rank - 1]]}
                    </strong>
                  </span>
                ))}
              </div>
              <div className="choice-grid">
                {currentRound.options.map((option, index) => {
                  const rank = rankingDraft.indexOf(index);
                  return (
                    <button
                      className={`choice-tile${rank >= 0 ? " selected" : ""}`}
                      type="button"
                      key={`${currentRound.id}-${index}`}
                      aria-pressed={rank >= 0}
                      onClick={() => toggleOption(index)}
                    >
                      <span className="choice-letter">
                        {OPTION_LETTERS[index]}
                      </span>
                      <span className="choice-text">{option}</span>
                      {rank >= 0 && (
                        <span className="choice-rank">{rank + 1}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="pick-submit-row">
                <span className="pick-secret-note">
                  回答は公開まで見えません
                </span>
                <button
                  className="button primary"
                  type="button"
                  onClick={() =>
                    ownPick && !isEditingPick
                      ? void beginPickChange()
                      : void submitPick()
                  }
                  disabled={
                    (!ownPick && rankingDraft.length !== 3) || actionBusy
                  }
                >
                  {actionBusy
                    ? isEditingPick
                      ? "回答を取り消し中…"
                      : "送信中…"
                    : ownPick && !isEditingPick
                      ? "決定を変更"
                      : "決定"}
                </button>
              </div>
              <label className="pick-memo-field">
                <span>自分用メモ</span>
                <textarea
                  value={memo}
                  maxLength={500}
                  rows={3}
                  placeholder="予想の理由や気づいたことをメモ"
                  onChange={(event) => {
                    const value = event.target.value;
                    setMemo(value);
                    if (memoKey) localStorage.setItem(memoKey, value);
                  }}
                />
                <small>この端末だけに保存され、他の人には見えません</small>
              </label>
              <div className="readiness-panel">
                <div className="readiness-heading">
                  <strong>回答状況</strong>
                  <span>
                    {readyPlayerIds.size} / {activePlayers.length}
                  </span>
                </div>
                <div className="readiness-list">
                  {activePlayers.map((player) => (
                    <span
                      className={`readiness-person${readyPlayerIds.has(player.id) ? " is-ready" : ""}`}
                      key={player.id}
                    >
                      <i aria-hidden="true">
                        {readyPlayerIds.has(player.id) ? "✓" : "·"}
                      </i>
                      {player.name}
                    </span>
                  ))}
                </div>
              </div>
              <button
                className={`button announce-button${allPlayersReady && (isHost || isRoundSetter) ? " ready" : ""}`}
                type="button"
                onClick={() => void revealResults()}
                disabled={
                  !allPlayersReady || (!isHost && !isRoundSetter) || actionBusy
                }
              >
                {!allPlayersReady
                  ? "全員の回答を待っています"
                  : isHost || isRoundSetter
                    ? "結果発表"
                    : "ホストまたは出題者が結果を発表します"}
              </button>
            </section>
          ) : phase === "revealed" && currentRound ? (
            <section className="phase-panel result-panel">
              <p className="home-kicker">
                THE REVEAL / ROUND{" "}
                {String(currentRound.number).padStart(2, "0")}
              </p>
              <h1>
                みんなの順位は
                <br className="mobile-break" />
                こうなりました。
              </h1>
              <div className="answer-block">
                <span className="answer-label">
                  {setter?.name ?? "出題者"}さんのランキング
                </span>
                <RankingDisplay
                  ranking={setterPick?.ranking}
                  options={currentRound.options}
                />
              </div>
              <div className="result-list">
                {resultRows.map(({ player, score, pick }) => (
                  <article
                    className={`result-row${player.id === currentRound.setter_player_id ? " setter-result" : ""}`}
                    key={player.id}
                  >
                    <div className="result-player">
                      <span className="player-seat">
                        {String(player.seat).padStart(2, "0")}
                      </span>
                      <strong>{player.name}</strong>
                      {player.id === currentRound.setter_player_id && (
                        <span className="host-tag">出題者</span>
                      )}
                    </div>
                    <div className="result-ranking">
                      {pick ? (
                        <RankingDisplay
                          ranking={pick.ranking}
                          options={currentRound.options}
                          compact
                        />
                      ) : (
                        <span className="not-submitted">未提出</span>
                      )}
                    </div>
                    <div className="result-score">
                      <span
                        className={`result-role ${ROLE_CLASS[score?.role ?? "未参加"] ?? "role-pending"}`}
                      >
                        {score?.role ?? "未参加"}
                      </span>
                      <strong>+{score?.points ?? 0}</strong>
                    </div>
                  </article>
                ))}
              </div>
              {isHost || isRoundSetter ? (
                <button
                  className="button primary wide-button next-round-button"
                  type="button"
                  onClick={() => void nextRound()}
                  disabled={actionBusy}
                >
                  {actionBusy ? "更新中…" : "次のラウンドへ"}
                  <span aria-hidden="true">→</span>
                </button>
              ) : (
                <p className="waiting-next-note">
                  出題者が次のラウンドを準備しています。
                </p>
              )}
              {memo.trim() && (
                <aside className="revealed-memo" aria-label="自分用メモ">
                  <span>このラウンドの自分用メモ</span>
                  <p>{memo}</p>
                </aside>
              )}
            </section>
          ) : phase === "finished" ? (
            <section className="phase-panel final-panel">
              <p className="home-kicker">GAME COMPLETE</p>
              <h1>最終ランキング</h1>
              <p className="room-subtitle">全ラウンドの獲得ポイント</p>
              <ol className="final-ranking-list">
                {scoreboard.map((player, index) => (
                  <li className="final-ranking-row" key={player.id}>
                    <span className={`final-rank rank-${index + 1}`}>
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <strong>{player.name}</strong>
                    {index === 0 && <span className="winner-tag">WINNER</span>}
                    <span className="final-points">
                      {totalScores.get(player.id) ?? 0}
                      <small> pt</small>
                    </span>
                  </li>
                ))}
              </ol>
              <Link className="button secondary wide-button" to="/">
                トップへ戻る
              </Link>
              <section
                className="score-breakdown-panel"
                aria-labelledby="score-breakdown-title"
              >
                <div className="score-breakdown-heading">
                  <p className="home-kicker">ROUND BY ROUND</p>
                  <h2 id="score-breakdown-title">得点の内訳</h2>
                </div>
                {playerScoreBreakdown.length === 0 ? (
                  <p className="score-breakdown-empty">
                    公開済みラウンドの得点はありません。
                  </p>
                ) : (
                  <div className="score-breakdown-list">
                    {playerScoreBreakdown.map((player) => (
                      <section
                        className="score-breakdown-player"
                        key={player.playerId}
                      >
                        <header className="score-breakdown-player-heading">
                          <strong>{player.playerName}</strong>
                          <b>
                            {player.totalPoints}
                            <small> pt</small>
                          </b>
                        </header>
                        <div className="score-breakdown-player-details">
                          <span>内訳</span>
                          {player.rounds.length === 0 ? (
                            <p>獲得ポイントなし</p>
                          ) : (
                            <ul>
                              {player.rounds.map((entry) => (
                                <li key={`${player.playerId}:${entry.roundId}`}>
                                  <span>{entry.setterName}さん出題時</span>
                                  <small>{entry.title}</small>
                                  <b>→ {entry.points} pt</b>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </section>
            </section>
          ) : null}
        </section>

        <aside className="room-side-column">
          <section className="room-players-panel">
            <div className="side-heading">
              <h2>参加者</h2>
              <span>
                {activePlayers.length} / {players.length}人
              </span>
            </div>
            <ul className="room-player-list">
              {players.map((player) => (
                <li className="room-player-item" key={player.id}>
                  <span className="player-seat">
                    {String(player.seat).padStart(2, "0")}
                  </span>
                  <strong>{player.name}</strong>
                  {player.id === currentPlayer?.id && (
                    <span className="you-tag">あなた</span>
                  )}
                  {player.user_id === room.host_user_id && (
                    <span className="host-tag">HOST</span>
                  )}
                  {!player.is_active && (
                    <span className="inactive-player-tag">不参加</span>
                  )}
                  {phase === "picking" &&
                    currentRound &&
                    player.is_active &&
                    readyPlayerIds.has(player.id) && (
                      <span className="ready-dot" title="回答済み" />
                    )}
                  {isHost &&
                    room.status === "playing" &&
                    player.is_active &&
                    player.user_id !== userId && (
                      <button
                        className="player-remove-button"
                        type="button"
                        onClick={() => void deactivatePlayer(player)}
                        disabled={removingPlayerId === player.id}
                        aria-label={`${player.name}さんを不参加にする`}
                      >
                        {removingPlayerId === player.id ? "…" : "外す"}
                      </button>
                    )}
                </li>
              ))}
            </ul>
          </section>

          <section className="room-score-panel">
            <div className="side-heading">
              <h2>{phase === "finished" ? "最終得点" : "累計得点"}</h2>
              <span>POINTS</span>
            </div>
            <ol className="score-list">
              {scoreboard.map((player, index) => (
                <li className="score-item" key={player.id}>
                  <span className="score-position">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="score-player-name">{player.name}</span>
                  <strong>{totalScores.get(player.id) ?? 0}</strong>
                </li>
              ))}
            </ol>
          </section>

          {isHost && phase !== "lobby" && phase !== "finished" && (
            <button
              className="button quiet end-game-button"
              type="button"
              onClick={() => void finishGame()}
              disabled={actionBusy}
            >
              ゲーム終了
            </button>
          )}
          <Link className="room-home-link" to="/">
            トップ画面へ
          </Link>
        </aside>
      </div>
    </main>
  );
}

function RankingDisplay({
  ranking,
  options,
  compact = false,
}: {
  ranking?: number[];
  options: string[];
  compact?: boolean;
}) {
  if (!ranking)
    return <p className="ranking-unavailable">回答を読み込めませんでした。</p>;
  return (
    <ol className={`revealed-ranking${compact ? " compact" : ""}`}>
      {ranking.map((optionIndex, rank) => (
        <li key={`${rank}-${optionIndex}`}>
          <span className="revealed-rank-number">{rank + 1}</span>
          <span className="revealed-option-letter">
            {OPTION_LETTERS[optionIndex]}
          </span>
          <strong>{options[optionIndex]}</strong>
        </li>
      ))}
    </ol>
  );
}
