import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を設定してください。",
  );
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey);

export function getAnonymousSessionErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (
    message.includes("anonymous") &&
    (message.includes("disabled") || message.includes("not enabled"))
  ) {
    return "Supabaseで匿名サインインが無効です。Authentication → Sign In / Providers で Anonymous Sign-Ins を有効にしてください。";
  }
  if (message.includes("failed to fetch") || message.includes("network")) {
    return "Supabaseに接続できません。ネットワークとVercelの環境変数を確認してください。";
  }
  return "Supabase認証に失敗しました。Authenticationの設定と環境変数を確認してください。";
}

export async function ensureAnonymousSession() {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (sessionData.session) return sessionData.session;

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return data.session;
}
