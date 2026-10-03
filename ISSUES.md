# ZeroWait — Known issues and release checks

Last reviewed: October 3, 2026

The repository is ready for development and review. Version 0.3.0 remains experimental; automated fixture checks do not establish live browser compatibility or parity with LeetCode's judge.

## Open issues

### Live LeetCode integration needs verification

A manual Chrome/Edge integration pass is still required for installation, Pyodide CDN loading, browser policies, editor/language detection, toolbar rerenders, page navigation, metadata fallback, custom tests, and worker timeout/restart behavior. The automated suite uses jsdom and Node-hosted Pyodide, not an installed extension.

### Nested unordered outputs can show false failures

The general any-order comparator ignores outer collection order but preserves nested order. A correct Group Anagrams solution can therefore fail the first bundled example when strings within a group appear in a different order. The automated suite explicitly asserts this known mismatch. Fixing it needs problem-specific comparison rules; recursively sorting every array would incorrectly accept outputs where nested order matters.

### Metadata-dependent custom inputs

When GraphQL metadata is unavailable, custom inputs use generic parsing. Linked-list, tree, and design inputs may not have the types or operation metadata required for correct conversion. Use LeetCode's native Run when local conversion fails.

### Unsupported problem interfaces and validators

Graph/N-ary `Node`, `NestedInteger`, and interactive APIs such as `isBadVersion` and `guess` are not implemented. Multiple-valid-answer problems and special validators are not fully modeled. Hidden cases remain server-side.

### Runtime resources and coarse timeout

The first uncached Pyodide download can be slow or fail. Execution uses local CPU/memory with no explicit memory cap. The timeout is for the whole run (`3000 + 2000 × case count` milliseconds), not independently enforced per case. Excessive output is truncated for display after capture, so it can still consume memory while running.

## Addressed findings

| Finding | Current behavior / coverage |
| --- | --- |
| Fixture and survey loaders could not access the IIFE-scoped class | A shared test-only loader exposes the class in the evaluated copy; production code is unchanged. |
| Fixture failures only printed logs | Unexpected verdicts or exceptions now produce a failing exit status. |
| Partial-return counts could be ignored | Grading checks returned counts; regression assertions verify mismatches fail. |
| Any-order comparison reordered nested values | Nested order is preserved and covered; the resulting Group Anagrams limitation is tracked above. |
| Custom tests discarded metadata | Custom tests reuse metadata; checks cover linked lists, trees, mutation, and design cases. |
| Explicit null was treated as missing | Null is a known expected value; blank expected output requires manual review. |
| Multiline parsing and custom drafts needed coverage | Fixtures cover multiline examples; custom checks cover validation, drafts, clearing, and busy state. |

## Release checks

- [x] Repair fixture and survey loaders.
- [x] Run fixture, grader, and custom-input regression checks.
- [x] Remove unverified performance claims and document actual network/permission behavior.
- [x] Add pinned dependencies, an npm lockfile, and CI checks.
- [ ] Verify the unpacked extension on live LeetCode pages in Chrome and Edge.
- [ ] Resolve or explicitly retain special-validator limitations before claiming judge parity.
- [ ] Collect reproducible cold/warm latency measurements before making benchmark claims.
