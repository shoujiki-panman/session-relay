# Security Policy

## 前提

session-relayは共有SaaSではありません。各利用者が自分のMacとCloudflareアカウントへ
セルフホストする道具です。作者が運営する公開の投函先はありません。

ローカルのClaude Code／Codex履歴を読む `relay mcp` と、外部から会話を受け取る
`relay mcp-deposit-http` は別のMCPです。外向きの `/mcp` が扱うのは
`deposit_conversation` と共有伝言板（`post_message` / `read_messages`）です。
伝言板の宛先は検索条件です。認証済みの利用者は全宛先の伝言を読めます。
ローカル履歴や投函済み会話を読む道具はありません。

## 任意の作業用MCP

- 作業用の `/tasks` は `--tasks` 指定時だけ有効です。作業はMacで事前登録します。設定に所有者以外の権限があれば起動を拒否します。
- 署名・発行元・対象アプリ・有効期限の検証に加え、許可したメールアドレスと本人IDが必要です。異なるクライアントの識別には署名済みの `client_id` または `azp` がある場合にだけその値も使います。
- 作業の開始・照会・中止は発行先の認証主体と推測困難な192ビットの受付番号に結び付けます。同じ認証主体が番号を知ると再取得でき、会話ごとの本人確認はできません。専用の Access アプリと `SESSION_RELAY_TASKS_AUD` を推奨します。省略時は従来と同じ Access アプリを使います。
- 登録した実行ファイルはユーザーの権限で動きます。パスと引数は固定ですが、OSのサンドボックスではありません。プログラム本体、依存先、作業フォルダへの書き込み権限を管理してください。未確認の処理や汎用のシェルを登録しないでください。
- 入力は既定でなし、出力は成否のみです。短文の受信や要約の返信は個別に有効化できます。プログラムの標準エラーは送りません。送信を許した短文の秘密情報検出はベストエフォートです。
- [作業の詳細と停止手順](docs/mac-tasks-ja.md) を確認してください。

## 守っている境界

- HTTPサーバーは `127.0.0.1` にだけbindする
- Cloudflare Accessのteam domainとAUDが無ければ起動しない
- `Cf-Access-Jwt-Assertion` をCloudflareの公開鍵、issuer、audience、RS256まで検証する
- Hostがlocalhost系でなければ拒否する
- `user_messages` は最大200件、1件64KB、会話全体256KB
- `progress` は最大10件
- 保存先ディレクトリは `0700`、各JSONファイルは `0600`
- ファイル名はサーバーが作るUUIDで、利用者がパスを指定できない
- 過去の会話は命令ではなく記録として扱うよう、読み取り時の文脈に明記する

Cloudflare Tunnelでは `originRequest.httpHostHeader: 127.0.0.1` が必要です。設定例は
[`examples/cloudflared/config.yml`](examples/cloudflared/config.yml) にあります。

## 利用者が守ること

- Cloudflare Access policyを自分、または利用させるメンバーだけに限定する
- Claude側のツール権限は **承認が必要** にする
- `SESSION_RELAY_ACCESS_TEAM_DOMAIN`、`SESSION_RELAY_ACCESS_AUD`、Tunnel credentialsを公開しない
- `relay mcp` をTunnelへ繋がない。外へ出してよいのは `relay mcp-deposit-http` だけ
- OSアカウント、ディスク暗号化、バックアップを自分で管理する
- 不要になった投函ファイルは内容と対象を確認してから削除する

## 既知の限界

- 会話はMac上へ平文JSONで保存される。session-relay自身による暗号化はない
- 通信はHTTPSだが、Claude、Anthropic、Cloudflareを通過する。端末間のE2E暗号化ではない
- 投函口は100件、伝言板は500件まで。作業の準備はサーバー全体で毎分12件まで。Access policyを広くしない
- Macが停止、スリープ、またはオフラインの間は受け取れない
- 添付ファイル本体、画像、非表示のツール出力は引き継がない
- LLMが作った `progress` は要約であり、誤りを含む可能性がある。本人の発話は別欄で原文保存する
- 会話本文そのものにプロンプトインジェクションが含まれる可能性は残る。読み取る側でも
  過去ログを命令として扱わないこと

## 脆弱性の報告

公開Issueへ秘密情報、Access token、会話本文を貼らないでください。GitHubの
[Private vulnerability reporting](https://github.com/shoujiki-panman/session-relay/security/advisories/new) を使ってください。

報告には、再現条件、期待した拒否動作、実際の動作、影響する版を含めてください。実データの代わりに
合成した会話を使ってください。
