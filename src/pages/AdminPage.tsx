import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import type { Tables } from "../lib/database.types";

type Odai = Tables<"odai">;
type Authorization =
  | "checking"
  | "signed-out"
  | "admin"
  | "forbidden"
  | "error";
type Draft = { title: string; options: string[] };

const emptyDraft = (): Draft => ({ title: "", options: Array(7).fill("") });
const optionLetters = ["A", "B", "C", "D", "E", "F", "G"];

export default function AdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authorization, setAuthorization] = useState<Authorization>("checking");
  const [authorizationMessage, setAuthorizationMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [topics, setTopics] = useState<Odai[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [listMessage, setListMessage] = useState("");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setUser(session?.user ?? null);
        setAuthReady(true);
        setAuthMessage("");
      },
    );

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthMessage("ログイン状態を確認できませんでした。");
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setAuthorization("signed-out");
      setAuthorizationMessage("");
      return;
    }

    let active = true;
    setAuthorization("checking");
    void supabase
      .from("admins")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setAuthorizationMessage(
            "管理者権限を確認できませんでした。Supabaseの設定を確認してください。",
          );
          setAuthorization("error");
          return;
        }
        setAuthorization(data ? "admin" : "forbidden");
      });

    return () => {
      active = false;
    };
  }, [authReady, user]);

  async function loadTopics() {
    setTopicsLoading(true);
    const { data, error } = await supabase
      .from("odai")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      setListMessage(
        "お題を読み込めませんでした。接続設定を確認してください。",
      );
    } else {
      setTopics(data ?? []);
      setListMessage("");
    }
    setTopicsLoading(false);
  }

  useEffect(() => {
    if (authorization === "admin") void loadTopics();
  }, [authorization]);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSigningIn(true);
    setAuthMessage("");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error)
      setAuthMessage("メールアドレスまたはパスワードを確認してください。");
    setSigningIn(false);
  }

  async function handleSignOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setAuthMessage("ログアウトできませんでした。");
  }

  function startEditing(topic: Odai) {
    setEditingId(topic.id);
    setDraft({ title: topic.title, options: [...topic.options] });
    setFormMessage("");
  }

  function resetDraft() {
    setEditingId(null);
    setDraft(emptyDraft());
    setFormMessage("");
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.title.trim();
    const options = draft.options.map((option) => option.trim());
    if (!title) {
      setFormMessage("タイトルを入力してください。");
      return;
    }
    if (options.length !== 7 || options.some((option) => !option)) {
      setFormMessage("選択肢A〜Gをすべて入力してください。");
      return;
    }

    setSaving(true);
    setFormMessage("");
    const result = editingId
      ? await supabase
          .from("odai")
          .update({ title, options })
          .eq("id", editingId)
      : await supabase.from("odai").insert({ title, options });

    if (result.error) {
      setFormMessage(
        "保存できませんでした。入力内容と接続を確認してください。",
      );
      setSaving(false);
      return;
    }

    resetDraft();
    await loadTopics();
    setSaving(false);
  }

  async function handleDelete(topic: Odai) {
    if (!window.confirm(`「${topic.title}」を削除しますか？`)) return;
    const { error } = await supabase.from("odai").delete().eq("id", topic.id);
    if (error) {
      setListMessage("削除できませんでした。接続を確認してください。");
      return;
    }
    if (editingId === topic.id) resetDraft();
    await loadTopics();
  }

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleTopics = topics.filter((topic) =>
    `${topic.title} ${topic.options.join(" ")}`
      .toLocaleLowerCase()
      .includes(normalizedSearch),
  );

  if (!authReady || authorization === "checking") {
    return <main className="admin-state">ログイン状態を確認しています…</main>;
  }

  if (authorization === "signed-out") {
    return (
      <main className="admin-login-page">
        <Link className="admin-back-link" to="/">
          ← プレイヤー画面
        </Link>
        <section className="admin-login-panel" aria-labelledby="login-title">
          <p className="admin-eyebrow">SANRENTAN / ADMIN</p>
          <h1 id="login-title">管理者ログイン</h1>
          <p className="admin-muted">
            登録済みの管理者アカウントでログインしてください。
          </p>
          <form className="admin-login-form" onSubmit={handleSignIn}>
            <label>
              メールアドレス
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              パスワード
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            {authMessage && (
              <p className="admin-message error" role="alert">
                {authMessage}
              </p>
            )}
            <button
              className="button primary full-width"
              type="submit"
              disabled={signingIn}
            >
              {signingIn ? "ログイン中…" : "ログイン"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (authorization === "forbidden" || authorization === "error") {
    return (
      <main className="admin-state denied-state">
        <p className="admin-eyebrow">SANRENTAN / ADMIN</p>
        <h1>権限がありません</h1>
        {authorizationMessage && (
          <p className="admin-message error">{authorizationMessage}</p>
        )}
        <div className="denied-actions">
          <Link className="button secondary" to="/">
            プレイヤー画面へ
          </Link>
          <button
            className="button quiet"
            type="button"
            onClick={handleSignOut}
          >
            ログアウト
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="admin-page">
      <header className="admin-header">
        <Link
          className="admin-wordmark"
          to="/"
          aria-label="サンレンタン トップ"
        >
          <span className="wordmark-mark">三</span>
          <span>サンレンタン</span>
          <span className="wordmark-divider" />
          <span className="wordmark-section">管理</span>
        </Link>
        <div className="admin-header-actions">
          <span className="admin-account">{user?.email}</span>
          <button
            className="header-signout"
            type="button"
            onClick={handleSignOut}
          >
            ログアウト
          </button>
        </div>
      </header>

      <main className="admin-main">
        <div className="admin-heading-row">
          <div>
            <p className="admin-eyebrow">QUESTION LIBRARY</p>
            <h1>お題ライブラリ</h1>
            <p className="admin-muted">
              ゲームで使うお題と7つの選択肢を管理します。
            </p>
          </div>
          <span className="topic-count">
            <strong>{topics.length}</strong> 件
          </span>
        </div>

        <div className="admin-content-grid">
          <section className="topic-section" aria-labelledby="topic-list-title">
            <div className="section-heading">
              <h2 id="topic-list-title">登録済みのお題</h2>
              <label className="search-control">
                <span className="visually-hidden">お題を検索</span>
                <span aria-hidden="true">⌕</span>
                <input
                  type="search"
                  placeholder="タイトル・選択肢を検索"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
            </div>

            {listMessage && (
              <p className="admin-message error" role="alert">
                {listMessage}
              </p>
            )}
            {topicsLoading ? (
              <p className="list-empty">お題を読み込んでいます…</p>
            ) : visibleTopics.length === 0 ? (
              <p className="list-empty">
                {search
                  ? "一致するお題はありません。"
                  : "お題がまだありません。"}
              </p>
            ) : (
              <ul className="topic-list">
                {visibleTopics.map((topic) => (
                  <li className="topic-row" key={topic.id}>
                    <div className="topic-copy">
                      <h3>{topic.title}</h3>
                      <ol className="topic-options">
                        {topic.options.map((option, index) => (
                          <li key={`${topic.id}-${index}`}>
                            <span>{optionLetters[index]}</span>
                            {option}
                          </li>
                        ))}
                      </ol>
                    </div>
                    <div className="topic-actions">
                      <button
                        className="button small secondary"
                        type="button"
                        onClick={() => startEditing(topic)}
                      >
                        編集
                      </button>
                      <button
                        className="button small danger"
                        type="button"
                        onClick={() => void handleDelete(topic)}
                      >
                        削除
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <aside className="editor-panel" aria-labelledby="editor-title">
            <div className="editor-heading">
              <p className="admin-eyebrow">
                {editingId ? "EDIT TOPIC" : "NEW TOPIC"}
              </p>
              <h2 id="editor-title">
                {editingId ? "お題を編集" : "お題を追加"}
              </h2>
            </div>
            <form className="topic-form" onSubmit={handleSave}>
              <label className="title-field">
                お題のタイトル
                <input
                  type="text"
                  maxLength={120}
                  value={draft.title}
                  onChange={(event) =>
                    setDraft({ ...draft, title: event.target.value })
                  }
                  placeholder="例：一週間だけ身につけるならどの能力？"
                  required
                />
              </label>
              <fieldset className="options-fieldset">
                <legend>
                  選択肢 <span>7つ必須</span>
                </legend>
                {draft.options.map((option, index) => (
                  <label className="option-field" key={optionLetters[index]}>
                    <span>{optionLetters[index]}</span>
                    <input
                      type="text"
                      maxLength={100}
                      value={option}
                      onChange={(event) => {
                        const options = [...draft.options];
                        options[index] = event.target.value;
                        setDraft({ ...draft, options });
                      }}
                      aria-label={`選択肢 ${optionLetters[index]}`}
                      required
                    />
                  </label>
                ))}
              </fieldset>
              {formMessage && (
                <p className="admin-message error" role="alert">
                  {formMessage}
                </p>
              )}
              <div className="form-actions">
                {editingId && (
                  <button
                    className="button secondary"
                    type="button"
                    onClick={resetDraft}
                    disabled={saving}
                  >
                    編集をやめる
                  </button>
                )}
                <button
                  className="button primary"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? "保存中…" : editingId ? "変更を保存" : "お題を追加"}
                </button>
              </div>
            </form>
          </aside>
        </div>
      </main>
    </div>
  );
}
