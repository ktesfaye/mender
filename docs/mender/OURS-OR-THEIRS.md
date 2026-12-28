# Ours or theirs

Everything Mender adds on top of Claude Code and Codex, sorted. Nothing here
has been changed yet. Written 2026-12-27.

The rule: **Mender shows what the agent does. It doesn't replace it.** If Claude
or Codex has its own version, we use theirs and draw it. Ours stays only where
they have nothing, or where it has to work across both.

## The big one

Mender talks to each agent through a small connector somebody else maintains.
Both of ours are far behind, and unlike Claude Code and Codex they never update
themselves. Claude's has our own hand-made fixes in it, which is why nobody
wanted to touch it.

The current ones already do a lot of what we built or are missing:

| | Our copy | Current one |
|---|---|---|
| Codex gets Mender's instructions | no, dropped silently | yes |
| Codex helpers show as helpers | no | yes |
| Set a goal and see where it stands | not shown | yes, both |
| Codex background commands can be seen and stopped one at a time | no | yes |
| Say something mid-work without cutting it off | our own fix for Claude | built in, both |
| Read a session's history properly | we read Claude's private files | built in, both |
| Go back to an earlier message | no | yes, both |

So updating those two comes first. It closes most of the Codex gap by itself.

## Hand back to the agent

| What we do | What they have | What stays ours |
|---|---|---|
| Send a big job back in every time it stops | `/goal`, in both | The pieces, the usage cap, the extras, and showing it all |
| Tell every session how to pick helpers and which model each gets | Both decide this themselves, and get better at it each release | Two rules of yours: nobody passes their own work, and ideas you didn't ask for are kept separate |
| Dig through Claude's private files for times, helper steps and token counts | Both connectors now report most of this | The drawing |
| Our fixes inside Claude's connector | Several look fixed at their end now | Only what still breaks when tested without ours |
| Spot "making room" by looking for the word "Compacting..." | Both report it as an event underneath | The drawing |
| Ask Claude for the usage meter with a tiny paid message | Both report the meter as they work | Working out which session is eating it |
| Lists of skills and servers to install | Both have plugin stores | Showing what's installed |

## Keep

| What | Why |
|---|---|
| The village, yard, lanterns, rack, sky | That's Mender |
| Workspaces, leads, crew, Jira | Neither has it in this form, and it has to work with both |
| Sessions talking to each other | Claude has its own now, but it only reaches other Claudes |
| Session names, recap and the story column | Theirs only name a session off the first thing said. **Must change:** ours always asks Claude, even for a Codex session, so it dies if your Claude plan ends |
| Waiting out a usage limit and carrying on | Claude does this, but only in its own terminal and app |
| Going back to work after Mender closes | Neither knows Mender closed |
| Timetables | Theirs run in the cloud, in their own app, or inside a session that's already open |
| Drafting table and your design skill | Yours. The skill needs putting where Codex can find it too |
| Telling sessions pictures show here | They can't know that otherwise |
| Stopping Fable from sending out more Fables | Protects your usage |
| Seeing and clicking your Mac | Claude's own version only works in its terminal. Swap when that changes |
| Banners, keeping the Mac awake, the "is it asking me something" check | Nobody else can do it from here |

## Bin

| What | Why |
|---|---|
| Most of the long how-to every session is given at the start | It repeats what Mender's tools already say about themselves. It costs room in every session and can argue with the agent's own habits |
| Our skills and server lists | Out of date the day they're written |
| `/keep` and `/forget` for saved lines | Skills do this in both. Only if you don't use it |

## So this doesn't happen again

1. **Nothing vanishes silently.** Today, anything new Mender doesn't recognise is
   thrown away without a word. It should show as a plain line instead.
2. **Every update gets checked.** The check for Claude exists and passes today: a
   session here has every tool a terminal one has. But somebody has to
   remember to run it, and Codex has no check at all. Both should run by
   themselves on each update.
3. **The connectors stay current** like Claude Code and Codex now do, but only
   after that check passes.
4. **There's always a way out.** A real terminal inside Mender runs the real thing
   with nothing of ours in between.

## Order

1. Update both connectors, dropping our fixes that aren't needed any more.
2. Nothing vanishes silently, plus the checks for both.
3. Names, recap and story work on whichever agent you have.
4. Hand back goals, helper choices and history.
5. Trim the instructions and bin the rest.

## How sure this is

Read from Mender's code, both agents' current docs, and the current connectors
themselves. The Claude check was actually run. Not tested yet: Mender on the new
connectors, and a real Codex session. Step 1 is the risky one, because our fixes
there each came from a real bug, so each needs trying again before it goes.
