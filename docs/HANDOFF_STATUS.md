# Transfer status and open blockers

## Completed in this chat

- Identified the actual v1.10 source ZIP and inspected the source tree and previous release documentation.
- Independently reran all seven existing Node test groups and all eight ordered Playwright/Python/EPUB checks: PASS, on the stated local test environment.
- Preserved the original extension source files without functional modifications.
- Added agent instructions, architecture, roadmap, test matrix, a quick-start prompt, a fast Node CI workflow, and a portable handoff package.

## What was NOT done

- No remote GitHub repository was created or updated. The connected GitHub account returned no accessible repositories to the current connector, and there is no supported create-repository action available here.
- No Codex task was launched or scheduled. This environment exposes GitHub integration but not a direct Codex task-start tool.
- No new product version is being advertised. Handoff is built from v1.10.0, not a functional v1.11.
- No real reader web session or EPUBCheck validation occurred.

## What the user needs to do

**Local Codex:** unzip `CopyFree_Codex_Handoff_v1_10.zip`, open its root directory as the project in Codex desktop/CLI, and paste `CODEX_START_HERE.md`'s first task. Codex should read root `AGENTS.md` automatically.

**Codex Cloud:** create/authorize a GitHub repository, push the project files, connect it to a Codex Cloud environment, and launch the prompt in `CODEX_START_HERE.md`. No repository URL is assumed. Use a private repository if the user prefers not to publish the code.

## Review priorities

The first deliverable should be a reproducible portable full-suite test and independently reviewed fixes to actual captured-evidence regressions, with a truthful EPUBCheck state. Next: validated structure reconstruction and explicit real-page sample review. Do not expand collection scope or bypass access controls.
