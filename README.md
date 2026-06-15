# Team Task Manager

チームでタスクを管理するためのシンプルな Kanban ボードアプリです。
外部依存ゼロ（Node.js 標準モジュールと組み込みの `node:sqlite` のみ）で動作します。

## 機能

- 📋 **Kanban ボード** — 未着手 / 進行中 / 完了 の 3 カラム
- 🖱️ **ドラッグ & ドロップ** でステータス変更
- ✅ タスクの作成・編集・削除（タイトル / 説明 / 優先度 / 期限 / 担当者）
- 👥 **チームメンバー管理**（追加・削除）
- 🔍 担当者でのフィルタリング
- ⏰ 期限切れタスクのハイライト表示
- 🎨 優先度（高 / 中 / 低）の色分け

## 必要環境

- Node.js **22.5 以上**（組み込みの `node:sqlite` を使用）

## セットアップ

```bash
npm start
```

ブラウザで http://localhost:3000 を開きます。

ポートを変更する場合:

```bash
PORT=8080 npm start
```

データは `data/tasks.db`（SQLite）に保存されます。初回起動時にデモ用メンバー
（Alice, Bob）が自動で作成されます。

## プロジェクト構成

```
.
├── package.json
├── src/
│   ├── server.js   # HTTP サーバー + REST API + 静的配信
│   └── db.js       # SQLite スキーマ & データアクセス層
└── public/
    ├── index.html  # 画面
    ├── styles.css  # スタイル
    └── app.js      # フロントエンドロジック
```

## REST API

| メソッド | パス | 説明 |
|---------|------|------|
| GET    | `/api/tasks`            | タスク一覧（`?status=`, `?assignee_id=` でフィルタ） |
| POST   | `/api/tasks`            | タスク作成 |
| GET    | `/api/tasks/:id`        | タスク取得 |
| PATCH  | `/api/tasks/:id`        | タスク更新 |
| DELETE | `/api/tasks/:id`        | タスク削除 |
| GET    | `/api/members`          | メンバー一覧 |
| POST   | `/api/members`          | メンバー追加 |
| DELETE | `/api/members/:id`      | メンバー削除 |

### タスクのフィールド

| フィールド | 型 | 値 |
|-----------|----|----|
| `title`       | string | 必須 |
| `description` | string | 任意 |
| `status`      | string | `todo` / `in_progress` / `done` |
| `priority`    | string | `low` / `medium` / `high` |
| `assignee_id` | number | メンバー ID（任意） |
| `due_date`    | string | `YYYY-MM-DD`（任意） |
