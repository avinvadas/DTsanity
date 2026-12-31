# DTsanity in agentic workflows

Five ways to use DTsanity where AI agents work on design tokens. Each is optional, and they can be combined. You, your agent or your CI runs it. It measures the token files; your design system's own rules come first, and a person makes the design decisions.

A change to design tokens reaches every product that uses them, so the agent works in a copy and leaves your files as they are. When it's done, it opens the before and after in your browser if a color looks different. There you can keep each change, put the original back or adjust it yourself, and hand the result back. The agent reads your changes back to you, so you can correct it or explain, and carries on from your version. Then it tells you, in five short lines at most, what got better, what got worse and what stays unfixed, and what to answer. It asks once, for the whole change, not for each token. If you say yes, it saves the change on a new git branch, so the branch you were on keeps your originals; without git, it saves the original folder under a new name first. It pushes only if you ask. If you say no, there's nothing to undo.

The safe fixes DTsanity makes itself, with `dtsanity fix`, can also be undone after they're written: `dtsanity undo` puts your files back.

Under each workflow is a prompt to paste into your agent. The prompts assume you have installed DTsanity in your project first (`npm install --save-dev @avinvadas/dtsanity`): the agent runs only that copy, and never installs or downloads DTsanity itself. It finds the rest in your project, such as where the tokens are and which CI you use, and asks where it can't tell.

<br>

---

## Check an agent's own change

Use it whenever an agent edits token files.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-own-change-dark.png">
  <img src="images/agent-own-change-light.png" title="Check an agent’s own change. An agent has its tokens checked before and after a change, and again after every fix. Where the rules don’t say what to do, it asks a human and goes on from the decision." alt="Check an agent’s own change. An agent has its tokens checked before and after a change, and again after every fix. Where the rules don’t say what to do, it asks a human and goes on from the decision. Diagram: The agent gives DTsanity the tokens before and after its change and gets the findings back. Open questions go to a human, whose decision returns to the agent.">
</picture>

The number of findings alone can mislead. In one test, we pointed the text of a danger button at a lighter red: the total didn't change, but the button's text no longer had enough contrast in two themes. That's why the agent compares the findings themselves, before and after.

Findings don't show how a change looks. Where a color changes, the agent also opens the before and after in your browser. You keep, put back or adjust each change there, and hand it back to the agent. Your files change only once you approve.

**What you'll be asked:** Before it saves anything, the agent shows you the lines it wants to add to its instructions file. You answer yes, or say what to change. Your tokens aren't touched.

<details>
<summary>Prompt to set it up with your agent</summary>

```text
Set up this project so you check design token files with DTsanity whenever you change them.

1. Check that DTsanity is installed in this project: run `npx --no -- dtsanity --version`. If it isn't, stop and ask me to install it. Never install or download it yourself.
2. Find the design token files in this project. If they're in more than one place, or you can't tell which files are tokens, ask me.
3. Run `npx --no -- dtsanity --help` and read its section for AI agents.
4. Add these lines to the project's agent instructions (AGENTS.md, CLAUDE.md, or the file this project already uses), with the real token folder in place of path/to/tokens:

   When you change design token files, check them with DTsanity, installed in this project:
   `npx --no -- dtsanity report path/to/tokens --json`, once before the change and once after.
   Resolve or decline, with a reason, the findings your change caused.
   Don't edit the token files directly: other products use them. Work in a copy of the folder, outside it, and check that copy.
   When all your edits are done, ask the person you work with once.
   If a color looks different, first run `npx --no -- dtsanity compare path/to/copy --with path/to/tokens --review`: it opens the before and after in their browser, and waits. path/to/copy is the copied tokens folder itself.
   There they keep, put back or adjust each change, and hand their version back into the copy. This can take a while: run it in the background or with your longest time limit, and leave the copy alone until it ends. Keeping it running is up to you: if it stops before they hand back, run the same command again, and their page picks it up with nothing lost.
   If the page doesn't open because your change causes new problems, correct only those in the copy, and run it again. Can't one be avoided, or did they ask for it? Run it again without changing the copy: the page opens and shows it to them.
   While it waits, send one line on what you changed, then: "Your turn, in the browser. Click 'Hand back to agent' when you're done." Ask nothing yet, and save the rest for after.
   If it lists themes the page can't show, tell them which, and what changes there.
   If they changed anything, check the copy again. Then read their changes back, with any new problem one causes, and ask: "Did I get this right?" Never change a choice of theirs yourself.
   Then say what you changed and that their files are untouched, what got better, what got worse, what stays unfixed and why, and how to go back.
   Don't fix what they accepted, or what was still open, unless they ask. Once their yes is carried out, say it's finished, and start no further round.
   Keep every message to five short lines at most, plus the question. If it doesn't fit, keep what got worse and what they have to decide, and offer the rest as details.
   Use plain words, for a designer as much as a developer. Leave token names, ratios and file lists out, and offer them.
   Whenever you wait for the person, end with one question and say what each answer does, such as: "Save these changes on a new branch? Type yes to do it, or no to leave your files as they are."
   When you've finished and need nothing from them, end by saying that, and what they can do next.
   Save the changes only after their yes, and only if their files haven't changed since you copied them. If they say no, leave them as they are.
   Never overwrite the only version of the originals. In a git project, start a new branch, write the changes there and commit only the token files you changed; don't commit to the branch they were on, and don't merge. Without git, first save the original folder under a new name, outside the token folder. Do otherwise only if the person tells you to.
   Push only if they ask, and then push the new branch, never the main one. Say where the changes are.
   Run `npx --no -- dtsanity --help` first: it has instructions for agents.
   Never install or download DTsanity yourself. If the command isn't found, stop and ask.
   Our design system's rules come first. Ask before running `fix`, changing the check's settings or making a design decision.

5. Run the check once and tell me how many findings the tokens have today, by part. Don't fix anything.

Show me the change to the instructions file before you save it. Don't commit.

Write to me in plain words, in five short lines at most, plus the question: I may be a designer and not a developer. Whenever you need something from me, end with one question and say what each answer does. When you've finished and need nothing from me, end by saying that, and what I can do next.
```

</details>

<br>

---

## Gate a pull request

Use it to check every change to token files, whether an agent or a person made it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-pull-request-dark.png">
  <img src="images/agent-pull-request-light.png" title="Gate a pull request. An agent opens a pull request, and DTsanity checks the tokens before and after it. A human approves it from the findings, or returns what needs fixing to the agent." alt="Gate a pull request. An agent opens a pull request, and DTsanity checks the tokens before and after it. A human approves it from the findings, or returns what needs fixing to the agent. Diagram: One loop. The pull request goes from the agent to DTsanity, the findings, before and after, go to a human, and what needs fixing goes back to the agent.">
</picture>

If your system has no findings, the command's exit code is enough: 0 passes, 1 stops. If it already has some, have your CI or the agent compare the findings before and after, or every pull request will stop. A finding that got better, such as one that now fails in one theme and not two, also shows up as changed, so have the comparison point it out and let a person see both versions.

A CI job can't open your browser. To see how the change looks before you approve it, check out the pull request's branch and run `npx --no -- dtsanity compare path/to/tokens --with main`, with your base branch in place of `main`.

**What you'll be asked:** The agent shows you the new CI check before it adds it. You answer yes, or say what to change. Your tokens aren't touched.

<details>
<summary>Prompt to set it up with your agent</summary>

```text
Add a check to this project's CI that runs DTsanity on every pull request that changes design token files.

1. Check that DTsanity is in this project's development dependencies and lock file. If it isn't, stop and ask me to add it. Never add, install or download it yourself.
2. Find the design token files and the CI this project uses. If there's no CI, or you can't tell which files are tokens, ask me.
3. Run `npx --no -- dtsanity --help` and read its section for AI agents.
4. Add a job that runs only when token files change. It installs the project's dependencies from the lock file, the way the project's other jobs do, and runs
   `npx --no -- dtsanity report path/to/tokens --json`
   on the pull request's base and on its head, saving each output outside the token folder, then compares the two by `rule` and `line`.
5. The job fails only when the head has a counted finding (`"counted": true`) that the base doesn't. Don't use the exit code alone: it stays 1 while any finding remains, so a system that already has findings would stop every pull request.
6. When the same rule is reported for the same tokens in both, say whether it got worse or better. One that only got better doesn't fail the job.
7. Write the new and changed findings where the pull request's author will see them, such as a comment or the job summary, with each finding's text as DTsanity gives it.
   Add the command that shows a person the change in their browser, to run on the pull request's branch: `npx --no -- dtsanity compare path/to/tokens --with <base branch>`.

The job needs no secrets and no write access. Don't change the check's settings or any token file. Show me the job before you add it, and don't commit or push.

Write to me in plain words, in five short lines at most, plus the question: I may be a designer and not a developer. Whenever you need something from me, end with one question and say what each answer does. When you've finished and need nothing from me, end by saying that, and what I can do next.
```

</details>

<br>

---

## Give a reviewer evidence

Use it when one agent reviews another's work, so the review starts from measurements and not only from the author's own account.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-review-dark.png">
  <img src="images/agent-review-light.png" title="Give a reviewer evidence. A reviewer agent weighs DTsanity’s findings and the author agent’s explanation, round by round. The author agent then brings the reviewed change to a human, and takes back the response." alt="Give a reviewer evidence. A reviewer agent weighs DTsanity’s findings and the author agent’s explanation, round by round. The author agent then brings the reviewed change to a human, and takes back the response. Diagram: An author-reviewer agent system encloses an author agent, DTsanity and a reviewer agent. The author agent gives the design tokens set to DTsanity and its explanation to the reviewer agent, DTsanity gives the reviewer agent the findings, and the reviewer agent returns what needs fixing to the author agent. The author agent gives a human the reviewed change, and the human’s response goes back to the author agent.">
</picture>

**What you'll be asked:** The agent shows you the reviewer's instructions before it saves them. You answer yes, or say what to change. Your tokens aren't touched.

<details>
<summary>Prompt to set it up with your agent</summary>

```text
Set up a reviewer agent that reviews changes to this project's design token files with DTsanity's findings as evidence.

1. Check that DTsanity is installed in this project: run `npx --no -- dtsanity --version`. If it isn't, stop and ask me to install it. Never install or download it yourself.
2. Find the design token files. If you can't tell which files are tokens, ask me.
3. Set up the reviewer the way your agent tool defines other agents or roles. If you're not sure how, ask me.
4. Give the reviewer these instructions:

   You review changes to design token files. You don't edit files.
   For each change, run `npx --no -- dtsanity report path/to/tokens --json` on the version before the change
   and on the change, saving each output outside the token folder, and compare them by `rule` and `line`.
   Never install or download DTsanity yourself. If the command isn't found, stop and ask.
   Read the author's explanation next to the findings the change caused. Our design system's rules come first:
   accept a declined finding when the author names the rule of the system that prevails, and ask for a fix when they don't.
   A finding that only got better needs no fix. Return what needs fixing to the author, finding by finding, until nothing is left.
   Then tell the author the change is ready for a person to approve. The author works in a copy of the token folder. If any color looks different,
   the author first runs `npx --no -- dtsanity compare path/to/copy --with path/to/tokens --review`: the person sees the before and after in their browser,
   keeps, puts back or adjusts each change, and hands it back. If the page doesn't open because the change causes new problems, the author corrects only those and runs it again; one that can't be avoided, or was asked for, is left: run again without changing the copy, and the page opens and shows it. While they're on the page, the author only tells them it's their turn there, and asks nothing yet. If the command lists themes the page can't show, the author tells them which, and what changes there. If they changed anything, the author reads that back to them and asks if it's right.
   Then the author asks once, in five short, plain lines at most: what got better, what got worse, what stays unfixed and why, and what each answer does.
   Nothing is saved before their yes. The author then never overwrites the only version of the originals: in a git project, the changes go on a new branch, or on the one already open for this change, and are pushed only if the person asks; without git, the original folder is first saved under a new name. The author does otherwise only if the person says so. Nobody then fixes what the person accepted, or what was still open, unless they ask.

5. Tell me how to ask for a review, and run one on the last change to the token files, if there is one.

Show me the reviewer's setup before you save it. Don't commit.

Write to me in plain words, in five short lines at most, plus the question: I may be a designer and not a developer. Whenever you need something from me, end with one question and say what each answer does. When you've finished and need nothing from me, end by saying that, and what I can do next.
```

</details>

<br>

---

## Clean up an existing system

Use it when a system already has many findings. A part is one of those in DTsanity's summary, such as contrast or typography. It doesn't have to reach zero findings for you to approve it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-cleanup-dark.png">
  <img src="images/agent-cleanup-light.png" title="Clean up an existing system. An agent refines one part in rounds, as a change can leave findings or cause new ones. Once a human approves the part, the agent goes on to the next." alt="Clean up an existing system. An agent refines one part in rounds, as a change can leave findings or cause new ones. Once a human approves the part, the agent goes on to the next. Diagram: Two loops that meet at the agent. The agent gives DTsanity the design tokens set and gets the findings, for as many rounds as the part needs. It then gives a human the refined part, and gets approval, or what to refine. Once approved, it goes on to the next part.">
</picture>

**What you'll be asked:** The agent asks which part to start with, such as contrast. It works in a copy, shows you the before and after, and asks for a yes or a no before it saves each part, on a new branch if your project uses git.

<details>
<summary>Prompt to set it up with your agent</summary>

```text
Help me clean up the findings DTsanity reports on this project's design token files, one part at a time.

1. Check that DTsanity is installed in this project: run `npx --no -- dtsanity --version`. If it isn't, stop and ask me to install it. Never install or download it yourself.
2. Find the design token files. If you can't tell which files are tokens, ask me.
3. Run `npx --no -- dtsanity --help` and read its section for AI agents.
4. Run `npx --no -- dtsanity path/to/tokens` and show me the summary by part. Ask me which part to start with.
5. Work in a copy of the token folder, outside it, and leave the real files as they are.
   For that part, work in rounds. Read `npx --no -- dtsanity report <part> path/to/copy`, change the copy by our design system's own rules,
   then run the check again on the whole system: a change in one part can cause findings in another. Compare each round with the one before.
6. When a round brings no improvement, stop. If any color looks different, open the before and after in my browser with `npx --no -- dtsanity compare path/to/copy --with path/to/tokens --review`, and wait: I may put changes back or adjust them there. If the page doesn't open because your change causes new problems, correct only those and run it again; if one can't be avoided, run it again without changing the copy, and the page shows it to me. While I'm on the page, only tell me it's my turn there, and ask nothing yet. If it lists themes the page can't show, tell me which, and what changes there.
   Leave the copy alone until I hand it back. If I changed anything, read my changes back to me and ask if you got them right. Never change a choice of mine yourself, or fix what I accepted, unless I ask.
   Then tell me what got better, what got worse, what remains and why, and anything that needs a design decision.
7. Once I approve the part, save it, if my files haven't changed since you copied them, and go on to the next part. A part doesn't have to reach zero findings.
   Never overwrite the only version of the originals. In a git project, start one new branch for this clean-up, write the approved parts there and commit only the token files you changed. Don't commit to the branch I was on, don't merge, and push only if I ask, and then only the new branch. Without git, first save the original folder under a new name, outside the token folder. Do otherwise only if I tell you to.

Ask before running `fix`, changing the check's settings or making a design decision. Don't rename or delete tokens to make a finding go away.

Write to me in plain words, in five short lines at most, plus the question: I may be a designer and not a developer. Whenever you need something from me, end with one question and say what each answer does. When you've finished and need nothing from me, end by saying that, and what I can do next.
```

</details>

<br>

---

## Check before the build

Use it when your tokens are built into code with Style Dictionary or a similar tool.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-build-dark.png">
  <img src="images/agent-build-light.png" title="Check before the build. An agent has its tokens checked, and fixes them in rounds until they pass. It then sends the tokens that pass to Style Dictionary, and the build comes back to it." alt="Check before the build. An agent has its tokens checked, and fixes them in rounds until they pass. It then sends the tokens that pass to Style Dictionary, and the build comes back to it. Diagram: DTsanity, the agent and Style Dictionary, one above the other, with two loops that meet at the agent. Above, the agent gives DTsanity the design tokens set and gets the findings back, until the tokens pass. Below, the agent gives Style Dictionary the tokens that pass and gets back the built code, or build errors.">
</picture>

Style Dictionary turns the tokens into code for each platform. DTsanity checks them first, from their format and values to contrast and tiers, so the agent fixes what it finds before the build.

**What you'll be asked:** The agent shows you the change to the build before it saves it. You answer yes, or say what to change. Your tokens aren't touched.

<details>
<summary>Prompt to set it up with your agent</summary>

```text
Add a DTsanity check to this project's design token build, so the build runs only on tokens that pass.

1. Check that DTsanity is in this project's development dependencies and lock file. If it isn't, stop and ask me to add it. Never add, install or download it yourself.
2. Find the design token files and the step that builds them into code, such as a Style Dictionary build or a package script. If you can't find it, ask me.
3. Run `npx --no -- dtsanity --help` and read its section for AI agents.
4. Run `npx --no -- dtsanity report path/to/tokens --json` once now and save its output in the project, next to the build's own configuration, as the findings we accept today.
5. Add a step right before the build that runs the same command and compares its output with the saved one by `rule` and `line`.
   It stops the build only when there's a counted finding (`"counted": true`) that isn't in the saved file, and says which.
   Don't use the exit code alone: it stays 1 while any finding remains.
6. Leave the build command itself as it is.
7. Tell me how to update the saved findings when we accept new ones, and that a person should decide when to do it.

Don't change the check's settings or any token file. Show me the changes before you save them, and don't commit.

Write to me in plain words, in five short lines at most, plus the question: I may be a designer and not a developer. Whenever you need something from me, end with one question and say what each answer does. When you've finished and need nothing from me, end by saying that, and what I can do next.
```

</details>

<br>

---

## Where it doesn't fit

- **Choosing which token to use.** That is intent, and it belongs to your system.
- **Checking components or CSS.** It reads token files only.
- **Proving the design is right.** DTsanity checks how your tokens work together, not the design they drive.

<br>

---

## Set up your agent

Add this to your project's `AGENTS.md` or `CLAUDE.md`:

```markdown
When you change design token files, check them with DTsanity, installed in this project:
`npx --no -- dtsanity report path/to/tokens --json`, once before the change and once after.
Resolve or decline, with a reason, the findings your change caused.
Don't edit the token files directly: other products use them. Work in a copy of the folder, outside it, and check that copy.
When all your edits are done, ask the person you work with once.
If a color looks different, first run `npx --no -- dtsanity compare path/to/copy --with path/to/tokens --review`: it opens the before and after in their browser, and waits. path/to/copy is the copied tokens folder itself.
There they keep, put back or adjust each change, and hand their version back into the copy. This can take a while: run it in the background or with your longest time limit, and leave the copy alone until it ends. Keeping it running is up to you: if it stops before they hand back, run the same command again, and their page picks it up with nothing lost.
If the page doesn't open because your change causes new problems, correct only those in the copy, and run it again. Can't one be avoided, or did they ask for it? Run it again without changing the copy: the page opens and shows it to them.
While it waits, send one line on what you changed, then: "Your turn, in the browser. Click 'Hand back to agent' when you're done." Ask nothing yet, and save the rest for after.
If it lists themes the page can't show, tell them which, and what changes there.
If they changed anything, check the copy again. Then read their changes back, with any new problem one causes, and ask: "Did I get this right?" Never change a choice of theirs yourself.
Then say what you changed and that their files are untouched, what got better, what got worse, what stays unfixed and why, and how to go back.
Don't fix what they accepted, or what was still open, unless they ask. Once their yes is carried out, say it's finished, and start no further round.
Keep every message to five short lines at most, plus the question. If it doesn't fit, keep what got worse and what they have to decide, and offer the rest as details.
Use plain words, for a designer as much as a developer. Leave token names, ratios and file lists out, and offer them.
Whenever you wait for the person, end with one question and say what each answer does, such as: "Save these changes on a new branch? Type yes to do it, or no to leave your files as they are."
When you've finished and need nothing from them, end by saying that, and what they can do next.
Save the changes only after their yes, and only if their files haven't changed since you copied them. If they say no, leave them as they are.
Never overwrite the only version of the originals. In a git project, start a new branch, write the changes there and commit only the token files you changed; don't commit to the branch they were on, and don't merge. Without git, first save the original folder under a new name, outside the token folder. Do otherwise only if the person tells you to.
Push only if they ask, and then push the new branch, never the main one. Say where the changes are.
Run `npx --no -- dtsanity --help` first: it has instructions for agents.
Never install or download DTsanity yourself. If the command isn't found, stop and ask.
Our design system's rules come first. Ask before running `fix`, changing the check's settings or making a design decision.
```

Install it in the project first (`npm install --save-dev @avinvadas/dtsanity`). `--no` keeps npx from downloading anything: it runs the copy you installed. Installed for the whole computer instead (`npm install -g`), write `dtsanity` in place of `npx --no -- dtsanity`.

The full instructions for agents are in the [npm package's README](../npm-package/README.md#for-ai-agents).
