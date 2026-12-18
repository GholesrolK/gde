---
description: Run the test suite/build, diagnose failures, report — read-only unless asked to fix
argument-hint: "[test command or scope]"
---
${1:-Detect the project's test runner (package.json, pyproject.toml, Makefile, ...) and run its tests}.

- If the run is slow, start it in an hc terminal (`hc run --bg` + `hc wait`) so the session stays usable; otherwise run it directly.
- Read-only by default: on failure, diagnose with file:line and a suggested fix; apply fixes only if asked.
- Report: pass/fail counts, top failures with causes, and next steps.