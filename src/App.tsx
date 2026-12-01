import { Suspense, lazy } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";

const AdminPage = lazy(() => import("./pages/AdminPage"));
const PlayerHome = lazy(() => import("./pages/PlayerHome"));
const RoomPage = lazy(() => import("./pages/RoomPage"));

export default function App() {
  return (
    <HashRouter>
      <Suspense
        fallback={<main className="room-loading">画面を読み込んでいます…</main>}
      >
        <Routes>
          <Route path="/" element={<PlayerHome />} />
          <Route path="/room/:code" element={<RoomPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </HashRouter>
  );
}
