---
name: conventional-commit-messages
description: Write concise Git commit messages following the Conventional Commits 1.0.0 format. Use when asked to draft, revise, or prepare a commit message.
---

# Conventional Commit Messages

Use this format:

```text
<type>[optional scope][!]: <description>

[optional body]

[optional footer(s)]
```

- Use a conventional type such as `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, or `revert`.
- Keep the description concise and imperative; capitalize only where the repository convention requires it. Omit the final period.
- Add a body only when it explains relevant context, rationale, or migration details not clear from the description.
- Add footers for issue references or other required metadata. Mark breaking changes with `!` in the header or a `BREAKING CHANGE: <description>` footer.
- Base the message on the actual change; do not invent scope, impact, or issue references. Follow any more specific repository or user requirements.
- Generate the message only. Stage or commit changes only when explicitly asked.
