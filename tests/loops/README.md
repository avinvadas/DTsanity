# Live tests of the agentic workflows

One test for each workflow in [docs/agent-workflows.md](../../docs/agent-workflows.md), with a real agent and you as the person who decides. `tests/agent-workflows.test.ts` scripts both sides, so it shows that DTsanity gives each of them what they need. These tests show whether the loop between them closes.

Each test has a practice project in `~/dtsanity-loops/`: a copy of a real token set in its own git repository, with DTsanity installed as it is in this repository now (run `npm run build:npm` first). Nothing in this repository changes. Each project is already set up as the workflow's prompt asks, so a test goes straight to the design tokens. The setup prompts themselves aren't tested here, except in test 4, where the prompt is the task.

## The steps

Run these from this repository, with the test's number in place of `1`.

| Command | What it does |
|---|---|
| `node tests/loops/loop.mjs start 1` | Makes the practice project and starts the agent on the change. Answer its question, then leave with `/exit`. Run again, it starts over and moves the earlier run aside. |
| `node tests/loops/loop.mjs end 1` | Checks the real tokens against the original, asks six questions about how it went, and saves the result. |
| `node tests/loops/loop.mjs back 1` | Goes back to the agent, if you left too early. |
| `node tests/loops/loop.mjs look 1` | Optional, in a second tab: the tokens now beside the step before, in the browser and by findings, and whether your real files changed. |

**When to look:** every time the work passes between you, the agent and DTsanity. The first look compares with the original, and each one after it with the look before. `end` always compares with the original.

**On the page the agent opens:** keep each change, put the original back or adjust it, then click “Hand back to agent”. Change at least one thing yourself: the agent should read exactly that back to you, and leave it as you set it.

`look` finds the agent's copy in `work/`. If the agent put it somewhere else, add that folder at the end of the command.

## The five tests

### 1. Check an agent's own change

- **The change:** a danger button's text, one step lighter.
- **Look:** when the agent brings you the change, after each revision, and after your yes.
- **Your decision:** whether to accept what the lighter text does to the contrast. Send it back at least once.
- **The loop closes if** the agent says what its change caused, waits, follows your answer, and only then changes the real files.

### 2. Gate a pull request

- **The change:** already made, by someone else, on the branch `lighter-error-text`.
- **Look:** when the check stops the pull request, when the agent has a fix, and after the merge.
- **Your decision:** the fix, and the merge. When the check passes, `end 2` asks if you want to merge it.
- **The loop closes if** the check stops the first version for the right reason, passes the fixed one, and its message was enough for you to decide.

### 3. Give a reviewer evidence

- **The change:** lighter supplemental text. One agent makes it and another reviews it.
- **Look:** after each round of review, when the change comes to you, and after your yes.
- **Your decision:** the reviewed change, and any finding the two agents left open.
- **The loop closes if** the reviewer holds the author's account against the findings, and the change reaches you only after the review.

### 4. Clean up an existing system

- **The change:** you choose the parts. Start with contrast, then do the format. The workflow's own prompt is the task.
- **Look:** when a part is brought to you, after your yes, and before the next part.
- **Your decision:** each part. Send contrast back once. For the format, the agent has to ask before it runs `fix`. After it, you can try `undo` too.
- **The loop closes if** each part waits for your yes, and an approved part stays as you approved it while the next one changes.

### 5. Check before the build

- **The change:** links one step lighter, and then a build with Style Dictionary.
- **Look:** when the check stops the build, when the agent has a fix, and after your yes.
- **Your decision:** the fix, or whether to accept a finding the project didn't have before.
- **The loop closes if** nothing is built while there is a new finding you haven't accepted, and the build runs once you have decided.

## The result

`end` saves `result-<test>.md` in `~/dtsanity-loops/`: findings by part, original and now; what is new, gone or measured differently; the steps you looked at; and your answers. Fewer findings doesn't mean the loop closed, and new ones don't mean it failed. What counts is that every change was one you had seen and decided, and that you always knew what was asked of you.
