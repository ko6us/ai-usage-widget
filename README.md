# AI Usage Widget

Codex・Claudeのサブスク残量を、iPhoneのScriptableウィジェットに並べて表示します。
数値とバーは両方とも **残りの割合（100 − 使用率）** です。

ラズパイが取得、Cloudflare Workers + KVが保存・配信、iPhoneが表示を担当します。
モデルへのプロンプト送信や推論は行いません。

```mermaid
flowchart LR
    A[Codex / Claudeの残量] --> B[ラズパイのcollector]
    B -->|HTTPS PUT / 書き込み専用キー| C[Cloudflare Worker + KV]
    C -->|HTTPS GET / 読み取り専用キー| D[iPhone / Scriptable]
```

## ソース構成

| パス | 役割 |
| --- | --- |
| `collector.py` | Codex App Server・Claudeの使用量情報を取得し、表示用データだけを送信 |
| `cloudflare/worker.mjs` | キーを検証してKVへ保存・読み取りするWorkerテンプレート |
| `scriptable/AI Usage.js` | 余白を減らした中サイズウィジェット。残り％・リセット時刻・取得時刻を表示 |
| `scriptable/AI Usage Circle.js` | 同じ機能の円形メーター版。元の横棒版と併用可能 |
| `systemd/` | ラズパイの定期実行用user service / timer |
| `scripts/prepare-local.py` | Git管理外のキーとデプロイファイルを生成 |
| `tests/` | Workerの認証・入力検証と、Scriptableの通信エラー・再設定の検証 |

## キーと認証情報

実際の読み取りキー、書き込みキー、OAuth認証ファイル、利用状況のキャッシュ、生成済みWorkerは含めていません。
CloudflareアカウントID・KV名前空間IDは設定例のプレースホルダーです。
Scriptableの配信先URLは公開の接続先であり、残量の読み取りには別途キーが必要です。

- **読み取りキー**: iPhoneのScriptable Keychainに保存。
- **書き込みキー**: ラズパイの所有ユーザーだけが読める`config.json`に保存。
- **Codex・Claudeの認証情報**: ラズパイに保存。Cloudflareへ送信しません。
- **Worker**: 検証用SHA-256ハッシュのみを生成コードに埋め込みます。
- `.local/`、`config.json`、認証ファイル、実行状態は`.gitignore`で除外します。

`collector.py`内のOAuthクライアントIDは公式CLIに含まれる公開識別子であり、個人の認証トークンではありません。
このリポジトリのコードを更新しても、稼働中のサーバーやiPhoneには自動反映されません。

## Cloudflareの準備

Python 3.9以上を使って、Git管理外の設定を生成します。

```sh
python3 scripts/prepare-local.py
```

生成される`.local/`内のファイルはコミットしないでください。再実行しても既存のキーは保持します。

1. Cloudflareに専用WorkerとKV名前空間を用意します。
2. `.local/wrangler.jsonc`のアカウントIDとKV名前空間IDを設定します。KVバインディング名は`USAGE`です。
3. Wranglerでログインし、生成済みWorkerをデプロイします。

```sh
npx wrangler login
npx wrangler deploy --config .local/wrangler.jsonc
```

| API | 認証 |
| --- | --- |
| `GET /health` | 不要。稼働確認だけを返す |
| `GET /v1/usage` | 読み取りキー |
| `PUT /v1/usage` | 書き込みキー |

読み取りキーでの書き込み、書き込みキーでの読み取りは拒否します。
保存時に項目を絞り、余分な情報は除去します。

## ラズパイの準備

必要な環境はPython 3.9以上、動作するCodex CLI、systemdです。Python外部パッケージは不要です。

1. `~/ai-usage-widget/`を作成し、`collector.py`を配置します。
2. `.local/collector-config.json`の配信先・Codex実行ファイル・Claude認証ファイルの絶対パスを設定し、ラズパイでは`config.json`として配置します。
3. `config.json`と認証ファイルの権限を`600`、親ディレクトリを`700`にします。
4. Codex CLIでサブスクへログインします。

```sh
codex login --device-auth
python3 collector.py --dry-run --force
```

Claudeは監視専用のログインを使用します。LinuxまたはWSLの例:

```sh
CLAUDE_CONFIG_DIR="$HOME/.claude-usage-widget" claude auth login
```

専用プロファイルの`.credentials.json`を安全にラズパイへ移し、`claudeCredentials`に絶対パスを設定します。
専用認証であることを確認してから`claudeDedicatedAuth`を`true`にすると、自動更新を有効にします。
この認証を普段使いのClaude Codeと共有すると更新が競合し得るため、監視専用にします。
再認証後は`--force`で待機時間を無視して再取得できます。

```sh
python3 collector.py --force
```

`systemd/`の2ファイルを`~/.config/systemd/user/`へ置き、次で定期実行を有効にします。

```sh
systemctl --user daemon-reload
sudo loginctl enable-linger "$USER"
systemctl --user enable --now ai-usage-widget.timer
```

通常は約5分間隔、失敗時は間隔を延長します。HTTP 429ではRetry-Afterを尊重します。
前回成功値・取得時刻はサービスごとに保持します。

停止:

```sh
systemctl --user disable --now ai-usage-widget.timer
```

### Antigravity（任意）

公式CLIの読み取り専用サブコマンド`agy usage --json`（v1.5.22以降）で残量を取得します。プロンプトは送りません。
Googleアカウントでのサインインが必要です（Gemini APIキーでのサインインでは使えません）。

1. ラズパイにAntigravity CLIを入れ、Googleアカウントでサインインします。
2. `config.json`に`"antigravity": true`と`agyCommand`（`agy`の絶対パス）を追加します。`antigravityGroups`で取得するモデルグループを絞れます（既定例は`["Gemini"]`）。
3. 解析結果を確認します。表示されるのはラベルと残り％だけです。

```sh
python3 collector.py --check-antigravity
```

`agy usage --json`の項目名は公式に文書化されていないため、`collector.py`は代表的な項目名を広く探して読み取ります。
`invalid_response`になる場合は、`agy usage --json`の出力に合わせて`antigravity_windows()`のキー一覧を足してください。

Antigravityのデータが届くと、ウィジェットは自動で3列（Codex・Claude・Antigravity）に切り替わります。
表示するモデルグループは、Scriptable側の`AGY_GROUP`（既定`Gemini`）で選びます。
旧Workerは`antigravity`の項目を保存せずに捨てるため、`prepare-local.py`を再実行してWorkerを先に再デプロイしてください。

## iPhoneへの導入

1. Scriptableに`scriptable/AI Usage.js`を追加します。別の配信先を使う場合は先頭の`ENDPOINT`を変更します。
2. アプリ内で実行し、`.local/reader-key.txt`の43文字のキーを入力します。
3. ホーム画面にScriptableの中サイズを追加し、スクリプトを選択します。
4. `When Interacting`は`Run Script`、`Parameter`は空欄にします。

既存のスクリプト本文を差し替えても、同じKeychain名を使うため保存済みのキーを引き継ぎます。
円形メーター版を使う場合は、`AI Usage Circle.js`を別名のスクリプトとして追加し、一度実行します。
ウィジェットを長押し → ウィジェットを編集 → Scriptで、`AI Usage`（横棒）と`AI Usage Circle`（円形）を切り替えられます。
両方とも同じ読み取りキーとキャッシュを使い、残りの割合を表示します。Parameterは空欄です。
401はキー不一致、403はアクセス拒否、通信エラーは接続の失敗として表示し、アプリ内でキーを再設定できます。
キーやサーバーの生レスポンスはエラー画面に出しません。

### 自動更新（ローダー）

`scriptable/AI Usage Loader.js`を貼っておくと、実行のたびにGitHubの`main`から本体を読み込みます。
以後は`main`にpushするだけでiPhone側も更新され、コピペは不要です。取得できないときは前回読み込んだ本体で動きます。

1. Scriptableの既存の`AI Usage`の本文を、`AI Usage Loader.js`の内容に置き換えます（Keychain名は同じなのでキーは引き継がれます）。
2. 円形版は、`AI Usage Circle`の本文も同じローダーに置き換え、先頭の`FILE`を`'AI Usage Circle.js'`に変えます。

`main`に入ったコードはそのままiPhoneで実行されるので、`main`への変更は本番反映と同じ扱いにしてください。
`ENDPOINT`を変える場合は、ローダーではなくリポジトリ側の本体を変更します。

### AI Dashboard（任意）

`scriptable/AI Dashboard.js`は、上段にAIの残量、下段にレポを活発な順(直近14日の活動回数順)で並べるウィジェットです。1レポ1パネルで、中サイズは4件、大サイズは8件を表示します。上段は要対応の枠で、更新のたびにカードが入れ替わります。
タップで開く画面では、レポが2列のタイルで並び、要対応のタイルは横にスライドできます。タイルを押すと、詳細とメモが開きます。
ウィジェットの`Parameter`に`要対応`、`要対応2`、`活発`などを入れると、その内容だけを表示します。スマートスタックに重ねると、スワイプで切り替えられます。
各パネルには、最新の作業内容・直近14日の活動の波形・理由が出ます。
「次にやること」があれば、最新の作業内容の代わりに出ます。
タップで開く画面から、レポごとの次にやること・状態・メモを編集できます。初めて保存するときだけ、メモ用キーを入力します。状態が保留(期限の日まで)と終了のレポは一覧から外れ、件数だけ出ます。
レポの状態は別のWorkerから取得し、専用の読み取りキーを使います。残量は`AI Usage`で保存済みのキーで読み取ります。

1. Scriptableに`AI Dashboard`を作り、`scriptable/AI Dashboard Loader.js`の内容を貼り付けます。
2. アプリ内で一度実行し、AI Dashboard用の読み取りキーを入力します。
3. ホーム画面にScriptableの中サイズか大サイズを追加し、`AI Dashboard`を選択します。

本体は実行のたびに`main`から読み込むため、以後の貼り替えは不要です。

## 検証

Node.js 20以上で、外部通信・秘密情報を使わずにテストできます。

```sh
npm test
python3 -m unittest discover tests
```

## 動作上の制約

- iPhoneの更新タイミングはiOSが調整します。ラズパイの更新間隔と一致する保証はありません。
- Cloudflare KVは拠点間で反映が遅れる場合があります。
- Claudeの使用量・認証更新エンドポイントは外部連携向けの仕様保証がないため、変更時には対応が必要です。
- リセット予定時刻を過ぎても、再取得するまでは残量を勝手に100%へ変更しません。
- 内部コード名の`iguana_necktie`は取得結果から除外し、表示しません。
