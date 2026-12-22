# Client Scenario Studio — proof pack

> 位置：`branches/fde-role/proof-pack/`（Branch D 子目录，不是新的 top-level 目录）。
> 目的：把一个 front-office 工作流做成“这里有 5 个你可以检查的 artifact”。
> 建于 2026-12-20。所有数据 SYNTHETIC；不含银行名、客户名、内部系统名、未公开数字。

## 一句话

把 Quant/risk 的 scenario engine 接到 sales 的会前对话：**数字由确定性引擎拥有，LLM 只写字不写数，人审批后才可导出，每一步可审计。** 这是 workflow，不是 autonomous agent——正好对应 [K-0007](../../../knowledge/notes/K-0007-workflow-first-decision.md) 和 [K-0011](../../../knowledge/notes/K-0011-deterministic-runtime-agent-dev-loop.md)。

## 现在是什么状态（诚实版）

| Artifact | 状态 | 证据 |
|---|---|---|
| 可运行 demo（单文件 HTML，离线，无依赖） | **BUILT；浏览器验证于 2026-12-20 构建** | `dist/client-scenario-studio.html`；smoke test 覆盖 happy path、4 条 fail-closed 路径、validator、four-eyes、export。此后两次重建均未重跑 smoke：`f8ef1167…`（12-21，engine `$m` 格式化修复，由 E15 覆盖）、`cae7a795…`（12-21，buildPrompt 加 self-check 行，validator/UI 交互未变）（UI 代码未变；见 [eval/ledger.md](eval/ledger.md)） |
| 确定性 scenario engine（pure JS） | **BUILT** | `demo/src/engine.js`；full repricing，bump-and-reprice DV01/CS01 |
| Excel 镜像（同一 engine 的全部公式 + Copilot 提示词，无网站） | **BUILT & DIFFED：数字与 41 条 facts/整段 prompt 在 3 个情景下与 engine 逐字符一致；0 公式错误；Review 页 32 PASS** | [excel/client-scenario-engine.xlsx](excel/client-scenario-engine.xlsx)；逐格 diff `demo/src/engine.js` 与 `narrative.js buildPrompt` 输出；Facts 页 = 拷贝进 Copilot 的 yellow PROMPT 格；Review 页钉住 engine 全精度参考值 ；**Narrative 页 = 草稿采集表，`eval/narrative_eval.py`（纯标准库）按行验证并算 pass rate，Python 复刻的 facts 与 engine 在 3 情景下逐字符一致 + golden hash 自检** |
| Eval suite `client-scenario-studio-v0.1` | **RAN: 42/42 cases, 27/27 mutants killed, 559 ms** | `eval/results/latest.json`、[eval/ledger.md](eval/ledger.md) |
| LLM narrative validator | **BUILT & TESTED（规则层）** | 9 个 narrative cases；真实模型 pass rate **NOT RUN**（需要你收集样本） |
| 一页 case（English） | **WRITTEN**（待你按自己的话改一遍） | [case-one-pager.md](case-one-pager.md) |
| Pilot 计划 | **WRITTEN** | [pilot-plan.md](pilot-plan.md) |
| 3 分钟 demo script + 尖锐问题 | **WRITTEN**（需要你排练） | [demo/demo-script.md](demo/demo-script.md)、[q-and-a.md](q-and-a.md) |
| 用户反馈（2–3 人试用） | **NOT COLLECTED**（kit 已备好） | [user-testing/guide.md](user-testing/guide.md) |
| 90 秒录屏（现场翻车备胎） | **NOT RECORDED**（只能你做） | 见 [plan-7-day.md](plan-7-day.md) Day 5 |
| Hiring manager / sponsor outreach | **NOT SENT**（模板已备好） | [outreach-template.md](outreach-template.md) |

明确 **没有** 做的：真实 Quant/risk engine 接入、真实 market data、真实 entitlement 系统、真实 RM 使用、任何银行/客户数据。demo 里的 engine 是 **stand-in**，接缝写在 [docs/scenario-service-contract.md](docs/scenario-service-contract.md)。

## 怎么跑

```bash
cd branches/fde-role/proof-pack
./run.sh                         # 构建单文件 demo 并在浏览器打开（无需 server）
node eval/run_eval.mjs           # 42 cases + 27 mutants；exit 1 = 有失败或有 mutant 存活
node eval/llm-scorer.mjs eval/llm-samples.jsonl   # 给真实模型草稿打分（见文件头说明）
```

要求：Node ≥ 18。没有 npm 依赖，没有网络调用，没有 API key。

## 目录

| 位置 | 看什么 |
|---|---|
| [case-one-pager.md](case-one-pager.md) 之外的应用叙事（计划/话术/联系模板）未随本仓库发布 |
| [case-one-pager.md](case-one-pager.md) | 一页 case：as-is → redesign → build-vs-route → governance → eval → 没做什么 |
| [pilot-plan.md](pilot-plan.md) | 2 周 pilot（2 个 RM）+ 留存度量 + 停止条件 |
| `demo/` | 源码 `src/`、单文件产物 `../dist/`、[demo-script.md](demo/demo-script.md) |
| `eval/` | [run_eval.mjs](eval/run_eval.mjs)、[llm-scorer.mjs](eval/llm-scorer.mjs)、[ledger.md](eval/ledger.md)、`results/` |
| `docs/` | [engine-methodology.md](docs/engine-methodology.md)（数学/假设/局限）、[scenario-service-contract.md](docs/scenario-service-contract.md)（接缝）、[low-code-port-map.md](docs/low-code-port-map.md)（Copilot Studio / Power Platform 映射） |
| `user-testing/` | 10 分钟试用脚本 + 反馈记录表 |

## 设计的 5 个判断（面试时就讲这 5 个）

1. **先排除更简单方案**：Excel 模板已存在但无 entitlement/审计/narrative；纯 Copilot chat 没有批准的数字；full agent 风险不必要。→ 一个 workflow + 一个受约束的 LLM 步骤。
2. **数字与文字分离**：engine 拥有全部数字（facts）；validator 要求草稿里每个数字（含符号、舍入）必须是 engine 发布过的；不通过就 REJECT，不“修一修”。
3. **Fail closed**：权限、数据新鲜度、数据完整性、情景限额、角色、four-eyes——任一不满足就 BLOCKED，返回零数字，不 clamp、不默认 0。
4. **Build vs route**：不重写 pricing；自己做的只是 orchestration、scenario governance、facts contract、validator、audit。生产 engine 通过 contract 接入。
5. **Eval 先证明能抓坏案例**：42 个 case 里 3 个 golden test 用 Python Decimal 独立算出的字面量；27 个 mutants 全部被消灭；第一次运行就抓到 engine 里一个 100× 的 coupon 缩放 bug；2026-12-21 逐条人工核对 engine 发布的 facts 又抓到一个 `$m` 缩放错误（eval 没覆盖，先写回归再修，FC-0007）（记录在 [eval/ledger.md](eval/ledger.md)）。

## 诚实的局限（主动说，别等人问）

- 数学是简化的：Z-spread 平行冲击、无 OAS/optionality、无 FX、无 transition/default、accrual 为线性。所以每个 corporate position 的 CS01 = DV01（同一条贴现曲线 +1bp）。
- Validator 只能证明“数字是 engine 发布过的”，不能证明“数字被安在了正确的对象上”（例如把 A 发行人的 P&L 写给 B）。这正是为什么人审批不可省。
- 严格模式会误拒：LLM 写 "a loss of $X" 或 "$2.35m" 会被拒，必须写 "-$2,345,678"。这是有意的：单位/舍入要由 engine 发布，不由模型换算。
- 真实模型的 pass rate 还没测；用户反馈还没收；没有生产接入。

## 与 AI_longterm 的关系

- 用到的 K 卡：[K-0004](../../../knowledge/notes/K-0004-regression-fails-on-old-code.md)（mutant 证明）、[K-0011](../../../knowledge/notes/K-0011-deterministic-runtime-agent-dev-loop.md)（生产确定性 / agent 放开发环）、[K-0007](../../../knowledge/notes/K-0007-workflow-first-decision.md)、[K-0001](../../../knowledge/notes/K-0001-absence-assertions.md)（缺数据 ≠ 0）、[K-0005](../../../knowledge/notes/K-0005-lookahead-in-sample.md)（future-dated data 被阻止）。
