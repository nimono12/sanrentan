# サンレンタン

サークルのメンバー同士で遊ぶ、7択ランキング予想ゲームです。スマートフォン・PCのブラウザーから参加できます。

- フロントエンド: Vite + React + TypeScript（HashRouter）
- バックエンド: Supabase（Postgres / Auth / Realtime）
- デプロイ: Vercel Hobby

## セットアップ

### 1. Supabaseプロジェクトを作成

1. [Supabase Dashboard](https://supabase.com/dashboard) でプロジェクトを作成します。
2. プロジェクトの `Project URL` と `anon` または `publishable` キーを控えます。どちらもブラウザーから利用される値です。`service_role` キーは絶対に設定・公開しないでください。
3. Dashboard の **SQL Editor** を開き、`supabase/schema.sql` の全内容を貼り付けて実行します。
4. 続けて `supabase/seed.sql` の全内容を貼り付けて実行します。オリジナルのお題が10件登録されます。
5. 以前のバージョンでテーブルを作成済みの場合だけ、`supabase/cleanup_expired_rooms.sql`、`supabase/recover_abandoned_players.sql`、`supabase/admin_delete_play_history.sql` をSQL Editorでそれぞれ実行します。新規プロジェクトでは各機能が `schema.sql` に含まれるため、この手順は不要です。

スキーマのSQLはテーブル、アクセス制御（RLS）、提出フラグ用トリガー、Realtime publication、期限切れ待合室を削除するCronジョブ、離脱者対応、管理者向け履歴削除関数を作成します。待合室は開設から30分で一覧・参加画面から非表示になり、Cronが毎分確認して実データと参加データを削除します。そのためDBからの削除は30分経過後、最大で約1分後になります。ゲーム開始済みの部屋は削除されません。

ゲーム中に匿名セッションを復元できない参加者が残った場合、ホストは参加者一覧の「外す」からその人を不参加にできます。不参加者は回答待ちと今後の出題者交代から外れ、過去の得点は残ります。出題者が離脱したラウンドはホストへ担当を移します。同じ認証セッションの本人が戻った場合は「参加に戻る」を選べます。

回答を決定した後に変更する場合は、「決定を変更」を押すと一度提出状態が解除されます。選び直して再度「決定」するまで結果発表には進めません。トップ画面の「プレイ履歴」では、同じ匿名セッションで参加したゲームの公開済みラウンドと出題者のランキングを確認できます。

プレイ履歴一覧には全プレイヤー共通の公開済みゲームが新しい順に表示され、各部屋の最新3ラウンドをプレビューします。部屋の詳細を開くと全ラウンドの全員の回答と得点を見られます。管理者でログインしている場合は履歴を削除できます。削除すると部屋・参加者・ラウンド・回答データがすべて削除され、元に戻せません。

### 2. 匿名サインインを有効化

プレイヤーはメール登録せずに参加します。Supabase Dashboardで次を有効にしてください。

1. **Authentication** → **Sign In / Providers** を開きます。
2. **Anonymous Sign-Ins**（匿名サインイン）を有効にして保存します。

### 3. 管理者ユーザーを登録

1. **Authentication** → **Users** から **Add user** を選び、管理者のメールアドレスとパスワードを登録します。
2. 作成したユーザーのUUID（User UID）をコピーします。
3. **SQL Editor** で次のSQLを実行し、UUIDを置き換えます。

```sql
insert into public.admins (user_id)
values ('ここに管理者ユーザーのUUID');
```

`/#/admin` を開き、登録したメールアドレスとパスワードでログインします。`admins` に登録されていないユーザーは管理画面を利用できません。

## ローカルで起動

Node.js 22以降を推奨します。リポジトリのルートで実行してください。

```sh
npm install
cp .env.example .env
```

`.env` を開き、Supabase Dashboard の **Project Settings** → **API** にある値を設定します。

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-or-publishable-key
```

開発サーバーを起動します。

```sh
npm run dev
```

表示されたローカルURLをブラウザーで開きます。コード変更後に確認するときは、次のコマンドも利用できます。

```sh
npm test
npm run build
```

## 遊び方

1. トップ画面でプレイヤー名を入力し、ホストが「部屋を作る」を押して4桁の合言葉を共有します。他の人は合言葉で参加します。
2. 2人以上集まったらホストがゲームを開始します。
3. 出題者が未使用のお題を選ぶか、ランダムで決めます。
4. 全員がA〜Gから1位、2位、3位を選んで決定します。公開までは回答の中身は見えず、提出状況だけが共有されます。
5. 全員の回答後、出題者またはホストが結果を発表します。役と点数は公開済み回答から計算されます。
6. 出題者を交代してラウンドを続けます。ホストがゲームを終了すると最終順位が表示されます。

名前と直近の部屋番号はブラウザーのlocalStorageに保存されます。参加者の識別にはSupabase匿名セッションを使うため、同じブラウザー・同じセッションで部屋URLを再度開くと復帰できます。

## Vercelにデプロイ

1. このリポジトリをGitHubへpushします。
2. [Vercel](https://vercel.com/new) にログインし、**Add New…** → **Project** からGitHubリポジトリをImportします。
3. Framework Presetは **Vite** を選びます。Build Commandは `npm run build`、Output Directoryは `dist` です（通常は自動検出されます）。
4. Project Settings の **Environment Variables** に以下を登録します。ProductionだけでなくPreviewでも使う場合は、対象環境をそれぞれ選択してください。
   - `VITE_SUPABASE_URL`: SupabaseのProject URL
   - `VITE_SUPABASE_ANON_KEY`: Supabaseのanonまたはpublishableキー
5. **Deploy** を実行します。以後、GitHubの対象ブランチへpushすると再デプロイされます。

画面遷移にはHashRouterを使うため、Vercel側の追加リライト設定は不要です。Viteは環境変数をビルド時に読み込むので、値を変更した場合は再デプロイしてください。

## セキュリティ

`VITE_` で始まる環境変数はフロントエンドへ含まれます。ここには公開前提のanon/publishableキーだけを設定し、データの読み書き権限はSupabaseのRLSで制限してください。`service_role` キーや管理者パスワードを `.env` に置いてブラウザーへ配信してはいけません。
