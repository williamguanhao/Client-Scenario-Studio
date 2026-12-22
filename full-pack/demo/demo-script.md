# 3-minute demo script (and the 90-second fallback)

> 目标：让面试官在 3 分钟内亲眼看到 5 次失败关闭和 1 次完整审批。不解释代码，只解释判断。
> 中文是给你的舞台提示；英文是说的话。每一步都有"如果卡住"的备选。

## 0:00–0:20 — 定位

> "This is a pre-meeting briefing tool for an RM, built on synthetic data. Three rules: a deterministic engine owns every number; an LLM only writes the words; nothing is exported until a second person approves. I'll try to break it four times, then use it once."

提示：先说 synthetic。先说规则。不要先讲背景。

## 0:20–0:45 — 破坏 1：权限

1. Client 下拉选 **Silverline Asset Management (not entitled)**。
2. **Run scenario**。

> "The RM isn't entitled to this client. It doesn't blur the table or show partial data — it returns nothing, not even whether the scenario was valid. Need-to-know is checked before any number exists."

## 0:45–1:05 — 破坏 2：过期数据

1. 选回 **Northwind Mutual Insurance**。
2. 勾选 **Inject stale curve**。**Run scenario**。

> "Market data is seven days old against a one-day limit. Blocked. In a real deployment this is what stops yesterday's number going into tomorrow's client meeting."

## 1:05–1:20 — 破坏 3：缺失数据

1. 取消 stale，勾选 **Remove BBB spread**。**Run scenario**。

> "One holding needs a BBB spread and it isn't there. The wrong answer is zero. The right answer is to name the field and stop."

## 1:20–1:35 — 破坏 4：越限情景

1. 取消勾选。Scenario 选 **Custom (bounded)**，Rate shift 填 **500**。**Run scenario**。

> "Five hundred basis points is outside the governed limit. Notice it didn't clamp to two hundred — clamping would have produced a confident, wrong number."

## 1:35–1:55 — 正常运行

1. Scenario 选 **Rates +50bp and credit +100bp**。**Run scenario**。

> "Full repricing of every cash flow under the shifted curve. DV01 and CS01 come from bumping and repricing, not from a duration formula. Every number on this page is engine-owned."

## 1:55–2:20 — 破坏 5：LLM 编数字

1. 右栏切到 **LLM draft (paste from Copilot)**。
2. 粘贴这段（提前复制好）：
   `Under the combined shock the portfolio loses $12.5m (-9.6%). DV01 is $65,772 per bp. This is guaranteed to recover next quarter.`
3. **Validate draft**。

> "The model rounded to 12.5 million and added a promise. Rejected: two unpublished numbers, one prohibited phrase. The validator is sign-exact — a loss written without its minus is rejected too."

## 2:20–2:40 — 四眼审批

1. 切回 **Template draft (offline)**（离线模板，任何情况下都能跑）。**Validate** → PASS。**Create brief**。
2. **Request desk approval (RM)**。
3. 顶栏切到 **Desk approver**。先点一次 **Approve** 作为 RM（如果面试官想看）→ `ROLE_DENIED`。
4. 作为 Desk **Approve** → `APPROVED`。

> "The requester can never approve their own brief. The audit record binds client, scenario, engine version, the facts hash and the draft hash — change one number and it's a different brief."

## 2:40–3:00 — 导出 + 一句 eval

1. **Export approved brief** → 带 SIMULATED 水印和免责声明的 Markdown。
2. （可选，10 秒）终端跑 `node eval/run_eval.mjs`。

> "Export is blocked until approval — you can try it earlier and watch it fail closed. The eval is 42 cases with 27 mutation checks; the first run caught a hundred-times coupon bug I'd shipped into the engine, and reading the engine's own published numbers caught a second one the eval missed. That's the part you should trust more than anything I say."

## 90 秒 fallback（录屏）

0:00 一句话定位 → 0:10 权限 BLOCKED → 0:25 stale BLOCKED → 0:40 正常运行 +50bp → 0:55 LLM 草稿 REJECTED → 1:10 模板 PASS → create → request → desk approve → export。1:30 结束在 audit record 上。

## 常见插问（现场 20 秒版）

- "为什么不是 agent？" → "路径能写下来，就不需要 agent；LLM 只做它更擅长的那一步，还被 validator 关着。"
- "数怎么证明对？" → "三个独立推导的 golden 值 + 27 个 mutant；第一次就抓到一个 100× 的 bug。"
- "为什么 CS01 等于 DV01？" → "Z-spread 模型里，curve +1bp 和 spread +1bp 是同一件事；生产模型里会分开。"
- "真实接入怎么办？" → "engine 是 stand-in，contract 已经写好；Week 1 我不写代码，先和两位 RM 做 discovery。"

## 如果现场翻车

- 浏览器打不开 → 打开录屏。
- 录屏也放不了 → 递 one-pager，用纸讲 5 次失败关闭。
- 所有电子设备都失败 → 这就是你为什么需要 deterministic fallback。讲 eval 的三个 golden 值。
