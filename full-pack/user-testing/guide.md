# 10-minute user test guide

*Purpose: find out whether a finance/sales-literate person understands the tool in one minute and would use it before a real meeting. Not a sales pitch. Do not defend the design; write down what they say.*

## Before you start

- 2–3 people with a finance, sales, or front-office-adjacent background. Colleagues, former colleagues, AI-club members with business roles.
- 10 minutes each, one at a time, on a call or in person with screen share. Record by written notes only (ask before recording audio).
- Open `dist/client-scenario-studio.html` before the call and check the red banner is visible.
- Tell them: "Everything is simulated; there is no client or bank data here."

## Script

**0:00–1:00 — Set the scene (read aloud)**

> "Imagine you're an RM preparing for a client meeting tomorrow. You want to know what the portfolio does if rates go up fifty or credit widens a hundred, which positions drive it, and three sentences you could say. This tool is one way to do that. Please use it as if I wasn't here and think out loud."

**1:00–4:00 — Tasks (do not help unless they are stuck for 60 seconds)**

1. Run the +50bp rates scenario for the first client. Ask: *"What did the portfolio do, and which position drove it?"*
2. Switch to the combined rates + credit scenario. Ask: *"Is this what you expected? What surprises you?"*
3. Show them the "Custom (bounded)" scenario and ask them to try a 500bp move. Ask: *"What just happened, and is that the right behaviour?"*
4. Ask them to click "Export approved brief" right away. Ask: *"Why did that fail? Is that annoying or reassuring?"*

**4:00–6:00 — Narrative and validation**

5. Switch to the "LLM draft" tab, click "Copy LLM prompt". Explain in one sentence: *the prompt is pasted into an approved model, the draft comes back here.* Paste this prepared draft for them:

   `Under the combined shock the portfolio loses $12.5m (-9.6%). DV01 is $65,772 per bp. This is guaranteed to recover next quarter.`

   Click **Validate draft**. Ask: *"What would you want to happen if a model wrote this?"*

**6:00–8:00 — Approval**

6. Back to "Template draft", Validate, Create brief, Request desk approval, switch role to Desk, Approve, Export. Ask: *"In your world, who should be the second pair of eyes? Is two-step approval realistic or too slow?"*

**8:00–10:00 — Debrief (the only part that matters)**

Ask, in this order, and write the answers verbatim:

1. What did you understand this tool does after the first minute?
2. Where did you hesitate or want to do something it didn't allow?
3. Would you use this before a real meeting? What would stop you?
4. What is the biggest risk you see if this were real?
5. What is one thing you would remove?

Thank them. Do not argue. Do not pitch.

## After each session

Fill one row in [feedback-log.md](feedback-log.md) within 10 minutes, while you remember the exact words. Mark anything you changed in the design because of their feedback.
