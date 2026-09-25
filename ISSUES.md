# ZeroWait — Current Known Issues

**Last reviewed:** September 25, 2026

This file tracks current release risks. The false-positive and custom-test findings from the earlier review are listed under resolved items; they are no longer open issues in the current code.

## Open

### Automated end-to-end test loader

`dev/e2e.mjs` evaluates `content.js` and then tries to return `ZeroWait` from outside the file's IIFE. The class is scoped inside that IIFE, so the loader cannot access it. Fix the test seam so the end-to-end suite can exercise the production class without changing runtime behavior.

### Live LeetCode verification

The extension still needs a manual integration pass on live LeetCode pages, including toolbar rerenders, Python language selection, metadata fallback, custom tests, and runtime loading.

### Metadata-dependent custom test inputs

Custom tests use problem metadata when the GraphQL request succeeds. If metadata is unavailable, custom inputs fall back to generic parsing; inputs that need LeetCode type conversion or design-problem metadata may not work. See [README limitations](README.md#limitations).

### Unsupported problem types

Graph Node, N-ary Tree Node, NestedInteger, and interactive APIs such as `isBadVersion` and `guess` are not supported. Hidden test cases always require LeetCode Submit.

## Previously reported issues now addressed in the current code

| Finding | Current behavior |
| --- | --- |
| Partial-return count could be ignored | The grader checks the returned count against the expected count before passing a case. |
| “Any order” comparison reordered nested values | The comparator matches outer items while preserving each item's nested order. |
| Custom tests discarded metadata | Custom tests reuse available problem metadata and the regular input conversion path. |
| Multiline examples could be truncated | The page parser normalizes whitespace between labels and example values. |
| Explicit `null` was treated as missing | A non-empty expected value of `null` is parsed and compared; leaving the field blank requests manual review. |

Keep regression coverage for these cases when changing the grader or input parser.

## Release checks

- [ ] Repair the end-to-end test loader and run the automated suite.
- [ ] Add or retain regression coverage for the resolved findings above.
- [ ] Verify the extension on live LeetCode problems and editor states.
- [ ] Confirm the README privacy and metadata-flow description against any network or runtime changes.
