---
description: Strict read-only review of changes or a scope — runs inline, no agents
argument-hint: "[scope: 'staged', a path, or a feature]"
---
Review ${1:-the uncommitted changes in this repo (staged + unstaged diff, plus untracked files)}.

Act as a strict, read-only reviewer:
- Cite file:line for every finding; order by severity (critical > minor > hint).
- Check correctness, security, error handling, dead code, and naming.
- Edit nothing. If the scope is ambiguous, ask one clarifying question first.
- For large diffs: per-file summary first, then detail the hotspots.
- End with a one-paragraph verdict + counts (N critical / M minor / K hints).