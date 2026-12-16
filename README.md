# session-relay

[![CI](https://github.com/shoujiki-panman/session-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/shoujiki-panman/session-relay/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/%40shoujiki-panman%2Fsession-relay)](https://www.npmjs.com/package/@shoujiki-panman/session-relay)

**AIとの会話を、引き継ぎ書を書かずに別のスレッド／別のハーネスへそのまま移す。**

会話が利用制限で止まったら、新しいチャットに「**続きから**」と打つだけ。
止まった画面のスクショを貼っても、「キャンバスの話の続き」のような曖昧な言い方でも通じます。
新しいAIが前の会話を自分で読みに行き、**あなたが実際に打った言葉の原文**を受け取って途中から再開します。
要約は挟みません。

こんな人のための道具です。

- 利用枠やチャットの長さで、AIとの会話がよく止まる
- Claude CodeとCodexのように、複数のAIツールを行き来している
- スマホのClaudeで考えごとをして、続きはMacでやりたい
- 止まるたびに「いまの状況をまとめて」と引き継ぎ書を書かせるのに疲れた

仕組み: Claude CodeとCodexが手元に残すネイティブ履歴を直接読みます。普通のClaudeモバイル／Web会話は、
本人が「relayに預けて」と明示したときだけ、外向きMCPの投函ツールから自分のMacへ預けられます。
作った経緯は[Zenn記事](https://zenn.dev/shoujiki_panman/articles/session-relay-no-handoff)にまとめました。

> **配布状況（2026-09-02更新）**: npmで公開済みです。
> 作者が運営する共有サーバーはありません。モバイル投函口は各利用者が自分のCloudflareとMacへ
> セルフホストします。

## iPhoneからMacに作業を頼む（任意）

「Macでテストを回して、成否だけここに返して」と頼めます。Mac側で事前に登録した作業を呼び出します。
新しい `/tasks` は初期状態では無効です。元の `/mcp` への会話の投函や伝言で作業が始まることはありません。

この版で `relay tasks demo` を実行すると、実際の画面・会話を使わずに手元で一往復を試せます。
[接続手順、見える情報、Freefallでの要素確認とページ送り](docs/mac-tasks-ja.md) をまとめました。

## 最短で試す

Node.js 20以降が必要です。現在の実機確認はmacOSで行っています。

```sh
npm install -g @shoujiki-panman/session-relay
relay install
relay doctor     # 登録と生存（受け口・トンネル）の検査。繋がらない時もまずこれ。--fix で落ちた常駐を起こす
```

Claude Codeだけで使うなら、プラグインとしても入れられます（スキルとMCPだけ。`/clear` フックやスマホからの投函は入りません）。

```sh
claude plugin marketplace add shoujiki-panman/session-relay
claude plugin install session-relay@shoujiki-panman
```

git cloneで開発版を使う場合は、`bin/relay.js` が `src/` の `.ts` を直接読むため
**Node.js 22.18以降**が要ります（npm版はビルド済みの `dist/` を使うので20で動きます）。

新しいClaude Code／Codexの会話で、次のように話しかけます。

```text
続きから
キャンバスの話の続きをやりたい
前の会話で私が実際に打った言葉を3つ、原文のまま
```

スマホの普通のClaude会話まで繋ぐ場合は、
[`docs/remote-mcp-ja.md`](docs/remote-mcp-ja.md) のCloudflare Tunnel＋Access手順へ進んでください。

## なぜ要るのか

会話が長くなると、引き継ぎ書を書かせて次のセッションに渡す。あれが面倒で、しかも抜ける。

実データで測ったところ、**引き継ぎ書は事実は残すが、本人の原文を落とす**。
落ちるのは温度と地雷——何に苛立ち、何に興味を示し、何を「もうやらない」と言ったか。
次のセッションはそれを知らないまま、同じ提案を蒸し返す。

## やり方: 要約しない。「射影」する

要約は、何が残って何が落ちるかが毎回変わる。射影は**定義で決まる**。

| 残すもの | 落とすもの |
|---|---|
| 人間の発話（**全件・原文のまま**） | AIの発言（ターンの最後を除く） |
| 各ターンの最後にAIが報告したこと（直近10ターン） | ツールの出力 |
| 触ったファイル・実行したコマンド | 思考過程 |
| 渡した時点のgit（場所・ブランチ・コミット・未コミット） | |

**人間の発話は1件も落とさない。** 実測で、1セッション13MBのうち人間の発話は**11.8KB＝0.09%**しかない。
落とす理由がない。

足す量も測って決めた。AIの発言を全部入れると110KB、ターンの最後だけでも77KB、**直近10件なら15KB**。

## 動くと確認できていること

- 射影17KBだけを**文脈ゼロの新セッション**に渡し、プロジェクトの全体像・中止した機能とその理由（本人の原文）・**未回答の質問が残っていること**まで復元した
- 同じ射影を**Codex**（別ハーネス）に渡し、同じことを正しく答えた
- 「結果の信号」を足したあと、渡された先が**テスト件数・コミットハッシュ・作業ツリーの状態**まで正しく言えた
- 新しいセッションに **「続きから」の一言**だけ渡すと、自分で `relay --print --previous` を実行して現在地を答えた

証跡は [`evidence/`](evidence/) にある。

## 使うには

```sh
npm install -g @shoujiki-panman/session-relay   # relay コマンドが入る
```

開発版はcloneして `npm ci`（この場合はNode 22.18以降）。

手元で開発するならcloneして `npm ci`。`npm link` の代わりに
`ln -s "$PWD/bin/relay" ~/.local/bin/relay` でもよい。

### コマンド一覧と選び方

```
relay                    別のスレッドで続きから開く
relay --to codex         Codexで開く
relay --model <名前>     渡す先のモデルを指定する（重いモデルで決めて、軽いモデルで回す）
relay --print            文脈だけ出す（貼りたいとき）
relay --print --previous 自分ではなく「直前の会話」を引く
relay mark               いまの会話に「次はこれ」の印をつける（起動しない）
relay mark --recent      場所を問わず、最後に動いていた会話に印をつける
relay mark --show        いま印がついている会話を見る

relay --pick             その場で選ぶ（↑↓ / 打つと絞る / Enter / Esc）
relay --pick mulmo       検索語つきで開く
relay --projects         プロジェクト単位の一覧（選ぶ単位はこちら）
relay --list --in mulmo  そのプロジェクトの会話まで降りる
relay --list             いまいる場所の会話の一覧
relay --list --all       他のプロジェクトの会話も見る
relay --from 3           一覧の3番の会話を引く
relay --from c44a44e9    refで引く（番号と違い、どれだけ古くても当たる）
relay --canvas           プロジェクトと会話を .canvas に書き出す

relay install            MCPと「続きから」スキルをまとめて登録する
relay mcp                MCPサーバーとして話す（AIが自分で取りに来る）
relay hook               Claude Codeのフック用（/clear で引き継ぐ・区切りどきを知らせる）
relay --help             使い方を出す
```

**選ぶ単位は会話ではなくプロジェクト。** 会話を単位にすると、選ぶときに出るのが
「会話の切れ端」になり、どのプロジェクトの話か分からない。
`AGENTS.md` や Memory Bank が跨ぐ単位をプロジェクトにしているのと同じ理由。

`--canvas` は [JSON Canvas](https://jsoncanvas.org/)（Obsidian のキャンバス形式・MIT）を書き出す。
**こちらは画面を作らない。** `.canvas` を Obsidian の Vault に置けば、そのまま
無限キャンバスとして開き、ドラッグも矢印も既にある機能で触れる。
会話のカードには `relay --from <ref>` が書いてあるので、そこから続きに入れる。

**「続きから」だけでは、どの会話かは決まらない。** 同じ場所で複数の会話が
並行して動いていることがあるので、当てにいかず選ばせる。

```
続きをやる会話を選ぶ  （↑↓で移動 / 文字を打つと絞り込み / Enterで決定 / Escで取消）
検索: mulmo   2件

❯ 08/27 01:40  mulmoclaude    4発話  ローカルが強くなったら関係なくない
  08/27 01:30  mulmoclaude    1発話  つづきから
```

`codex resume` も `claude -r` も同じ作法——既定は選択画面、打つと絞り込め、
最新を黙って採るのは `--last` / `-c` と明示したときだけ。**表を読ませて
もう一度コマンドを打たせることはしない。**

### 選ばずに渡す: 押した会話が次に読まれる（`relay mark`）

一覧から選ぶのも、言葉で当てるのも、**新しい側から前を指す**やり方。
逆に**渡す側から指す**こともできる。渡す側は、自分が誰かを知っている。

```sh
relay mark      # いまの会話に「次はこれ」の印をつける
```

新しいセッションで「続きから」と言えば、その会話が返る。番号もrefも言葉も要らない。

`relay` との違いは**新しいセッションを起動しないこと**。起動しないので

- 対話TTYが要らない。MulmoTerminalのヘッダーボタンやキー1つから押せる
- **利用枠で止まってしまった会話からでも押せる**（押すのはシェルで、AIは要らない）
- 押してから続きを始めるまで、間が空いてもいい

印は `~/.local/share/session-relay/handoff` に1ファイル（0600）。**拾われた時点で消える**——
渡し終えた印が残っていると、後の無関係な「続きから」までそれを掴む。
拾われないまま忘れられた印は24時間で失効する。押し直せば上書きなので、押し間違いはもう一度押せば直る。

印は場所をまたぐ。プロジェクトAで押して、プロジェクトBの新しいセッションで受け取れる。

押す入口はMulmoTerminalに限らない。**どこで押すかで、会話の特定のしかたが変わる**。

| 入口 | どの会話に付くか |
|---|---|
| Claude Codeの中（`!relay mark` と打つ／AIに「印をつけて」と言う） | セッションIDが環境変数で渡るので取り違えない |
| MulmoTerminalのヘッダーボタン（`CLAUDE_CODE_SESSION_ID=${session} relay mark`） | 同じく取り違えない |
| 素のシェル・alias | その場所で一番新しい会話（同じ場所で2つ動かしていると外れる） |
| **Raycast等のランチャー（`relay mark --recent`）** | 場所を問わず、最後に動いていた会話 |

`--recent` があるのは、**ランチャーがカレントディレクトリを持たないから**。
そこから見た「いまの会話」は「この場所の会話」ではなく「最後に動いていた会話」になる
（`codex resume --last` と同じ割り切り）。

Raycastに登録するなら `examples/raycast/` を Script Directory に追加する
（Raycast → Extensions → Script Commands → Add Script Directory）。
実測: Raycastが渡すPATH（`/usr/bin:/bin:/usr/sbin:/sbin`）では**nodeが見つからない**ので、
同梱のスクリプトはPATHを足してから `relay` を呼んでいる。

**押しても画面は変わらない。** 効いたかどうかは `relay mark --show` で見る
（印があれば見出しと時刻を出し、無ければ 1 を返す）。

### 同じ画面のまま会話を軽くする（`relay hook`）

長く続けた会話は、1回の返事のたびに全部を読み直す。`/clear` で区切れば減るが、
「新しいセッションを開いて『続きから』と打つ」のは面倒で続かない。
だから**打つのは `/clear` だけ**にした。画面もターミナルも同じまま、文脈だけが入れ替わる。

`~/.claude/settings.json` に入れる。入り口は `relay hook` 1つで、どのフックから呼ばれたかは中で見分ける。

```json
{ "hooks": {
  "SessionEnd":   [{ "matcher": "clear", "hooks": [{ "type": "command", "command": "relay hook" }] }],
  "SessionStart": [{ "matcher": "clear", "hooks": [{ "type": "command", "command": "relay hook" }] }],
  "Stop":         [{ "hooks": [{ "type": "command", "command": "relay hook" }] }],
  "PostToolUse":  [{ "hooks": [{ "type": "command", "command": "relay hook" }] }]
} }
```

| フック | やること |
|---|---|
| `SessionEnd`（`clear`） | 終わる会話の記録の場所を控える |
| `SessionStart`（`clear`） | 控えた会話の文脈を標準出力に出す（＝新しい会話に入る） |
| `Stop` | 会話が育っていたら「いま区切るといい」を**本人の画面に**一行出す |
| `PostToolUse` | 下請けに出さず道具を続けていたら、**AIの文脈に**一行足す |

`/clear` の前後でセッションIDは変わるので、控えるのは**記録のパス**。控えは場所（cwd）ごとに分け、
10分で失効し、一度出したら消える。**フックは何があっても失敗させない**——壊れた入力・控えなし・
期限切れ・読めないときは、黙って何も出さない。

**区切りどきの知らせ（`Stop`）。** 返事が終わった瞬間に「いちばん新しい返事が読んだ量」を見て、
閾値を超えていたら出す。出すだけで、自動では区切らない（調べものの最中に切られると読み直しで損をする）。

```
relay: この会話は32万トークンまで育ちました。切りのいいところで /clear すると軽くなります（話は続きます）
```

閾値は `RELAY_NUDGE_TOKENS`（既定30万）、しつこくしない刻みは `RELAY_NUDGE_STEP`。
**既定値は試算に使った値で、使いながら見直す前提**。

**切れ目を選ぶ（任意・`TYPESAFE_API_KEY` を入れた人だけ）。** トークン数だけで出すと、
調べものの真ん中でも出る。鍵があるときは、直近6往復を TypeSafe の Jev（判断モデル）に渡して
2つだけ聞き、終わりのあいさつで終わっているときだけ出す。

- 「最後の発話は、お礼・あいさつ・了解など、話を終える合図か？」が 0.8 以上
- 「最後の発話は、相手に答えを求める質問か？」が 0.2 以下

実測（2026-09-19）: おやすみで終わる会話 0.97 / 0.03、調べものの途中 0.04 / 0.90。
「途中」と言われた回は段を進めないので、切れ目が来たときに出る。
しきい値は `RELAY_JEV_CLOSING_MIN` / `RELAY_JEV_QUESTION_MAX`、待ち時間は `RELAY_JEV_TIMEOUT_MS`（既定1.5秒）。
鍵が無い・つながらない・遅い・形が違うときは**黙って今までどおり**出す。

⚠️ この機能は**会話の直近6往復を TypeSafe に送る**。だから鍵を入れた人だけ有効になる。
公式は入力を学習に使わないと明記している（`https://typesafe.ai/privacy`）。

**下請けに出していないことの知らせ（`PostToolUse`）。** `Agent` / `Task` を呼ばずに道具を
続けて使った回数を数え、既定8回で一行入れる（`RELAY_DELEGATE_CALLS` で変更）。
メインのモデル名に `fable` を含むときだけ出し、読めなければ黙る。

⚠️ デスクトップアプリは `/clear` を自前で処理するので、このフックは動かない（実測）。

### 同じハーネスの続きなら、標準のほうが素直

Claude Code の会話をそのまま再開したいだけなら `claude -r`（検索語も使える）で足りる。
`relay` が要るのは、**別のハーネスに渡すとき**と、**文脈を新しくして移りたいとき**。

```
  #  ref       いつ         場所           発話  何の話か
  1  e28410db  08/27 01:32  ai-samples     72  そもそも進捗管理ではなく、アプリでもなく…
  2  2a30ca86  08/27 01:32  mulmoclaude     4  ローカルが強くなったら関係なくない
  3  671ee55a  08/27 00:54  ai-samples     13  ブートキャンプで共有されたので使ってみたい…
```

一覧には**人が実際に打った会話だけ**が出る。
サブエージェントの記録（`promptSource: "sdk"`）は外している——入れると下請けの記録で埋まる。

配るのはビルド済みの `dist` だけで、`src` の `.ts` は入れていない——
**Nodeは `node_modules` の中では型を剥がさない**ので、`.ts` を配ると入れた人の環境で動かない。

`~/.claude/projects/**/*.jsonl`（Claude Code）と
`~/.codex/sessions/YYYY/MM/DD/*.jsonl`（Codex）の**両方を自動で見つける**。
同じ作業ディレクトリの会話が新しい順に並ぶので、`--previous` は
**別のハーネスで話していた直前の会話**も引ける。

中身を確かめたいときは `relay show <path>`。

どちらも**手元のファイルを読むだけ**で、どこにも送らない。

### 「続きから」の一言で発動させる

同梱のスキルを置くと、新しいセッションに **「続きから」** と打つだけで済む。
セッション自身が `relay --print --previous` を実行して前の会話を読み込む。

```sh
ln -s "$PWD/skills/relay" ~/.claude/skills/relay   # Claude Code
ln -s "$PWD/skills/relay" ~/.codex/skills/relay    # Codex（同じ形式で効く）
```

スマホから母艦のセッションに入る場合（Claude Codeの Remote Control）も、これで1手になる。
コピペもファイルの受け渡しも要らない。

### MulmoTerminal に一覧を出す（タップで続きから）

コマンドを打ちたくないとき用。会話の一覧を**見えているものから選ぶ**。

```sh
cp -R skills/relay-chats <ワークスペース>/data/skills/relay-chats
relay --records <ワークスペース>/data/relay-chats/items
```

「会話の続き」というコレクションが増える。**タップすると新しいチャットが
下書き付きで開く**（送信するのは本人。押しただけでは何も起きない）。
下書きには `get_context` を ref 付きで呼ぶ指示が入っているので、
送ればそのAIが前の会話を読み込んでから続ける。

画面は作っていない——MulmoTerminalのコレクションとカスタムビューに乗せているだけ。
一覧が古くなったら、ビューの「一覧を更新」か、チャットで「一覧を更新して」と言う。

### MCP: AIが自分で取りに来る

貼るのをやめる。MCPサーバーとして繋ぐと、**渡された側のAIが自分で文脈を取りに来る**。
一度入れたら、**コマンドは打たない**。新しいチャットで普通に話しかけるだけ。

```
「続きから」
「キャンバスの話の続きをやりたい。前にどこまで話したか教えて」
「前の会話で私が実際に打った言葉を3つ、原文のまま」
```

実測（2026-08-29・文脈ゼロの新しいセッション）: 3つとも、AIが自分で会話を探して答えた。
**番号も ref も打っていない。** 本人の言葉は `about` としてそのまま渡る。

```sh
relay install             # MCPと「続きから」スキルをまとめて登録する
relay install --dry-run   # 何をするかだけ見る
```

入っているハーネス（Claude Code / Codex）を見て登録する。**2度目は何もしない**。
入っていないハーネスには何も置かない。

手で書くなら次のとおり。**絶対パスで書くこと**——MCPサーバーを起動するのは
別のプロセスで、`~/.local/bin` が PATH に入っていないことがある。

```sh
claude mcp add relay --scope user -- /絶対パス/bin/relay.js mcp
codex mcp add relay -- /絶対パス/bin/relay.js mcp
```

通常のMCPに見える道具は5つ。AIは上から順に降りてこられる。

| 道具 | 何をするか |
|---|---|
| `get_context` | 前の会話を原文のまま返す。**引数なし**＝いまいる場所の直前の会話 |
| `list_projects` | プロジェクト単位の一覧（どの話の続きかを選ばせるとき） |
| `list_conversations` | そのプロジェクトの会話と `ref` |
| `list_deposits` | スマホ等から明示的に預けた会話の一覧 |
| `get_deposit` | ref指定、または指定なしで最新の預けた会話を返す |

`ref` を必ず書いて返している。書かないと、AIはもう一度自分で探しに行く。

**スクショで渡すときは、自分が打った言葉が写っている位置で撮る。** 索引は
本人の発話の冒頭400字でできているので、そこに写った言葉はほぼ確実に当たる。
画面の題名は当てにしない——**Claude Codeの記録に題名はほぼ残っていない**
（実測: 400本中 `custom-title` は4本、自動題名の行は0本）。

### スマホの普通のClaudeチャットから預ける

Claude CodeのRemote Controlではなく、Claudeアプリで普通に始めた会話は
`~/.claude` に記録されないため、従来のrelayからは見えない。そこで、本人が
「この会話をrelayに預けて」と明示した会話だけを受け取る投函口を分けた。

```sh
relay mcp-deposit
```

このMCPに見える道具は `deposit_conversation` と伝言板（`post_message` / `read_messages`）**だけ**。ローカルの会話を
一覧・閲覧する道具は置かない。預けた内容は
`~/.local/share/session-relay/inbox/` にディレクトリ `0700`・ファイル `0600` で保存する
（上限100件）。届いた投函の一覧・中身・削除は `relay deposits` ／ `relay deposits show [ref]`（省略で最新）／ `relay deposits rm <ref>`。
`show` は MCP の `get_deposit` と同じ中身を出すので、MCPを使わないエージェントもターミナルから読める。

**起動時に未読を知らせる。** `relay unread` は、まだ読んでいない投函を1行で出す（無ければ黙る）。
Claude Codeの起動時に自動で出すなら `~/.claude/settings.json` に:

```json
{ "hooks": { "SessionStart": [{ "matcher": "startup|resume",
  "hooks": [{ "type": "command", "command": "relay unread" }] }] } }
```

標準出力に書いた行がそのままAIの文脈に入るので、「預けた会話の続き」と言えば読みに行く。
既読の印は**投函ファイルを書き換えず**、`~/.local/share/session-relay/read-at` に
「最後に読んだ投函の時刻とid」を置くだけ（`get_deposit` で読んだ時点で進む）。

会話の受け取りにはこの外向きMCPを使い、通常の `relay mcp` はローカルから出さない。

### 外から預ける（Cloudflare Tunnel + Access）

同じ投函口を、Streamable HTTPでCloudflare Tunnelの後ろに置ける。

```sh
export SESSION_RELAY_ACCESS_TEAM_DOMAIN=https://<team>.cloudflareaccess.com
export SESSION_RELAY_ACCESS_AUD=<AccessアプリケーションのAudience Tag>
relay mcp-deposit-http          # http://127.0.0.1:8788/mcp（127.0.0.1にしかbindしない）
```

- **チームドメインとAUDが無ければ起動しない。** 認証なしのまま公開URLに繋がる状態を作らせない
- 受信時も `Cf-Access-Jwt-Assertion` をCloudflareの公開鍵（`/cdn-cgi/access/certs`）・issuer・audienceまで
  検証する。**Tunnelの設定を間違えても、MCP本体が拒否する**（Accessを通っただけで信用しない）
- `Host` が localhost 系でなければ拒否（DNS rebinding対策）。ポートは `SESSION_RELAY_DEPOSIT_PORT`
- 見える道具は stdio 版と同じく `deposit_conversation` と伝言板**だけ**

**実機確認済み**（2026-09-01）: Cloudflare Tunnel＋Access Managed OAuthを通し、Web版Claudeの
合成テストとiPhone版Claudeの普通の会話をMacへ預けた。未認証の公開リクエストは401、originでは
JWTなし・無効JWT・偽Hostを403で拒否した。外向きに見える道具は1つ、保存権限はディレクトリ0700・
ファイル0600だった。個人の会話本文を除いた記録は
[`evidence/claude-mobile-e2e-2026-09-01.md`](evidence/claude-mobile-e2e-2026-09-01.md) にある。

再現手順、Cloudflare設定、Claudeモバイルでの有効化は
[`docs/remote-mcp-ja.md`](docs/remote-mcp-ja.md) を参照。脅威モデルと既知の限界は
[`SECURITY.md`](SECURITY.md) に分けた。

**標準出力はJSON-RPCで埋まっている。** 何かを知らせたいときは stderr に書くこと——
1行でも標準出力に混ざると通信が壊れる。

### 共有の場所に置く（`relay --print --share`）

Googleドライブの共有フォルダを「AIの共有オフィス」にして、DotsやMuseと資料を受け渡すやり方があります。そこに Claude Code や Codex の会話も置けるように、共有用の形で書き出します。

```sh
relay --print --share > 前の会話.md
```

- 本人の言葉は全部、順番どおりに残す
- AIの報告は最後の3ターンだけ。長いものは600字で切る（報告が無いと「どこまで終わったか」が読んだ側に伝わらない）
- 手元のパスは `~` にし、作業場所はフォルダの名前だけにする。画像の置き場所は `[画像]`、本人が打ったコマンドと出力は `[コマンドの実行]` にする。触ったファイルと実行したコマンドの節は出さない
- 鍵やトークンの形をした文字列は伏せる

鍵の形で分かるもの以外（社外秘の文章、人の名前など）は判断できません。置く前に一度読んでください。

2026-10-30 に試した結果：この形で置いた「こえで えが でる」の会話を ChatGPT の Dots に読ませると、やろうとしていたこと・途中で区切ったこと・最後の依頼を3行で正しく返しました。

### エージェントの伝言板（`post_message` / `read_messages`）

Dots・Muse・Claude Code などが、同じ伝言板に書いて読み合う。外向きの受け口（Dots などがつなぐ方）と、手元のMCP（Claude Code・Codex）の両方にある。

```text
ちゃま（Dots）:   post_message from=ちゃま to=Claude Code「動画の続きをお願い」
Claude Code:      read_messages to=Claude Code → 「ちゃま → Claude Code | 動画の続きをお願い」
Claude Code:      post_message from=Claude Code to=ちゃま「できました」
```

- `read_messages` は `since` より後の分だけを古い順に返す（既定は24時間前から）。`to` に自分の名前を渡すと、自分あてと全員あて（`all`）だけ
- 書かれた伝言は、保存する前に鍵やトークンの形をしたものを伏せる。置き場所は `~/.local/share/session-relay/board/`（ディレクトリ `0700`・ファイル `0600`）。500件を超えたら古いものから消す
- 伝言板は共有。宛先は表示を絞るためのもので、アクセス制御はしない。作業の結果と手元の会話はここに自動で載らない
- 相手を自動で起こす仕組みはまだ無い。読む側が「伝言を見て」と頼まれたときか、定期的な見回りで読む

## いまの限界（分かっていて残していること）

- gitの欄は **relay を打ったディレクトリ**のリポジトリを映す。会話の話題と別のリポジトリのことがある（`場所:` を明記して区別できるようにしてある）
- 触ったファイルの一覧は Read/Edit/Write の入力からしか採れない。**Bashだけで作業すると空に近くなる**
- `--previous` は「自分以外で最も新しい会話」なので、**同じディレクトリで別のセッションが並行して動いていると、そちらを引く**
- **Codexの headless（`codex exec`）はMCPの呼び出しを承認せずに落とす**。実測（2026-08-28）では
  ツールを見つけて `get_context` を呼ぶところまで行くが、0秒で `user cancelled MCP tool call` になる。
  `approval_policy = "never"` でも変わらない（Codex側の判定。対話TUIなら本人が承認できる）
- **一覧の見出しは覚えている**（`~/.cache/session-relay/list.json`）。会話は終われば変わらないので、
  更新時刻が同じなら読み直さない。実測: `list_projects` **3.5秒 → 49ms**。
  中身には見出し（発話の先頭44文字）と作業ディレクトリが入る——**手元から出ない**のは他と同じ
- **`get_context` は毎回読む**（実測2.3秒）。会話は続いているので、覚えたら古くなる。ここは速くしない
- **Codexは会話を確実に特定できない**。Claude Codeは `CLAUDE_CODE_SESSION_ID` を環境変数で渡してくるが、
  Codexは渡してこない（codex-cli 0.147.0 で実測）。記録の先頭行 `session_meta` にidはあるが、
  「いま自分がどれか」は分からないので、cwd一致＋新しい順の当て推量になる
  （Codex自身も `codex resume --last` を時刻で決めているので、同じ割り切り）。
  **ただし同じフォルダでClaudeも動いていると、当て推量は必ず外れる**——向こうは絶えず書いているので、
  時刻で選べば毎回そちらを掴む。呼ぶ側が `RELAY_HARNESS=codex relay` と名乗れば、その置き場だけを見る
  （`claude` / `codex`。知らない名前は名乗っていない扱い）。**どのハーネスの中に居るかは呼ぶ側しか
  知らない**ので、こちらからは推測しない

## ロードマップ

- [x] **Phase 0** 引き継ぎ書の壊れ方を自分の実データで実測する
- [x] **Phase 1** 抽出器（射影）。Claude Code / Codex 両対応
- [x] **Phase 2** 結果の信号（ターンの最後・git）。渡された先が進捗を過小評価しないように
- [x] **Phase 3の入口** `relay` コマンド／ヘッダーボタン／`relay` スキル（「続きから」の1手）
- [x] **Phase 3** MCPサーバー（AIが自分で取りに来る）。Claude Code で接続を確認
- [x] **Phase 3.5** ClaudeモバイルからCloudflare Access経由でMacへ預け、Codex側から読めることを実機確認
- [ ] Codexの対話TUIで「続きから」が通ることの確認（headlessは承認で落ちる）
- [x] npm配布（2026-09-01公開・`@shoujiki-panman/session-relay` 0.2.0）
- [ ] リモート投函口の常駐化と認証済み利用者ごとのレート制限
- [ ] 索引（複数の会話から探して引く）

## 開発の決まりごと

小さいPure Functionに割り、正常系だけでなく Edge / Corner / Error まで書く。
`any` と型アサーションは禁止。複雑度10・関数40行・ファイル250行で lint が落ちる。
壊れたテストが本当に赤くなるか（Mutation Test）を手で確かめてから進める。

```sh
npm run check   # lint + 型チェック + テスト
```

このルールは実際に3回仕事をした。`!` を即座に止め、複雑度12の関数を分割させ、
二重入れ子で発話が全部消えるバグをテストが捕まえた。
