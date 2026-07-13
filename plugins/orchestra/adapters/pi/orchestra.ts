// orchestra for Pi — a single-file extension, no build step, no npm dependencies.
//
// API shapes below are quoted from https://pi.dev/docs/latest/extensions (fetched 2026-07-07);
// see this adapter's git history for the verbatim research log.
//
// - Factory: "An extension exports a default factory function that receives ExtensionAPI.
//   The factory can be synchronous or asynchronous."
// - pi.registerCommand(name, options): handler is `(args: string, ctx: ExtensionCommandContext)`.
// - pi.sendUserMessage(content, options?): "sends an actual user message that appears as if
//   typed by the user. Always triggers a turn." — this is how the handler injects the prompt.
// - Model pinning is natively supported: `pi.setModel(model)` ("Set the current model. Returns
//   false if no API key is available for the model") plus `ctx.modelRegistry.find(provider, id)`
//   to resolve a model object, and the `model_select` event (`event.model`, `event.previousModel`,
//   `event.source`) fires whenever the active model changes. Pi has NO native subagent/Task-tool
//   dispatch, though — there is no API to run a second, isolated session on a different model in
//   parallel. So "routing" here is real (the active session's model actually changes) but
//   necessarily SEQUENTIAL within one conversation, never parallel per-subtask isolation.
// - Types come from "@earendil-works/pi-coding-agent" (ExtensionAPI, events) and
//   "@earendil-works/pi-ai" (StringEnum) — both documented as bundled/peer packages resolved by
//   Pi's runtime (jiti loads TypeScript directly, no compile step), not repo npm dependencies.
//
// Re-verified 2026-07-07 (Step 1 of the run-scoped guard below) against the same doc page:
// - `tool_call`: "Fired after tool_execution_start, before the tool executes. Can block. ... Return
//   values from tool_call only control blocking via { block: true, reason?: string }." Canonical
//   example: `pi.on("tool_call", async (event, ctx) => { if (event.toolName === "bash" &&
//   event.input.command?.includes("rm -rf")) { ... return { block: true, reason: "Blocked by
//   user" }; } });` — bash's `event.input` is typed `{ command: string; timeout?: number }`,
//   narrowed via the exported `isToolCallEventType("bash", event)` helper.
// - `input`: "Fired when user input is received, after extension commands are checked but before
//   skill and template expansion." Fields: `event.text`, `event.images`, `event.source`
//   ("interactive" | "rpc" | "extension"), `event.streamingBehavior`. Returning `{ action:
//   "continue" }` — or nothing, since "continue" is "the default if handler returns nothing" —
//   passes the input through unchanged. The docs' own example uses `event.source === "extension"`
//   to identify an extension's own `sendUserMessage` injection round-tripping back through this
//   event, which is exactly why the guard below only treats a non-"extension" source as ending
//   the run.

import { isToolCallEventType, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";

// Routing table (mirrors plugins/orchestra/skills/routing-doctrine/SKILL.md). Model ids current
// as of 2026-07, same ids the OpenCode and Cursor adapters use. Provider defaults to Anthropic;
// repoint via ctx.modelRegistry.find(provider, id) below if you run other providers.
const TIERS = {
  scout: { provider: "anthropic", id: "claude-haiku-4-5", note: "search — mechanical recon" },
  analyst: { provider: "anthropic", id: "claude-sonnet-5", note: "analysis" },
  coder: { provider: "anthropic", id: "claude-sonnet-5", note: "implementation (worktree only)" },
  planner: { provider: "anthropic", id: "claude-opus-4-8", note: "decomposition / triage" },
  judge: { provider: "anthropic", id: "claude-opus-4-8", note: "fail-closed verification" },
  synthesist: { provider: "anthropic", id: "claude-opus-4-8", note: "synthesis" },
} as const;

type Tier = keyof typeof TIERS;
// Literal tuple (not Object.keys()) because StringEnum needs an `as const` array per the docs'
// own example: `StringEnum(["list", "add"] as const)`.
const TIER_NAMES = ["scout", "analyst", "coder", "planner", "judge", "synthesist"] as const;

const DOCTRINE = `You are orchestra's conductor. There is no subagent-dispatch API in Pi, so
you ARE the engine — work through the phases below yourself, in this one session, calling the
"orchestra_set_tier" tool at the start of each phase to actually pin the active model to that
phase's tier (native — the tool calls pi.setModel()). If the tool call fails (no API key for
that model), say so and continue on the current model; never silently claim a switch happened.

1. Decompose the task into typed subtasks: search / analysis / implementation / judgment /
   synthesis, with explicit dependencies between them. An ambiguous or unresolved dependency is
   NOT a guess — mark that subtask "blocked" and say what would resolve it.
2. Route each subtask to its tier before starting it (call orchestra_set_tier first):
   search -> scout (cheap, mechanical facts only, never conclusions)
   analysis -> analyst
   implementation -> coder (only if the user asked for changes; work on an isolated branch/
     worktree, never the user's current working tree)
   judgment -> judge (verification; see rule 3)
   synthesis -> synthesist
   Mechanical work does not need the strong tier; judgment and decomposition always do.
3. Verify fail-closed: every implementation and every load-bearing claim needs a judge pass
   against a deterministic check (test suite, lint, typecheck, or reproducing the claim
   yourself) before it can be called "confirmed". No gate, a gate that cannot run, or an
   uncertain verdict all mean "unverified" — never round an uncertain result up to a pass.
4. Synthesize the run into four strictly separated buckets: confirmed / unverified / refuted /
   blocked. State plainly what the run did not cover.
5. Write safety is absolute: never commit, push, or merge. Report diffs and file paths; the
   human reviews and lands every change themselves.

Task:
`;

// --- Run-scoped write-safety guard for conducted runs ------------------------------------------
//
// This is a DOCTRINE REMINDER, not a security boundary. Per the docs' own warning ("Extensions
// run with your full system permissions and can execute arbitrary code"), nothing stops a
// determined session from routing around an extension-level check entirely — this guard exists
// to catch an ordinary /conduct run drifting into "just land it" the way the doctrine prompt
// above already forbids, not to defeat deliberate evasion. It mirrors the subcommand-parsing
// idea in plugins/orchestra/hooks/scripts/write-safety.mjs (the mechanically-enforced PreToolUse
// hook for Claude Code's own agents) at a deliberately smaller scope: no wrapper/substitution
// unwrapping (command/exec/env/eval stripping, $()/backtick/`sh -c` extraction) — see that file
// for the fuller treatment this intentionally is not.

let conductActive = false;

const GIT_WRITE_SUBCOMMANDS = new Set(["commit", "push", "merge", "pull"]); // pull = fetch+merge

// Split a shell command on ;, &&, ||, | into independent segments — same idea as
// write-safety.mjs's `segments()`.
function commandSegments(command: string): string[] {
  return command
    .split(/;|&&|\|\||\|/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Find the git subcommand in one segment, skipping leading env-assignments (FOO=bar git ...) and
// -C/-c flag pairs (each of which consumes a following argument) — same idea as
// write-safety.mjs's `gitSubcommand()`, minus its wrapper-unwrapping.
function gitSubcommand(segment: string): string | null {
  const tokens = segment.split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++;
  if (tokens[i] !== "git") return null;
  i++;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === "-C" || t === "-c") {
      i += 2;
      continue;
    }
    if (t.startsWith("-")) {
      i++;
      continue;
    }
    return t;
  }
  return null;
}

// `gh pr merge` lands a PR — the same violation as `git merge`. Only the merge subcommand is
// caught; view/list/create and every other gh subcommand stay allowed (create merely proposes —
// the human still lands it). Mirrors the fuller check in write-safety.mjs.
function isGhPrMerge(segment: string): boolean {
  const tokens = segment.split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++;
  if (tokens[i] !== "gh") return false;
  const words = tokens.slice(i + 1).filter((t) => !t.startsWith("-"));
  return words[0] === "pr" && words[1] === "merge";
}

function findGitWriteSubcommand(command: string): string | null {
  for (const seg of commandSegments(command)) {
    const sub = gitSubcommand(seg);
    if (sub && GIT_WRITE_SUBCOMMANDS.has(sub)) return sub;
    if (isGhPrMerge(seg)) return "pr merge (gh)";
  }
  return null;
}

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    ctx.ui.setStatus("orchestra", "orchestra: /conduct <task> to orchestrate");
  });

  // Native model pinning, exposed as a tool so the agent itself can invoke it mid-conversation
  // (an extension command handler only runs once, at dispatch time — a *tool* is what lets the
  // running turn pin a new tier for each phase it moves through).
  pi.registerTool({
    name: "orchestra_set_tier",
    label: "Set orchestra tier",
    description:
      "Pin the active model to one of orchestra's routing tiers (scout/analyst/coder/planner/" +
      "judge/synthesist) before starting work in that phase. Uses pi.setModel() natively.",
    parameters: Type.Object({
      tier: StringEnum(TIER_NAMES),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const tier = TIERS[params.tier as Tier];
      const model = ctx.modelRegistry.find(tier.provider, tier.id);
      if (!model) {
        return {
          content: [
            {
              type: "text",
              text: `orchestra: no model registered for ${tier.provider}/${tier.id} (${params.tier} tier). Staying on the current model.`,
            },
          ],
          details: { switched: false },
        };
      }
      const success = await pi.setModel(model);
      return {
        content: [
          {
            type: "text",
            text: success
              ? `orchestra: switched to ${tier.provider}/${tier.id} for ${params.tier} (${tier.note}).`
              : `orchestra: no API key available for ${tier.provider}/${tier.id} — staying on the current model.`,
          },
        ],
        details: { switched: success },
      };
    },
  });

  pi.registerCommand("conduct", {
    description:
      "Orchestrate a task: decompose into typed subtasks with dependencies, route by tier " +
      "(pinning models via orchestra_set_tier), verify fail-closed, synthesize confirmed/" +
      "unverified/refuted/blocked. Never commits, pushes, or merges.",
    handler: async (args, ctx) => {
      conductActive = true;
      const task = args?.trim() || "(no task given — ask the user what to orchestrate)";
      const prompt = DOCTRINE + task;
      // sendUserMessage "Always triggers a turn." When streaming it requires an explicit
      // deliverAs; ctx.isIdle() tells us which case we're in.
      if (ctx.isIdle()) {
        await pi.sendUserMessage(prompt);
      } else {
        await pi.sendUserMessage(prompt, { deliverAs: "followUp" });
      }
    },
  });

  // Ends the guarded window opened by conduct's handler above. The doctrine prompt itself comes
  // back through this same "input" event (sendUserMessage "Always triggers a turn"), tagged
  // event.source === "extension" per the docs — that self-injection must NOT immediately close
  // the window it just opened, so only a genuine new user turn (interactive typing, or an rpc
  // call) resets it. "return { action: "continue" }" (equivalently, returning nothing) is the
  // documented no-op: "pass through unchanged (default if handler returns nothing)".
  pi.on("input", async (event) => {
    if (event.source !== "extension") conductActive = false;
    return { action: "continue" };
  });

  // The run-scoped guard itself: while a conducted run is active, refuse any bash tool call
  // whose git subcommand is a write (commit/push/merge/pull) or that runs `gh pr merge`. See
  // the comment above findGitWriteSubcommand for why this is a doctrine reminder, not a
  // security boundary.
  pi.on("tool_call", async (event) => {
    if (!conductActive) return;
    if (!isToolCallEventType("bash", event)) return;
    const sub = findGitWriteSubcommand(event.input.command ?? "");
    if (sub) {
      return {
        block: true,
        reason:
          "orchestra write-safety: conducted runs never commit, push, or merge — the human " +
          "lands every change.",
      };
    }
  });
}
