# AGENTS.md

Project guidance for coding agents working in this repository.

## Scope

- Runtime extension code lives under `src/`.
- `reference-src/` is a behavior reference only and must not be imported into the shipped extension.
- User-facing usage docs live in `USER_MANUAL.md`; developer-facing architecture and implementation notes live in `README.md`.

## Compatibility Baseline

- Target compatibility baseline: self-hosted GitLab Enterprise Edition `13.9.5-ee`.
- Treat GitLab GraphQL support as version-sensitive, especially for merge request discussion and note mutations.
- Do not assume newer GraphQL fields are available on the server. Add compatibility fallbacks when introducing newer fields.
- Known example: replying to diff discussions may require falling back to the legacy `createNote` mutation shape without `mergeRequestDiffHeadSha`.

## Implementation Notes

- Keep changes focused and prefer matching the existing extension structure over adding new abstractions.
- Compose long-lived services in `src/extension.ts`.
- Use `src/gitlab/` for API and caching logic, `src/comments/` for review-thread behavior, and `src/sidebar/` or `src/webview/` for UI concerns.
- If behavior differs from upstream, prefer documenting the local reason instead of copying more upstream code.

## Validation

- Run `npx tsc --noEmit` after code changes.
- Run `npx jest` after behavior changes.
- For GitLab discussion or reply changes, prefer adding a focused regression test in `src/gitlab/` or `src/comments/`.