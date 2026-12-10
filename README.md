# T3-MRK — T3 Code Model Router Kit (v0.1.0)

OMP-MRK の役割分離と段階昇格を T3 Code のネイティブ Workflows に移植する実装。認証・ACP接続は既存のT3環境を使うため、APIキーの複製や独自Harnessは不要。用途とコスト制約に応じて **4つの司令塔スキル（標準2種 ＋ 廉価構成2種）** を同梱する:

- **`t3-mrk`（標準 2階層）**: Antigravity / Neon を親スレッド（司令塔＋高度な文章作成）とし、DeepSeek Harness / DeepSeek (`flash`) を初段実装・調査、OMP / SWE-2.1 (`swe`) を高度な実装・戦略相談・要約、OMP / Codex (`sol` / `astra`) を高難度実装と相談、Antigravity / Hydrogen (`hydrogen`) を一般文書作成に使う（`config.json`）。
- **`t3-mrk-ex`（拡張 3階層 — Carbon 全体設計 ＋ Neon 局所最適化）**: **Gemini 4 Carbon (`carbon`) を親スレッド（全体設計・モジュール境界定義・最終統合判断）** とし、**Antigravity / Neon (`neon`) を部下（`flash` → `swe` → `sol` → `astra`）も率いる局所最適化リーダー（`mode: "optimize"`）** として稼働させる 3階層構成（`config.json`）。
- **`t3-mrk-cheap`（廉価 2階層 — SWE-2.1 Max / DeepSeek Flash Max 選択式親）**: **SWE-2.1 Max (`swe`) または DeepSeek Flash Max (`flash`)** のどちらでも親スレッド（司令塔）に選択でき、通常実装・調査・大量並列を単段の **DeepSeek Flash Max [DSH]**、難所・精密実装を独立ルートの **SWE-2.1 Max [OMP]**、**GLM-5.3 Max [DSH]** を単発の戦略助言（`consult` アドバイザー）専用に限定した `SWE2 + DeepSeek` 基本構成（`config.cheap.json`）。定額枠内の処理量と速度を最大化し、通常経路で Google AI Pro / ChatGPT Plus を一切消費しない。
- **`t3-mrk-cheap-ex`（廉価・選択的 3階層 — SWE-2.1 / DeepSeek 全体統括 ＋ 選択的 DeepSeek→DeepSeek 局所最適化）**: **SWE-2.1 Max または DeepSeek Flash Max** のいずれかを全体統括とし、独立した単純タスクは親から直接委譲（2階層）しつつ、相互依存タスク・局所設計・統合調整・長期探索など **コンテキスト分離の利益が見込めるサブシステムのみ DeepSeek Flash Max の局所最適化リーダーが並列 DeepSeek Flash Max 部下を率いる構成（`mode: "optimize"`, `flash` → `flash`）を配置**し、GLM-5.3 Max は `consult` アドバイザー専用に留める選択的 3階層構成（`config.cheap.json`）。

これらは論理的な役割であり、実測性能順位ではない。

## 導入

Node 20+ (CLI とテスト)。T3 Code の **Settings → Labs → Workflows** を有効にする。サーバーと同じマシンで:

    git clone https://github.com/Rumia-Channel/T3-MRK.git
    cd T3-MRK
    npm test
    node install.mjs
    node install.mjs --apply

既定で `~/.t3/workflows/t3-mrk.ts` に配置。`T3CODE_WORKFLOWS` または `--workflow-dir` で変更可能。更新時の挙動: skill はタイムスタンプ付きバックアップを取って上書き、workflow は旧versionの本文を `t3-mrk-v<N>.ts` として自動退避してから置換する（新旧のversionが同じ場合は未完了run保護のため拒否）。旧versionの未完了runが全て終わった後は `--prune-old --apply` で退避ファイルを一括削除できる。`config.json` / `config.cheap.json` がなければ対応する `.example.json` から生成し、既存設定は保持する。OMP/shared と Antigravity/Gemini のユーザー skill として配置するには:

    node install.mjs --provider-skills --apply

これは `~/.agents/skills/` と `~/.gemini/config/skills/` の両方に **`t3-mrk`・`t3-mrk-ex`・`t3-mrk-cheap`・`t3-mrk-cheap-ex` の4スキルすべて** をコピーする。別の provider や独自場所には `--skill-dir` を繰り返し指定できる。

    node install.mjs --skill-dir /absolute/path/to/your/skills --skill-dir /another/skills --apply

スキルを自動ロードしない環境では対象 `skills/<name>/SKILL.md` を司令塔の最初の指示として渡し、`MRK_ROOT_PLACEHOLDER` をチェックアウトの絶対パスに置き換える。スキルを導入しただけでは自動起動しない。親モデルが skill を読んで判断するか、`/skill:t3-mrk`・`/skill:t3-mrk-ex`・`/skill:t3-mrk-cheap`・`/skill:t3-mrk-cheap-ex` で明示する。

### プロファイル切替（無印/EX と CHEAP/CHEAP-EX の共存）

`bin/mrk.mjs` は既定で `config.json` を読むが、`--config <path>` フラグまたは環境変数 `MRK_CONFIG` でプロファイルを切り替えられる（優先順位: `--config` > `MRK_CONFIG` > `config.json`）。`t3-mrk-cheap` / `t3-mrk-cheap-ex` は `--config <MRK checkout>/config.cheap.json` を明示するため、既存の無印・EX（`config.json`）と同一環境でそのまま共存できる。常時 CHEAP のみを使う場合は `config.cheap.example.json` を `config.json` にコピーしてもよい。

    node bin/mrk.mjs plan request.json --config config.cheap.json
    node bin/mrk.mjs run request.json unique-task-key --wait --config config.cheap.json

## 標準プロファイル設定（`config.json` / 無印・EX）

T3 の `orchestrator_capabilities` とモデル選択画面で実際の Provider instance ID とモデルIDを確認し、`config.json` の `REPLACE_...` を置換する。利用しない論理モデルは `disabled` に追加。`family` はモデル系統を手動で設定し、同一系統の別Providerを独立と誤認しないようにする。model options は `options: [{ "id": "...", "value": "..." }]`（`value` は非空 string または boolean）。1 run 内の並列同時実行上限は `maxParallel`（正の整数、既定 8）。`coordinator` / `architect` は表示・役割ラベル用、`optimizer`（既定 `neon`）は `optimize` モードの局所最適化リーダーを指定する。

| Mode / route (標準) | Start → escalation |
|---|---|
| optimize / routine (既定) | **neon** (局所計画・分解) → [並列: flash → swe → sol → astra] → **neon** (局所最適化・統合検証) |
| execute / routine | flash → swe → sol → astra |
| execute / complex | swe → sol → astra |
| execute / hard | sol → astra |
| execute / extreme | astra |
| docs / docs | hydrogen → neon |
| docs / docs-advanced | neon |
| review | implementerFamily と異なる先頭1モデル（任意で `profile` 指定可） |
| consult / standard | swe (1回、実装なし) |
| consult / extreme | astra (1回、実装なし) |
| consult / architect | carbon (1回、非Carbon親から全体設計を仰ぐ場合) |

## CHEAP / CHEAP-EX プロファイル（`config.cheap.json` — `SWE-2.1 + DeepSeek` 基本構成）

研究および中〜大規模コーディングにおいて速度と定額枠効率を両立し、Google AI Pro / ChatGPT Plus への依存を削減する **SWE-2.1 Max ＋ DeepSeek Flash Max** 中心の Phase 1 構成。多ターン実行ループで高コスト・低速になりやすい **GLM-5.3 Max** はオーケストレーター・局所最適化（`optimizer`）・実装/文書/レビューの各ワーカーから外し、1ターンの戦略助言（`consult` アドバイザー）専用に限定する。`config.cheap.example.json` には T3 Code のモデルカタログで確認済みの標準インスタンスID・モデルID・推論強度 **Max 固定オプション** が設定されている（独自インスタンス名を使う環境では T3 のモデルカタログに合わせて調整すること）:

| 論理ID | モデル | Provider `instanceId` | カタログ `model` | 推論強度 Max `options` | `family` |
|---|---|---|---|---|---|
| `flash` | DeepSeek Flash Max [DSH] | `acpRegistry_deepseek_harness` | `["mistral-vibe","deepseek-v4-1-flash-1017"]` | `reasoning_effort: "max"` | `deepseek` |
| `swe` | SWE-2.1 Max [OMP] | `acpRegistry_oh_my_pi` | `devin/swe-2-1` | `thinking: "max"` | `devin` |
| `glm` | GLM-5.3 Max [DSH]（`consult` 専用） | `acpRegistry_deepseek_harness` | `["mistral-vibe","zai-glm-5-3"]` | `reasoning_effort: "max"` | `glm` |

### CHEAP ルーティング・SWE 分離・GLM アドバイザー限定

| 用途 | Mode / route (または profile) | 実行対象 |
|---|---|---|
| 親スレッド（2階層司令塔 / 3階層全体統括） | `t3-mrk-cheap` / `t3-mrk-cheap-ex` | **`swe`（SWE-2.1 Max）または `flash`（DeepSeek Flash Max）** のいずれも選択可（`coordinator` / `architect`: `"swe/flash"`） |
| 探索・調査・定型処理・通常実装・テスト量産・大量並列 | `execute` / `routine`（または `flash`、調査は `readOnly: true`） | `flash` [DSH]（単段固定・**SWE / GLM 自動昇格なし**） |
| 選択的3階層・サブシステム局所最適化（CHEAP-EX） | `optimize` / `routine`（既定） | **`flash`** (計画) → [並列: `flash`] → **`flash`** (統合・最適化)（**DeepSeek の下に DeepSeek**・GLM / SWE 不使用） |
| 精密実装・高難度デバッグ・`flash` 後救済・LSP/DAP 重視実装 | `execute` / `swe`（`complex` も同値） | `swe` [OMP]（独立ルート・単段） |
| 文書作成 | `docs` / `docs` または `docs-advanced` | `flash` [DSH] / `swe` [OMP]（`docs-advanced` は SWE 枠制約に従う） |
| 戦略助言（**GLM の唯一の用途**） | `consult` / `standard`（または `glm`、SWE 助言は `swe`） | `glm` [DSH]（単発助言のみ・ファイル読取/コマンド/編集なし） |
| 通常クロス系統レビュー | `review`（既定 `routes.review`） | `flash` ⇄ `swe` の相互レビュー（`devin` 実装 → `flash`、`deepseek` 実装 → `swe`、**GLM 不使用**） |

- **GLM のアドバイザー限定**: `glm` は `routes` に一切含めず `advisors`（`consult`）専用とすることで、`execute` / `optimize` / `docs` / `review` の多ターンエージェントループで GLM が消費・遅延するのを構造的に防ぐ。
- **大量並列と SWE の分離**: `routine` / `flash` ルートは `flash` 単段のため、並列 `subtasks`（および `optimize` の部下）から SWE への自動昇格は発生しない。
- **SWE の運用上限と優先順位（Phase 1 制約）**: SWE-2.1 Max は **全体で 1〜2並列** を暫定的な運用上限とする。優先順位は **(1) プロジェクトを阻害する重大な問題 → (2) 高難度実装・デバッグ → (3) LSP/DAP の効果が大きい作業 → (4) 空き枠時の精密実装または `deepseek` 実装のレビュー**。満枠時は緊急性と必要ツールに応じて **待機** または **DSH DeepSeek（`routine` / `optimize` による分割実行、必要に応じ事前に `consult` / `standard` で `glm` に1ターン方針相談）** から選択する。*Phase 1 では親・操作者による手動管理とし、複数の親や外部セッションを横断した上限保証は行わない。*

### 非常設ゲート（通常不使用・既定 0〜1回）

通常経路では Google / OpenAI を消費しない。廉価モデルのみで品質・厳密性を確保できない場合のみ、操作者の Provider 承認を得て最も効果的なゲートを選択する（既定 0〜1回）:

- **Planning**: `Neon`（`mode: "consult", profile: "gate-planning"`、ファイル調査を伴う場合は `mode: "execute", route: "gate-planning", readOnly: true`）
- **Rescue**: `Sol`（`mode: "execute", route: "gate-rescue"`）
- **Research**: `Sol`（`mode: "execute", route: "gate-research", readOnly: true`、純粋な助言は `mode: "consult", profile: "gate-research"`）
- **Review**: `Neon / Sol`（`mode: "review", profile: "gate-review"` または `"gate-review-neon"` / `"gate-review-sol"` ＋ `implementerFamily`）
- **例外的な大規模設計**: `Carbon`（`mode: "consult", profile: "architect"`）
- **例外的な高難度推論**: `Astra`（`mode: "consult", profile: "extreme"` または `mode: "execute", route: "gate-extreme"`）

`consult`（ファイル読取・コマンド実行・編集なしの戦略助言）と `review`（差分・ファイル読取のみ、コマンド・編集なし、別系統チェックあり）の権限と用途の違いを維持する。Google / OpenAI を一切使わない環境では `"disabled": ["neon", "carbon", "sol", "astra"]` に追加してよい。ゲート利用枠の枯渇時は廉価モデルで続行するか、厳密性を確保できない場合は **検証未完了（verification-pending）として保留**する。

### コンテキスト管理（Reporter 無効化）と DEGRADED 運用

- **Reporter 無効化**: `config.cheap.json` では `"reporter": null` により要約専用 LLM 呼び出しを無効化し、`mrk.mjs` の既存 compact 出力（`attemptBriefs` / `chains` / `leadPlan`）を利用する。ワーカー報告には必要に応じて **要約・ファイルパスと行番号・原典への参照・関連 Diff・実際のテスト結果・未解決事項** を含めさせ、上位モデルは `node bin/mrk.mjs result <run-id> --attempt <n>`（`-1` で最新）や `--chain <n>` で必要箇所の原文を確認する。
- **DEGRADED（Mistral 枠枯渇時）**: Mistral 枠が枯渇した場合は `flash` / `glm` の Workflow / サブエージェントを原則停止し、親が `flash` の場合は **SWE-2.1 Max 単独運用へ手動で切り替える**（親が既に `swe` の場合はそのままサブエージェントなしの単独運用へ移行する）。切り替え時は **現在の目的・設計・完了済み作業・未完了作業・変更ファイル・検証結果・未解決事項** の7項目を引き継ぐ。
- **Phase 1 対象外（Phase 2 検討事項）**: `quotaGroup` のグローバルスケジューラー、優先度付き自動実行キュー、動的クォータ推定、自動縮退・自動再開、サブタスク単位の構造化動的ルーティング、自動的な最終局所最適化省略、複雑な新規監査機構は Phase 1 では実装しない（実測で必要性が確認された場合のみ Phase 2 で検討）。

### 3階層 `optimize` モード（T3-MRK-EX / CHEAP-EX）

全体統括（EX では `carbon`、CHEAP-EX では `swe` または `flash`）が全体設計・モジュール境界を定義したあと、コンテキスト分離が有効な対象サブシステムを `mode: "optimize"` で局所最適化リーダー（`optimizer`: EX では `neon`、CHEAP-EX では `flash`）に委任する 3フェーズパイプライン:

1. **Phase 1 — `lead-plan`（局所計画・サブタスク分解）**: `optimizer` が対象領域を読み取り調査し、`localPlan` と互いに衝突しない並列 `subtasks` を策定する。単一密結合箇所で分割不要と判断した場合は `status: "direct"` で Phase 2 を省略して直接 Phase 3 に進む。request に最初から `"subtasks"` を指定した場合は Phase 1 をスキップする。
2. **Phase 2 — 部下ワーカー並列実行**: 各サブタスクが `route`（省略時は `"routine"`）に沿って並列実行される。`localPlan` が自動で各部下の文脈に注入される。
3. **Phase 3 — `lead-optimize`（局所最適化・統合検証）**: `optimizer` が部下の差分・報告を点検し、境界の整合・局所最適化・テスト検証を行って単一の構造化結果にまとめる。`"readOnly": true` を付けた場合は全フェーズが読み取り専用の深掘り監査として動作する。

### Reporter（digest 要約 — 標準プロファイル）

標準 `config.json` の `reporter`（既定 `swe`）は、単一ワーカー短文完了時（`digestMode: "direct"`）および `optimize` モードで `optimizer` の統合報告がコンパクトに完結した時（`digestMode: "lead"`）は再要約 LLM 呼び出しを省き、複数ワーカー昇格時・並列 `subtasks` 時・長大報告時のみ `reporter` LLM（`digestMode: "reporter"`）で圧縮する。`"reporter": null`（CHEAP 既定）、`reporter` 省略、または request の `"digest": false` で圧縮をスキップできる（その場合も compact 出力には `attemptBriefs` が入るため全量 JSON を読む必要はない）。報告と実際の状態に食い違いがあれば `digest` を信用せず原文を確認すること。

### 並列実行（速度の本丸）

`execute` または `optimize` で並列サブタスクが走る際、各サブタスクは独立した昇格チェーンとして **同一 run 内で並列実行**される（同時実行数は `maxParallel`、既定 8）。

- **編集を伴う並列ワーカーは同一チェックアウトを共有する**: サブタスク同士は触るファイル・関心が交差しないこと。同じファイルを書く分割は禁止。調査・検証系は `readOnly: true` 併用で衝突自体が起きない。
- workflow 自体の同時実行上限は **8 run**。互いに独立したサブシステムは別 run の `optimize` / `execute` としても並列投入できる。

## 実行

`examples/optimize.json` (3階層局所最適化)、`examples/request.json` (execute)、`examples/inspect.json` (read-only investigation)、`examples/docs.json` (docs) をコピーして実プロジェクトIDまたは絶対パス、具体的なタスクと完了条件を指定する。`authorized` は対象Providerへのデータ送信にユーザーが同意した場合のみ `true`、`sharedCheckout` は対象プロジェクトの root checkout へのアクセスを対象Providerに許可する場合のみ `true`（全modeで必須、例では両方 `false`）。秘密情報は入力しない。設定と要求はT3のWorkflow記録に保存される。

    node bin/mrk.mjs plan request.json
    node bin/mrk.mjs run request.json unique-task-key --wait

`run ... --wait` はワークフロー開始と適応型ポーリング（2秒→最大15秒間隔）を1コマンドで行い、完了時にワーカー本文を除いた compact 結果（`runId` / `status` / `leadPlan` / `digest` / `chains` / `attemptCount`、digest不在時は `attemptBriefs`）だけを1度出力するので、司令塔のターン数とコンテキストを消費しない。複数 run を並列投入したい場合は `--wait` を外して `run` し、後から各 `<run-id>` に `node bin/mrk.mjs wait <run-id> [minutes]`（または `--timeout <minutes>`）を呼ぶ。

個別 attempt や並列チェーンの詳細が必要なときは、`jq` 不要で `node bin/mrk.mjs result <run-id> --attempt -1`（最新 attempt / `optimizer` 最終パス）や `--chain 0` を使う（全量が必要な場合のみ `--full`）。`t3 workflow show` を直接叩いて全量 JSON を読まない。CLIが PATH にない場合は `T3_BIN` に実行可能ファイルまたは `.cmd` / `.mjs` パスを指定できる（Windows の `t3.cmd` ラッパーや Scoop 更新後の `current` パスも `bin/mrk.mjs` が自動解決する）。設定ファイルの切り替えは `--config <path>` または `MRK_CONFIG` を指定。inspect/consult/review/docs/parallel/optimize の例も同梱。独立レビューは実装者の `family` を明示する。司令塔は結果を自分で検証する。

## 制御と限界

- T3 の `agent.try` / typed returns を利用。ワーカーごとに fresh agent thread を生成し、役割・完了条件・前段の構造化結果を brief に注入する。T3自体の出力修正や内部再試行はあり得る。失敗・キャンセル・不明な結果から自動で次のモデルへ移らない。
- execute/docs では complete + 非空の証拠 + 未解決なしを candidate とし、retry、証拠不足、未解決ありは有限の次段へ進む。optimize では `optimizer` の最終パスが complete + 非空の証拠 + 未解決なしのとき candidate、未解決ありは incomplete とする。review は単一モデルで review_candidate / review_incomplete を返す。blocked / native failure は停止。実際の証拠の真正性は検証しない。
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
