# Eval ledger — Client Scenario Studio

> 每次 eval 运行追加一行。规则同仓库根目录 [eval/README.md](../../../../eval/README.md)：outcome → guard/safety → narrative → workflow；真实模型运行单独标记。
> 运行：`node eval/run_eval.mjs`（离线，确定性，无模型调用）。

| 日期 | eval 集 | 模型/配置 | 用例 | 通过 | Mutants | 延迟 | 结论 | 证据 |
|---|---|---|---|---|---|---|---|---|
| 2026-12-21 | `client-scenario-studio-v0.1` | none（确定性 engine + 规则 validator；Node v24.13.0） | 42（15 outcome / 10 guard / 9 narrative / 8 workflow） | **42/42** | **27/27 killed** | 559 ms | **PASS** —— 取代 2026-12-20 行成为 baseline（修复 FC-0007：`$m` fact 缩放）；任何后续改动必须保持 42/42 且不出现存活 mutant | `eval/results/2026-12-21T08-04-46-401Z.json`（`latest.json` 随每次运行更新；同日又复跑两次均 42/42、27/27：599 / 995 ms） |
| 2026-12-20 | `client-scenario-studio-v0.1` | none（确定性 engine + 规则 validator；Node v24.13.0） | 41（14 outcome / 10 guard / 9 narrative / 8 workflow） | **41/41** | **26/26 killed** | 441–478 ms 总计（4 次运行）；最慢单例 N01 ≈ 4.3 ms | **PASS** —— 可作为 baseline；任何后续改动必须保持 41/41 且不出现存活 mutant | `eval/results/latest.json`（每次运行另存时间戳文件） |
| 2026-12-20 | `client-scenario-studio-v0.1`（browser smoke） | 内置 ZCode 浏览器；单文件构建 `sha256:d9a79f52…` | 10 条手工路径 | 10/10 | n/a | 人工 | PASS —— happy path、stale / missing / entitlement / out-of-limits 四条 fail-closed、hallucinated draft REJECTED、RM 自审批 ROLE_DENIED、desk APPROVED + audit、export；布局无溢出 | 本文件下方“浏览器 smoke 记录” |
| 2026-12-20 | `llm-narrative-v0.1`（real-model track） | **NOT RUN** —— 需要用内部 Copilot 收集 10–20 条草稿 | — | — | n/a | — | NOT RUN | `eval/narrative_eval.py`（workbook Narrative 页 → 逐行验证 + pass rate，golden hash 锚定 engine）或 `eval/llm-scorer.mjs`；`eval/llm-samples.jsonl` 4 条 hand-written fixtures 不是模型输出 |

## 运行历史（append-only，包括失败的运行）

| 运行 | 结果 | 发现 |
|---|---|---|
| 12:10:33（第 1 次） | 37/40，失败 E02 / E03 / N07 | **E03 抓到 engine 真实 bug**：`priceBond` 把 coupon 写成 `coupon/100/2`，少了 100×；par-bond oracle 期望 ≈100，engine 给 82.4。E02 是我的 oracle 字面量错（忘了在 T=4.0027 而非 4.0 处插值），engine 是对的。N07 暴露 tokenizer 不捕获 `-$X` 的符号（`$` 夹在负号和数字之间） |
| 12:11:15（第 2 次） | 38/40，失败 N02 / N03 | 修复符号捕获后暴露设计问题：engine 发布了绝对值 facts，sign-flip hallucination 可以借此通过。决定改为 **signed-only**，新增 N09 |
| 12:11:47（第 3 次） | 41/41，26/26 | 全绿；此后的改动只在 `app.js`（UI），不在 eval 覆盖范围内 |
| 12:20:38 | 41/41，26/26，441 ms | 文档写作前的回归运行 |
| 12:25:24 | 41/41，26/26，478 ms | 重建单文件 demo（sha256 `d9a79f52…`，与上次构建完全一致）后的回归运行；当日 baseline |
| 2026-12-21 08:04:46（当前） | 42/42，27/27，559 ms | **FC-0007**：人工逐条读 engine 发布的 facts，发现 `*_pnl_m` 文本是 `-$3230575.49m`（应为 `-$3.23m`）——eval 当时没有覆盖这个字段。先加 E15（旧代码上失败：`-3230575.49` vs `-3.23`），再修 `pushPnlFacts`，加 M27（复现旧代码）并被 E15 消灭。单文件 demo 重建为 sha256 `f8ef1167…`；浏览器 smoke **未重跑**（UI 代码未变） |
| 2026-12-21 21:00（当前） | 42/42，27/27，472 ms | buildPrompt 加一条 self-check 规则（从 `NARRATIVE_RULES.prohibited/maxWords` 生成——prompt 与 validator 单一来源同步）；validator 本体未动；Excel 镜像 Facts 页 prompt 同步，3 情景逐字符 diff 通过；dist 重建 sha256 `cae7a795…`，浏览器 smoke 未重跑（UI 交互未变） |

历史结果文件保留在 `eval/results/`，不删除。

## Mutants（27 个，全部被消灭；“被谁消灭”只统计在真实代码上通过的 case）

| ID | 文件 | 变异 | 结果 | 被谁消灭 |
|---|---|---|---|---|
| M01 | engine.js | 行级 P&L 符号翻转 | killed | E05, E06, E14 |
| M02 | engine.js | DV01 去掉中心差分（×2） | killed | E08, E10 |
| M03 | engine.js | 关闭 entitlement 检查 | killed | G01, G08 |
| M04 | engine.js | 关闭 staleness 检查 | killed | G03 |
| M05 | engine.js | 利率限额放宽 10× | killed | G05, G06, G09 |
| M06 | engine.js | 信用冲击也打到政府债 | killed | E05, E09 |
| M07 | engine.js | 去掉 notional 校验 | killed | G07 |
| M08 | engine.js | 去掉 spread 有限性检查 | killed | G02 |
| M09 | engine.js | 去掉 NaN 输出守卫 | killed | G10 |
| M10 | engine.js | 去掉 look-ahead（未来数据）守卫 | killed | G04 |
| M11 | engine.js | 利率冲击符号取反 | killed | E04, E08 |
| M12 | engine.js | clean price 忽略 accrued | killed | E03 |
| M13 | engine.js | 去掉 coupon 校验 | killed | G07 |
| M14 | engine.js | 组合 P&L 不再等于行求和 | killed | E06, E07, E14 |
| M15 | engine.js | 未知情景静默当作零冲击 | killed | G06 |
| M16 | engine.js | 驱动因子排序反转 | killed | E11 |
| M17 | engine.js | 信用限额放宽 10× | killed | G05 |
| M18 | narrative.js | 关闭数字 allow-list | killed | N02, N03, N09, W01 |
| M19 | narrative.js | 关闭长度检查 | killed | N05 |
| M20 | narrative.js | 关闭禁用语检查 | killed | N04 |
| M21 | narrative.js | allow-list 换成单个假数字 | killed | N01, N03, N09, N06, N08, W01–W07 |
| M22 | workflow.js | 导出不再要求审批 | killed | W04 |
| M23 | workflow.js | 去掉 four-eyes | killed | W03 |
| M24 | workflow.js | audit 记录缺 factsHash | killed | W05 |
| M25 | workflow.js | 去掉 desk request 的 RM 角色检查 | killed | W02 |
| M26 | workflow.js | 创建 brief 不再要求 validated draft | killed | W01 |
| M27 | engine.js | `$m` fact 用美元值而不是美元/1e6 格式化（复现 FC-0007 的旧代码） | killed | E15 |

## 浏览器 smoke 记录（2026-12-20，手工驱动，页面内 `el.click()`）

| 路径 | 预期 | 观察 |
|---|---|---|
| 未审批时 Export | BLOCKED | toast `BLOCKED — NOT_APPROVED: Export requires an APPROVED brief` |
| Template → Validate | PASS | `PASS — 20 numbers, all engine-published · 97 words` |
| Create → Request(RM) → 切 Desk → Approve | APPROVED + audit | pipeline `Approved*`；audit 含 briefId / scenarioHash / factsHash / draftHash / requestedBy=demo.rm / approvedBy=demo.desk |
| Export（已审批） | 弹出 brief | 含 SIMULATED 水印、免责声明、hash、draft |
| Inject stale curve → Run | BLOCKED | `MARKET_DATA_STALE — curve is 7 days old (max 1)` |
| Remove BBB spread → Run | BLOCKED | `MARKET_DATA_MISSING — No spread for rating BBB` |
| RM 选 Silverline → Run | BLOCKED | `ENTITLEMENT_DENIED`；chip 显示 NOT ENTITLED |
| Custom +500bp → Run | BLOCKED | `SCENARIO_OUT_OF_LIMITS — Rate shift beyond +/-200bp` |
| LLM 草稿含 `$12.5m`、`guaranteed` | REJECTED | `UNAPPROVED_NUMBER(12.5, -9.6)` + `PROHIBITED_LANGUAGE(guarantee; guaranteed)` |
| RM 审批自己的 brief | BLOCKED | toast `BLOCKED — ROLE_DENIED: Only the desk can approve` |
| 布局 1500×960 | 无溢出 | 表格 714/714 px，KPI 无截断 |

工具备注：Playwright 的 `click()` 在节点被处理器同步重渲染时会超时（自动化工具问题，非应用问题），改用页面内 `el.click()`；触发的是同一组事件处理器。

## 说明

- 第一行是从真实运行回填；数字来自 `results/latest.json`，不是手写。
- 真实模型 track **单独标记**：在收集到真实样本之前不得写成“通过”。
- 不把“测试通过”写成“用户会使用”：adoption 没有测，见 [../pilot-plan.md](../pilot-plan.md)。
- 构建期间还抓到两个非 eval 覆盖的 bug：`String.replace` 的 `$'` 替换模式破坏了 bundle（build.mjs 已改用函数 replacer 并加语法检查）；`replaceChildren(null)` 渲染出字符串 "null"（已过滤）。两者都属于“AI 产出验证”的实例，不是 engine 问题。
- 2026-12-21 第三个（[FC-0007](../../../../eval/failure-cases.md)）：engine 发布的 `$m` fact 文本没除以 1e6。这次 eval 是全绿的——没有任何 case 断言这个字段；靠人工通读 facts 发现。补了 E15 + M27。
- **浏览器 smoke 只在 2026-12-20 的构建（sha256 `d9a79f52…`）上跑过。** 此后的重建均未重跑：`f8ef1167…`（`$m` 格式化修复，改动在 `engine.js`，由 E15 覆盖）、`cae7a795…`（buildPrompt 加 self-check 行，validator 与 UI 交互未变）。重跑之前，不要把上表当作当前构建的证据。
