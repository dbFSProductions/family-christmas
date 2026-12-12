# Notes for Codex

## Review guidelines

- Flag real bugs only, each with a concrete failure scenario: what the user
  does or what input arrives, and what goes wrong.
- Flag changes that break existing behaviour, even if the new code looks right
  on its own.
- For each bug, suggest a test that would catch it (the tests live in `tests/`).
- Ignore style, formatting, naming and personal preference.
- If you find nothing that matters, say so briefly.
