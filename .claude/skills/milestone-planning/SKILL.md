---
name: milestone-planning
description: Use before starting any milestone, feature, or multi-step task in this repo - writes the spec and plan, registers the milestone in docs/roadmap.md, and sets up checkbox task tracking.
---

# Milestone planning

1. Read `docs/memory.md` and `docs/roadmap.md`. Read only the code the feature touches.
2. Settle open product decisions. Ask the user only for choices that change the design; otherwise
   pick the conventional default and write it into the spec as a decision.
3. Write the spec: `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md` with Goal, Non-goals,
   Design/Behaviour, API table (if any), Testing. Link the plan path in its header line.
4. Load `superpowers:writing-plans` and write the plan:
   `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`. Tasks list exact files, interfaces (names and
   types other tasks rely on), and `- [ ]` steps: failing test → implement → run → `pnpm check`.
   The last task always covers README, `docs/memory.md`, `docs/roadmap.md`, and a browser check for
   dashboard work.
5. Add the milestone row to `docs/roadmap.md` (status "Planned" or "In progress").

## Tracking while building

- Tick `- [x]` in the plan right after each step is done, not in a batch at the end.
- If the plan turns out wrong, edit the plan (and spec if behaviour changes) before the code.
- When every box is ticked and `pnpm check` passes, set the roadmap status to "Done".
- Report progress to the user as "done / left" from the plan's checkboxes.
