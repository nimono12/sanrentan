import { Suspense, lazy } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";

const AdminPage = lazy(() => import("./pages/AdminPage"));
const HistoryDetailPage = lazy(() => import("./pages/HistoryDetailPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const PlayerHome = lazy(() => import("./pages/PlayerHome"));
const RoomPage = lazy(() => import("./pages/RoomPage"));

export default function App() {
  if (
    !import.meta.env.VITE_SUPABASE_URL ||
    !import.meta.env.VITE_SUPABASE_ANON_KEY
  ) {
    return (
      <main className="config-error-page">
        <p className="home-kicker">SETUP REQUIRED</p>
        <h1>接続設定がありません</h1>
        <p>
          VercelのProject Settings → Environment Variablesに
          <code>VITE_SUPABASE_URL</code> と<code>VITE_SUPABASE_ANON_KEY</code>{" "}
          を登録し、再デプロイしてください。
        </p>
      </main>
    );
  }

  return (
    <HashRouter>
      <Suspense
        fallback={<main className="room-loading">画面を読み込んでいます…</main>}
      >
        <Routes>
          <Route path="/" element={<PlayerHome />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/history/:roomId" element={<HistoryDetailPage />} />
          <Route path="/room/:code" element={<RoomPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </HashRouter>
  );
}
