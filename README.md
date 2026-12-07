# T3-MRK — T3 Code Model Router Kit (v0.1.0)

OMP-MRK の役割分離と段階昇格を T3 Code のネイティブ Workflows に移植する実装。認証・ACP接続は既存のT3環境を使うため、APIキーの複製や独自Harnessは不要。親スレッドのモデルに応じて **2つの司令塔スキル** を同梱する:

- **`t3-mrk`（標準 2階層）**: Antigravity / Neon を親スレッド（司令塔＋高度な文章作成）とし、DeepSeek Harness / DeepSeek (`flash`) を初段実装・調査、OMP / SWE-2.1 (`swe`) を高度な実装・戦略相談・要約、OMP / Codex (`sol` / `astra`) を高難度実装と相談、Antigravity / Hydrogen (`hydrogen`) を一般文書作成に使う。
- **`t3-mrk-ex`（拡張 3階層 — Carbon 全体設計 ＋ Neon 局所最適化）**: **Gemini 4 Carbon (`carbon`) を親スレッド（全体設計・モジュール境界定義・最終統合判断）** とし、**Antigravity / Neon (`neon`) を部下（`flash` → `swe` → `sol` → `astra`）も率いる局所最適化リーダー（`mode: "optimize"`）** として稼働させる 3階層構成。これらは論理的な役割であり、実測性能順位ではない。

## 導入

Node 20+ (CLI とテスト)。T3 Code の **Settings → Labs → Workflows** を有効にする。サーバーと同じマシンで:

    git clone https://github.com/Rumia-Channel/T3-MRK.git
    cd T3-MRK
    npm test
    node install.mjs
    node install.mjs --apply

既定で `~/.t3/workflows/t3-mrk.ts` に配置。`T3CODE_WORKFLOWS` または `--workflow-dir` で変更可能。更新時の挙動: skill はタイムスタンプ付きバックアップを取って上書き、workflow は旧versionの本文を `t3-mrk-v<N>.ts` として自動退避してから置換する（新旧のversionが同じ場合は未完了run保護のため拒否）。旧versionの未完了runが全て終わった後は `--prune-old --apply` で退避ファイルを一括削除できる。`config.json` がなければ例から生成し、既存設定は保持する。T3 は skill 本文を provider 非依存で所有しない。T3 が一覧・on/off・呼び出しを仲介するだけで、実体は provider ごとの探索場所に置く必要がある。OMP/shared と Antigravity/Gemini のユーザー skill として配置するには:

    node install.mjs --provider-skills --apply

これは `~/.agents/skills/` と `~/.gemini/config/skills/` の両方に **`t3-mrk/SKILL.md` と `t3-mrk-ex/SKILL.md` の2つとも** コピーする。親スレッドが Gemini 4 Carbon のとき（または `/skill:t3-mrk-ex` 明示時）は `t3-mrk-ex`、通常の Neon 親スレッドでは `t3-mrk` が選ばれるよう棲み分けている。別の provider や独自場所には `--skill-dir` を繰り返し指定できる。

    node install.mjs --skill-dir /absolute/path/to/your/skills --skill-dir /another/skills --apply

スキルを自動ロードしない環境では `skills/t3-mrk/SKILL.md` または `skills/t3-mrk-ex/SKILL.md` を司令塔の最初の指示として渡し、`MRK_ROOT_PLACEHOLDER` をチェックアウトの絶対パスに置き換える。スキルを導入しただけでは自動起動しない。T3 には通常スレッドのユーザー発話を横取りして Workflow に振り分ける system router はなく、親モデルが skill を読んで判断するか、`/skill:t3-mrk`・`/skill:t3-mrk-ex` で明示する。

## モデル設定

T3 の `orchestrator_capabilities` とモデル選択画面で実際の Provider instance ID とモデルIDを確認し、`config.json` の `REPLACE_...` を置換する。インスタンスIDはHarness名とは限らない。OMPのSWEとCodexは同じインスタンスでも別モデルを指定できる。利用しない論理モデルは `disabled` に追加。`family` はモデル系統を手動で設定し、同一系統の別Providerを独立と誤認しないようにする。候補の model options は必要なら `options: [{ "id": "...", "value": "..." }]` を追加し、`value` は非空の string または boolean に限る。1 run 内の並列サブタスク同時実行上限を変えたい場合は任意で `maxParallel`（正の整数、既定 8）を設定できる。`coordinator` / `architect` は表示用、`optimizer`（既定 `neon`）は `optimize` モードの局所最適化リーダーを指定する。

| Mode / route | Start → escalation |
|---|---|
| optimize / routine (既定) | **neon** (局所計画・分解) → [並列: flash → swe → sol → astra] → **neon** (局所最適化・統合検証) |
| execute / routine | flash → swe → sol → astra |
| execute / complex | swe → sol → astra |
| execute / hard | sol → astra |
| execute / extreme | astra |
| docs / docs | hydrogen → neon |
| docs / docs-advanced | neon |
| review | implementerFamily と異なる先頭1モデル |
| consult / standard | swe (1回、実装なし) |
| consult / extreme | astra (1回、実装なし) |
| consult / architect | carbon (1回、非Carbon親から全体設計を仰ぐ場合) |

docs 系を含む `routes` の配列は自由に増減できる。別の文章モデルを使いたい場合は `models` に論理名を追加し、docs 系routeの先頭または昇格先に指定する。

### 3階層 `optimize` モード（T3-MRK-EX の中核）

Gemini 4 Carbon が全体設計・モジュール境界を定義したあと、対象サブシステムの実装・リファクタリング・局所最適化を `mode: "optimize"` で **Neon (`optimizer`)** に委任する 3フェーズパイプライン:

1. **Phase 1 — `lead-plan`（Neon 局所計画・サブタスク分解）**: Neon が対象領域を読み取り調査し、`localPlan` と互いに衝突しない並列 `subtasks` を策定する。単一密結合箇所で分割不要と判断した場合は `status: "direct"` で Phase 2 を省略して直接 Phase 3 に進む。また Carbon 側が request に最初から `"subtasks"` を指定した場合は Phase 1 自体をスキップしてターンを節約する。
2. **Phase 2 — 部下ワーカー並列実行**: 各サブタスクが `route`（省略時は `"routine"`: `flash → swe → sol → astra`）に沿って並列実行される。Neon の `localPlan` が自動で各部下の文脈に注入される。
3. **Phase 3 — `lead-optimize`（Neon 局所最適化・統合検証）**: Neon が部下の差分・報告を点検し、境界の整合・局所最適化・テスト検証を行って単一の構造化結果にまとめる。`"readOnly": true` を付けた場合は全フェーズが読み取り専用の深掘り監査として動作する。

### Reporter（digest 要約）

`reporter`（既定 swe）は中間管理職 tier。**単一ワーカー短文完了時（`digestMode: "direct"`）および `optimize` モードで Neon の統合報告がコンパクトに完結した時（`digestMode: "lead"`）は、不要な再要約 LLM 呼び出しを省いてそのまま `digest` に採用**し、複数ワーカーへの昇格時・`execute` 並列 `subtasks` 時・長大報告時のみ `reporter` LLM（`digestMode: "reporter"`）で圧縮する。config から `reporter` を外すか、request に `"digest": false` を付ければ圧縮をスキップできる（その場合も compact 出力には `attemptBriefs` が入るため全量 JSON を読む必要はない）。報告と実際の状態に食い違いがあれば `digest` を信用せず原文を確認すること。

### 並列実行（速度の本丸）

`execute` または `optimize` で並列サブタスクが走る際、各サブタスクは独立した昇格チェーン（flash → swe → …）として **同一 run 内で並列実行**される（同時実行数は `maxParallel`、既定 8）。

- **編集を伴う並列ワーカーは同一チェックアウトを共有する**: サブタスク同士は触るファイル・関心が交差しないこと。同じファイルを書く分割は禁止。調査・検証系は `readOnly: true` 併用で衝突自体が起きない
- workflow 自体の同時実行上限は **8 run**。互いに独立したサブシステムは別 run の `optimize` / `execute` としても並列投入できる

## 実行

`examples/optimize.json` (3階層局所最適化)、`examples/request.json` (execute)、`examples/inspect.json` (read-only investigation)、`examples/docs.json` (docs) をコピーして実プロジェクトIDまたは絶対パス、具体的なタスクと完了条件を指定する。`authorized` は対象Providerへのデータ送信にユーザーが同意した場合のみ `true`、`sharedCheckout` は対象プロジェクトの root checkout へのアクセスを対象Providerに許可する場合のみ `true`（全modeで必須、例では両方 `false`）。秘密情報は入力しない。設定と要求はT3のWorkflow記録に保存される。

    node bin/mrk.mjs plan request.json
    node bin/mrk.mjs run request.json unique-task-key --wait

`run ... --wait` はワークフロー開始と適応型ポーリング（2秒→最大15秒間隔）を1コマンドで行い、完了時にワーカー本文を除いた compact 結果（`runId` / `status` / `leadPlan` / `digest` / `chains` / `attemptCount`、digest不在時は `attemptBriefs`）だけを1度出力するので、司令塔のターン数とコンテキストを消費しない。複数 run を並列投入したい場合は `--wait` を外して `run` し、後から各 `<run-id>` に `node bin/mrk.mjs wait <run-id> [minutes]`（または `--timeout <minutes>`）を呼ぶ。

個別 attempt や並列チェーンの詳細が必要なときは、`jq` 不要で `node bin/mrk.mjs result <run-id> --attempt -1`（最新 attempt / Neon 最終パス）や `--chain 0` を使う（全量が必要な場合のみ `--full`）。`t3 workflow show` を直接叩いて全量 JSON を読まない。CLIが PATH にない場合は `T3_BIN` に実行可能ファイルまたは `.cmd` / `.mjs` パスを指定できる（Windows の `t3.cmd` ラッパーや Scoop 更新後の `current` パスも `bin/mrk.mjs` が自動解決する）。`config.json` を別ファイルにするには `MRK_CONFIG` を指定。inspect/consult/review/docs/parallel/optimize の例も同梱。独立レビューは実装者の `family` を明示する（`optimize` 完了後は Neon の `"gemini"` を指定すると別系統の `sol` 等が選ばれる）。司令塔は結果を自分で検証する。

## 制御と限界

- T3 の `agent.try` / typed returns を利用。ワーカーごとに fresh agent thread を生成し、役割・完了条件・前段の構造化結果を brief に注入する。T3自体の出力修正や内部再試行はあり得る。失敗・キャンセル・不明な結果から自動で次のモデルへ移らない。
- execute/docs では complete + 非空の証拠 + 未解決なしを candidate とし、retry、証拠不足、未解決ありは有限の次段へ進む。optimize では Neon の最終パスが complete + 非空の証拠 + 未解決なしのとき candidate、未解決ありは incomplete とする。review は単一モデルで review_candidate / review_incomplete を返す。blocked / native failure は停止。実際の証拠の真正性は検証しない。
- 相談は単一モデル。レビューは別系統を1つ選ぶ。編集禁止・再委譲禁止はプロンプト方針であり、ACPのツール権限やサンドボックスを変更しない。モデルに実行権限を与えないことが必要なケースでは使わない。
- 全実装は指定T3プロジェクトの root checkout を共有。親が別worktreeの場合は一致しない。workflow concurrency=8 は同じWorkflowの実行同士だけを制限する（他のエージェントや外部編集は排他されない）。実装失敗時の自動rollbackなし。**T3 の pool 仕様上、実効同時実行数はアクティブな run が保持する concurrency の最小値になる**。詰まっているときは旧 version の未完了 run の完了を待つか、`node install.mjs --prune-old --apply` で退避ファイル `t3-mrk-v<N>.ts` を整理すること。
- Workflowはスレッドから独立したrunであり、親への自動通知・結果の自動注入は未実装。司令塔はCLIで結果を読む。実機で小さな非機密タスクから確認する。
- 更新は `node install.mjs --provider-skills --apply` を再実行するだけ。workflow の旧versionは自動で `t3-mrk-v<N>.ts` に退避される。bodyを変更する場合は `src/workflow.ts` の `version` を必ず上げること（同versionの異なる本文は拒否される）。

## Upstream contract

T3 Code source checked at 4f94f6b3cd51058c481602fe3afa24bfccc1b583:
[Workflows](https://github.com/pingdotgg/t3code/blob/4f94f6b3cd51058c481602fe3afa24bfccc1b583/docs/user/workflows.md),
[workflow skill](https://github.com/pingdotgg/t3code/blob/4f94f6b3cd51058c481602fe3afa24bfccc1b583/skills/t3-workflows/SKILL.md),
[agent API](https://github.com/pingdotgg/t3code/blob/4f94f6b3cd51058c481602fe3afa24bfccc1b583/apps/server/src/workflows/workflowAgent.ts).
T3内の `delegate_task` の wait は最大45秒で、タイムアウトしても子は継続する。外部クライアントから同じ親スレッドとして呼ぶこともできないため、初版は専用MCPではなく耐久Workflowを採用した。
