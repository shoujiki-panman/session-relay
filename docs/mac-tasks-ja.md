# iPhoneからMacに作業を頼み、同じ会話で結果を受け取る

たとえば「Macでテストを実行して、成否だけ教えて」と頼めます。使うAIには、本人がMacで登録した作業名だけを掲示します。短い作業は呼び出しの中で完了します。長い作業では発行した受付番号で進捗を確認します。

## まず1分で試す

Node.js 24 と Git を用意します。いま使っている Relay に影響しないよう別のフォルダで試せます。

```sh
git clone --branch feature/relay-task-results --single-branch https://github.com/shoujiki-panman/session-relay.git relay-tasks
cd relay-tasks
npm ci --ignore-scripts
npm run build
node bin/relay.js tasks demo
```

このデモでは、同じプロセス内の MCP クライアントがサーバーに依頼し、サーバーが Node.js で起動ファイルの構文を検査して結果を返します。3行目に成功と出れば往復できています。デモ自体はポートを開かず、実際の設定、会話、画面を読みません。

## スマホから使う

1. 既存の [Cloudflare Access と Tunnel の設定](remote-mcp-ja.md) を確認します。Macを起動してオンラインにしておきます。
2. 以下のメールアドレスを Access の本人アドレスに置き換えて設定を作ります。初期状態で登録されるのは構文検査の `relay_check` だけです。

   ```sh
   node bin/relay.js tasks init you@example.com
   node bin/relay.js tasks check
   ```

3. 外向きのサーバーをこの版に切り替えます。元の `SESSION_RELAY_ACCESS_TEAM_DOMAIN` と `SESSION_RELAY_ACCESS_AUD` を使い、起動引数に `--tasks` を追加します。launchd を使っている場合は [設定例](../examples/launchd/com.example.relay-deposit.plist) の `ProgramArguments` でこの版の起動ファイルを指定し、`mcp-deposit-http` の次に `<string>--tasks</string>` を追加して読み直してください。同じポートに2つ起動する必要はありません。

   ```sh
   node bin/relay.js mcp-deposit-http --tasks
   ```

4. Access の保護範囲に `/tasks` を含めます。推奨は作業専用の Access アプリを作り、本人だけを許可し、Managed OAuth を有効にして、その Audience Tag を Relay の環境変数 `SESSION_RELAY_TASKS_AUD` に設定することです。省略すると投函口の認証を共用し、同じ本人として認証できる別のクライアントも作業を開始できます。
5. 利用するAIの Streamable HTTP MCP 接続に `https://自分のホスト名/tasks` を追加し、本人として接続します。実行と中止のツールはその都度確認する設定を推奨します。既存の `/mcp` は従来の投函と共有伝言板用です。
6. iPhoneのそのAIに次のように頼みます。

> RelayでMacの relay_check を1回実行して。完了するまで同じ受付番号で確認して、結果だけここに返して。

`--tasks` を外してサーバーを再起動すれば作業の受付は停止します。通常の会話の投函が作業を開始することはありません。

## 何が見えるか

| 対象 | 作業を頼んだAIに返るもの |
|---|---|
| 登録済み作業 | 作業名の候補。選ぶと入力・返信の種類、制限時間、受付番号 |
| 通常の作業 | 受付済み・実行中・成功・失敗・中止・時間切れなどの状態 |
| 短い返信を許可した作業 | 上記に加えて専用の `summary` だけ |
| Macの画面、音声、ファイル一覧、会話履歴、伝言板、実行ログ、別の受付番号 | 作業用の接続では取得できません |

受付番号を知る同じ認証主体は結果を再取得できます。署名済みのクライアント識別子があればそれも照合します。チャットルーム自体は認証できません。受付番号を別の会話に貼ったり、伝言板に転送したりしないでください。元のAIは自分のチャット内容を処理します。選んだ入力・返信はそのAIとCloudflareを通ります。

## 自分の作業を追加する

Macの `~/.config/session-relay/tasks.json` の `tasks` 配列に、使いたい項目だけ追加します。場所は `SESSION_RELAY_TASKS_FILE` で絶対パスに変更できます。設定は本人所有、権限600です。編集後は `node bin/relay.js tasks check` を実行してサーバーを再起動してください。

### プロジェクトのテスト

自分で管理するプロジェクトに限り、実行するプログラムと引数を固定します。下記では `command -v npm` で調べた絶対パスと自分のプロジェクトの絶対パスを使ってください。

```json
{
  "name": "game_test",
  "executable": "/opt/homebrew/bin/npm",
  "args": ["test"],
  "cwd": "/Users/me/projects/game",
  "timeoutSeconds": 300
}
```

> Macで game_test を実行して。テストのログは送らず、成功したかだけ教えて。

この設定が返す成功はプログラムの終了コードが0だったことを表します。プロジェクトのテストスクリプトが変わると動作も変わります。登録するプログラムにはMacのユーザー権限があり、`cwd` はアクセスを閉じ込める機能を持ちません。秘密を扱うMacでは専用のOSアカウントと作業用フォルダを使うことを推奨します。

### 短文を指定して依頼する

[下書き保存用サンプル](../examples/tasks/save-draft.mjs) は新規テキストを1件だけ作り、文字数を返します。下書き用の空のフォルダを作り、Node.jsとサンプルとフォルダのパスを自分の環境に合わせてください。

```json
{
  "name": "save_draft",
  "executable": "/opt/homebrew/bin/node",
  "args": ["/Users/me/relay-tasks/examples/tasks/save-draft.mjs"],
  "cwd": "/Users/me/RelayDrafts",
  "input": "brief",
  "output": "summary"
}
```

> Macの save_draft で「同じ場面を明日は子ども目線でもう一度試す」の一文だけ保存して。文字数をここに返して。

`input` の既定は `none`。明示的に `brief` を指定した時だけ、最大2,000文字を標準入力で受け取ります。リモートから実行ファイル、引数、環境変数、パスは指定できません。シェルやコード実行系の標準入力、無制限にツールを使えるAIの入力にはつながないでください。

`output` の既定は `status`。明示的に `summary` を指定した時だけ、標準出力に書いた単一のJSON `{"summary":"短文"}` を検査します。上限は全体4 KiB、本文400文字です。追加フィールド、ログの混入やメール・パスなどの疑いがある出力は拒否します。伏せ字は完全な匿名化を保証しません。送ってよい情報だけを作業プログラム側で選んでください。標準エラーは常に破棄します。

### Freefallでアプリを確認する・ページを送る

[Freefall](https://github.com/walidboulanouar/freefall) の macOS 用 `freefall-client` を使うオプションです。Relayに同梱されていません。確認した [Swift版のコマンド](https://github.com/walidboulanouar/freefall/blob/4ddb9ab5ba59b7576f63ae4d8a7423344bd25bee/app/Sources/freefall-client/Probe.swift) を使う場合は、Freefall のソースディレクトリで次を実行します。

```sh
swift build --package-path app -c release --product freefall-client
app/.build/release/freefall-client doctor
```

macOSで対象アプリを開き、必要なアクセシビリティ権限を確認します。以下は登録例です。実際のアプリ名またはバンドルID、要素の識別子かタイトルに置き換えます。

```json
[
  {
    "name": "check_start",
    "freefall": "/Users/me/freefall/app/.build/release/freefall-client",
    "app": "FixtureApp",
    "element": "Start"
  },
  {
    "name": "next_page",
    "freefall": "/Users/me/freefall/app/.build/release/freefall-client",
    "app": "com.apple.Preview",
    "page": "pagedown"
  }
]
```

- `check_start` は `locate` で対象要素の位置を特定できた時に成功します。座標や値は返しません。失敗は要素が見つからない、権限が足りない、アプリが閉じている、などを含みます。
- `next_page` は指定アプリに Page Down を1回送ります。許可できるのは `pagedown` と `pageup` です。成功はキー送信の報告で、見た目の変化までは確認しません。対象アプリが複数の書類を開いている場合はそのアプリのフォーカスに従います。
- いずれもローカルのコマンドを使います。Freefallの画面配信、マイク、MCP、モデル接続を起動しません。Freefall本体を別途使う場合、[標準設定では画面全体がモデルに共有されます](https://github.com/walidboulanouar/freefall#what-leaves-your-computer)。FreefallのMCPを外に公開しないでください。

## 進捗と失敗時の扱い

| ツール | 動作 |
|---|---|
| `prepare_mac_task` | 作業名を指定して受付番号を発行します。5分有効で、この時点では実行しません。 |
| `run_mac_task` | 受付番号と同じ作業名で実行します。同じ番号で再送すると既存の状態を返します。 |
| `get_mac_task` | 同じ番号で照会します。実行と照会は `wait_seconds` で0〜20秒待てます。既定12秒です。 |
| `cancel_mac_task` | その番号の準備を取り消すか、実行中のプロセスグループを停止します。実行済みの操作や書き込みは残ります。 |

同時実行は1件です。別の作業が実行中なら `busy` が返るので同じ番号で再度実行できます。1分12件まで発行し、同時に保持できる受付番号は128件です。完了から6時間で結果は失効し、サーバーの再起動で消えます。Relayの作業機能は本文や結果をファイルに保存しません。登録したプログラムが作るファイルやログはそのプログラムの管理下です。

長い作業は依頼元のAIが `get_mac_task` を呼ぶと結果が戻ります。会話を閉じた場合、同じ会話に戻って「さっきの受付番号で結果を確認して」と頼めます。プッシュ通知は行いません。通信切断時や `unknown`、`invalid_output` の場合、作業がすでに行われた可能性があります。新しい受付番号を発行して再実行する前にMac側で確認してください。
