# DTsanity in agentic workflows

Five ways to use DTsanity where AI agents work on design tokens. Each is optional, and they can be combined. You, your agent or your CI runs it. It measures the token files; your design system's own rules come first, and a person makes the design decisions.

## Check an agent's own change

Use it whenever an agent edits token files.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-own-change-dark.png">
  <img src="images/agent-own-change-light.png" title="Check an agent’s own change. An agent has its tokens checked before and after a change, and again after every fix. Where the rules don’t say what to do, it asks a human and goes on from the decision." alt="Check an agent’s own change. An agent has its tokens checked before and after a change, and again after every fix. Where the rules don’t say what to do, it asks a human and goes on from the decision. Diagram: The agent gives DTsanity the tokens before and after its change and gets the findings back. Open questions go to a human, whose decision returns to the agent.">
</picture>

The number of findings alone can mislead. In one test, we pointed the text of a danger button at a lighter red: the total didn't change, but the button's text no longer had enough contrast in two themes. That's why the agent compares the findings themselves, before and after.

## Gate a pull request

Use it to check every change to token files, whether an agent or a person made it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-pull-request-dark.png">
  <img src="images/agent-pull-request-light.png" title="Gate a pull request. An agent opens a pull request, and DTsanity checks the tokens before and after it. A human approves it from the findings, or returns what needs fixing to the agent." alt="Gate a pull request. An agent opens a pull request, and DTsanity checks the tokens before and after it. A human approves it from the findings, or returns what needs fixing to the agent. Diagram: One loop. The pull request goes from the agent to DTsanity, the findings, before and after, go to a human, and what needs fixing goes back to the agent.">
</picture>

If your system has no findings, the command's exit code is enough: 0 passes, 1 stops. If it already has some, have your CI or the agent compare the findings before and after, or every pull request will stop. A finding that got better, such as one that now fails in one theme and not two, also shows up as changed, so have the comparison point it out and let a person see both versions.

## Give a reviewer evidence

Use it when one agent reviews another's work, so the review starts from measurements and not only from the author's own account.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-review-dark.png">
  <img src="images/agent-review-light.png" title="Give a reviewer evidence. A reviewer agent weighs DTsanity’s findings and the author agent’s explanation, round by round. The author agent then brings the reviewed change to a human, and takes back the response." alt="Give a reviewer evidence. A reviewer agent weighs DTsanity’s findings and the author agent’s explanation, round by round. The author agent then brings the reviewed change to a human, and takes back the response. Diagram: An author-reviewer agent system encloses an author agent, DTsanity and a reviewer agent. The author agent gives the design tokens set to DTsanity and its explanation to the reviewer agent, DTsanity gives the reviewer agent the findings, and the reviewer agent returns what needs fixing to the author agent. The author agent gives a human the reviewed change, and the human’s response goes back to the author agent.">
</picture>

## Clean up an existing system

Use it when a system already has many findings. A part is one of those in DTsanity's summary, such as contrast or typography. It doesn't have to reach zero findings for you to approve it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-cleanup-dark.png">
  <img src="images/agent-cleanup-light.png" title="Clean up an existing system. An agent refines one part in rounds, as a change can leave findings or cause new ones. Once a human approves the part, the agent goes on to the next." alt="Clean up an existing system. An agent refines one part in rounds, as a change can leave findings or cause new ones. Once a human approves the part, the agent goes on to the next. Diagram: Two loops that meet at the agent. The agent gives DTsanity the design tokens set and gets the findings, for as many rounds as the part needs. It then gives a human the refined part, and gets approval, or what to refine. Once approved, it goes on to the next part.">
</picture>

## Check before the build

Use it when your tokens are built into code with Style Dictionary or a similar tool.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/agent-build-dark.png">
  <img src="images/agent-build-light.png" title="Check before the build. An agent has its tokens checked, and fixes them in rounds until they pass. It then sends the tokens that pass to Style Dictionary, and the build comes back to it." alt="Check before the build. An agent has its tokens checked, and fixes them in rounds until they pass. It then sends the tokens that pass to Style Dictionary, and the build comes back to it. Diagram: DTsanity, the agent and Style Dictionary, one above the other, with two loops that meet at the agent. Above, the agent gives DTsanity the design tokens set and gets the findings back, until the tokens pass. Below, the agent gives Style Dictionary the tokens that pass and gets back the built code, or build errors.">
</picture>

Style Dictionary reads DTCG files and stops on references that are broken or circular, but it builds values as they are. In a test with Style Dictionary 5.8, a color of `#12` and a size of `12 apples` went straight into the CSS. DTsanity reports both, and checks contrast, tiers and the rest, so the agent fixes them before the build.

## Where it doesn't fit

- **Choosing which token to use.** That is intent, and it belongs to your system.
- **Checking components or CSS.** It reads token files only.
- **Proving the design is right.** DTsanity checks how your tokens work together, not the design they drive.

## Set up your agent

Add this to your project's `AGENTS.md` or `CLAUDE.md`:

```markdown
When you change design token files, check them with `npx --yes @avinvadas/dtsanity@latest report path/to/tokens --json`,
once before the change and once after. Resolve or decline, with a reason, the findings your change caused.
Run `npx --yes @avinvadas/dtsanity@latest --help` first: it has instructions for agents.
Our design system's rules come first. Ask before running `fix`, changing the check's settings or making a design decision.
```

The full instructions for agents are in the [npm package's README](../npm-package/README.md#for-ai-agents).
