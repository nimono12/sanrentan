import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Tables } from "../lib/database.types";
import {
  ensureAnonymousSession,
  getAnonymousSessionErrorMessage,
  supabase,
} from "../lib/supabase";
import {
  getLobbyMinutesRemaining,
  isLobbyExpired,
  LOBBY_TIMEOUT_MS,
} from "../lib/roomLifecycle";

const NAME_KEY = "sanrentan.playerName";
const ROOM_KEY = "sanrentan.lastRoomCode";

type OpenRoom = Pick<
  Tables<"rooms">,
  "id" | "code" | "host_user_id" | "created_at"
> & {
  hostName: string;
  playerCount: number;
};

function makeRoomCode() {
  const randomValue = new Uint32Array(1);
  crypto.getRandomValues(randomValue);
  return String(randomValue[0] % 10000).padStart(4, "0");
}

export default function PlayerHome() {
  const navigate = useNavigate();
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "");
  const [code, setCode] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [openRooms, setOpenRooms] = useState<OpenRoom[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [joiningRoomCode, setJoiningRoomCode] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const lastRoomCode = localStorage.getItem(ROOM_KEY);

  useEffect(() => {
    if (name.trim()) localStorage.setItem(NAME_KEY, name.trim());
    else localStorage.removeItem(NAME_KEY);
  }, [name]);

  useEffect(() => {
    let active = true;
    void ensureAnonymousSession()
      .then((session) => {
        if (active && session) setUserId(session.user.id);
      })
      .catch((error: unknown) => {
        if (active) setMessage(getAnonymousSessionErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadOpenRooms = useCallback(async () => {
    if (!userId) return;
    setRoomsLoading(true);
    const { data: rooms, error: roomsError } = await supabase
      .from("rooms")
      .select("id, code, host_user_id, created_at")
      .eq("status", "lobby")
      .gt("created_at", new Date(Date.now() - LOBBY_TIMEOUT_MS).toISOString())
      .order("created_at", { ascending: false });

    if (roomsError) {
      setOpenRooms([]);
      setRoomsLoading(false);
      return;
    }

    if (!rooms?.length) {
      setOpenRooms([]);
      setRoomsLoading(false);
      return;
    }

    const { data: players, error: playersError } = await supabase
      .from("players")
      .select("room_id, user_id, name")
      .in(
        "room_id",
        rooms.map((room) => room.id),
      );

    if (playersError) {
      setOpenRooms([]);
      setRoomsLoading(false);
      return;
    }

    setOpenRooms(
      rooms.map((room) => {
        const roomPlayers = (players ?? []).filter(
          (player) => player.room_id === room.id,
        );
        return {
          ...room,
          hostName:
            roomPlayers.find((player) => player.user_id === room.host_user_id)
              ?.name ?? "参加者",
          playerCount: roomPlayers.length,
        };
      }),
    );
    setRoomsLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void loadOpenRooms();
    const channel = supabase
      .channel("open-lobby-list")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms" },
        () => void loadOpenRooms(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "players" },
        () => void loadOpenRooms(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadOpenRooms, userId]);

  function rememberName() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setMessage("プレイヤー名を入力してください。");
      return null;
    }
    localStorage.setItem(NAME_KEY, trimmedName);
    return trimmedName;
  }

  async function createRoom() {
    const playerName = rememberName();
    if (!playerName || !userId) return;
    setBusy(true);
    setMessage("");

    try {
      let createdRoom: { id: string; code: string } | null = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const roomCode = makeRoomCode();
        const { data, error } = await supabase
          .from("rooms")
          .insert({ code: roomCode, host_user_id: userId })
          .select("id, code")
          .single();
        if (!error && data) {
          createdRoom = data;
          break;
        }
        if (error?.code !== "23505") throw error;
      }

      if (!createdRoom)
        throw new Error("部屋番号を作れませんでした。もう一度お試しください。");
      const { error: playerError } = await supabase.from("players").insert({
        room_id: createdRoom.id,
        user_id: userId,
        name: playerName,
        seat: 1,
      });
      if (playerError) throw playerError;

      localStorage.setItem(ROOM_KEY, createdRoom.code);
      navigate(`/room/${createdRoom.code}`);
    } catch (error) {
      setMessage(
        error instanceof Error && error.message.startsWith("部屋番号")
          ? error.message
          : "部屋を作れませんでした。通信状態を確認して、もう一度お試しください。",
      );
    } finally {
      setBusy(false);
    }
  }

  function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const playerName = rememberName();
    if (!playerName) return;
    if (!userId) {
      setMessage(
        "接続を準備しています。少し待ってからもう一度お試しください。",
      );
      return;
    }
    const roomCode = code.replace(/\D/g, "").slice(0, 4);
    if (roomCode.length !== 4) {
      setMessage("4桁の合言葉を入力してください。");
      return;
    }
    localStorage.setItem(ROOM_KEY, roomCode);
    navigate(`/room/${roomCode}`);
  }

  function joinOpenRoom(roomCode: string) {
    if (!rememberName()) return;
    if (!userId) {
      setMessage(
        "接続を準備しています。少し待ってからもう一度お試しください。",
      );
      return;
    }
    setJoiningRoomCode(roomCode);
    localStorage.setItem(ROOM_KEY, roomCode);
    navigate(`/room/${roomCode}`);
  }

  const visibleOpenRooms = openRooms.filter(
    (room) => !isLobbyExpired("lobby", room.created_at, now),
  );

  return (
    <main className="home-page">
      <header className="home-header">
        <Link className="home-brand" to="/" aria-label="サンレンタン">
          <span className="home-brand-mark">三</span>
          <span>サンレンタン</span>
        </Link>
        <nav className="home-header-links" aria-label="メニュー">
          <Link className="home-admin-link" to="/history">
            プレイ履歴
          </Link>
          <Link className="home-admin-link" to="/admin">
            管理者
          </Link>
        </nav>
      </header>

      <section className="home-main" aria-labelledby="home-title">
        <div className="home-intro">
          <p className="home-kicker">PICK YOUR THREE</p>
          <h1 id="home-title">
            人の「好き」を、
            <br />
            当てにいこう。
          </h1>
          <div className="home-rank-stamp" aria-hidden="true">
            <span>1</span>
            <span>2</span>
            <span>3</span>
          </div>
          <p className="home-description">
            お題の7択から、あの人の1位・2位・3位を予想。
            <br />
            みんなの感覚を持ち寄って遊ぶランキングゲーム。
          </p>
        </div>

        <section className="home-entry" aria-label="ゲームに参加">
          <label className="home-name-field">
            <span>プレイヤー名</span>
            <input
              type="text"
              value={name}
              maxLength={24}
              autoComplete="nickname"
              placeholder="呼ばれたい名前"
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <button
            className="button primary home-create-button"
            type="button"
            onClick={() => void createRoom()}
            disabled={busy || !userId}
          >
            <span className="button-icon" aria-hidden="true">
              ＋
            </span>
            <span>{busy ? "部屋を準備中…" : "部屋を作る"}</span>
          </button>

          <div className="home-join-divider">
            <span>または</span>
          </div>

          <form className="home-join-form" onSubmit={joinRoom}>
            <label htmlFor="room-code">合言葉で参加</label>
            <div className="home-code-row">
              <input
                id="room-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{4}"
                maxLength={4}
                value={code}
                placeholder="0000"
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 4))
                }
              />
              <button
                className="button secondary"
                type="submit"
                disabled={!userId}
              >
                参加する
              </button>
            </div>
          </form>

          {lastRoomCode && (
            <Link className="home-resume-link" to={`/room/${lastRoomCode}`}>
              前回の部屋 {lastRoomCode} に戻る <span aria-hidden="true">→</span>
            </Link>
          )}
          {message && (
            <p className="home-message" role="alert">
              {message}
            </p>
          )}
          {!userId && !message && (
            <p className="home-connect-note">接続しています…</p>
          )}
        </section>
      </section>
      <section
        className="open-rooms-section"
        aria-labelledby="open-rooms-title"
      >
        <div className="open-rooms-heading">
          <div>
            <p className="home-kicker">OPEN LOBBIES</p>
            <h2 id="open-rooms-title">参加受付中の部屋</h2>
          </div>
          <span className="open-rooms-total">
            {visibleOpenRooms.length} 部屋
          </span>
        </div>
        {roomsLoading && visibleOpenRooms.length === 0 ? (
          <p className="open-rooms-empty">部屋を確認しています…</p>
        ) : visibleOpenRooms.length === 0 ? (
          <p className="open-rooms-empty">
            いま開いている部屋はありません。部屋を作って友だちを招待しましょう。
          </p>
        ) : (
          <div className="open-room-list">
            {visibleOpenRooms.map((openRoom) => (
              <button
                className="open-room-row"
                type="button"
                key={openRoom.id}
                onClick={() => joinOpenRoom(openRoom.code)}
                disabled={joiningRoomCode === openRoom.code}
              >
                <span className="open-room-avatar" aria-hidden="true">
                  {openRoom.hostName.slice(0, 1)}
                </span>
                <span className="open-room-details">
                  <strong>{openRoom.hostName}さんが部屋を開いています</strong>
                  <small>
                    合言葉 {openRoom.code} ・ 開設{" "}
                    {new Date(openRoom.created_at).toLocaleString("ja-JP", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                </span>
                <span className="open-room-count">
                  <span className="open-room-number">
                    {openRoom.playerCount}
                    <small>人</small>
                  </span>
                  <small className="open-room-expiry">
                    あと{getLobbyMinutesRemaining(openRoom.created_at, now)}分
                  </small>
                </span>
                <span className="open-room-join">
                  {joiningRoomCode === openRoom.code ? "移動中…" : "参加"}
                  <span aria-hidden="true">→</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
      <footer className="home-footer">
        <span>みんなの順位が、少しずつ見えてくる。</span>
        <span>01 / SANRENTAN</span>
      </footer>
    </main>
  );
}
