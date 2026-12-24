---
status: in_progress
---
# Refresh Stale Planned Docs

## Description
CLAUDE.md lists src/wasm and src/viewer as planned although they exist, and omits i18n and input.

## Acceptance Criteria
- [x] CLAUDE.md status paragraph and layout tree match the packages that actually exist in src/ (checked against `ls src`)
- [x] No Planned entry remains for a shipped feature
- [ ] /vibe:sync runs clean: a skill, not run by the agent that wrote this; the `.vibe/index.md` it generates is from 2026-12-10

## Notes
Same drift already tracked in stage (018), web-ui-kit (034) and game (026).
