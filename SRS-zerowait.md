# Software Requirements Specification
## ZeroWait — LeetCode Local Test Runner (Browser Extension, Python 3 Only)

**Version:** 0.1 (MVP scope)
**Status:** Historical MVP draft. See the [README](README.md) for current functionality.

---

## 1. Purpose

Reduce the edit → run → wait → edit loop on LeetCode by executing a user's Python 3 solution against the problem's **visible example test cases** entirely inside the browser, without a round trip to LeetCode's judge servers. This is a supplement to LeetCode's own "Run"/"Submit", not a replacement — final grading against hidden test cases still goes through LeetCode.

## 2. Scope

### 2.1 In scope (MVP)
- Chrome/Edge (Manifest V3) extension.
- LeetCode problem pages only (`leetcode.com/problems/*`).
- Python 3 only. No Java/C++/JS/Go/etc.
- Runs only the **visible example test cases** already shown on the problem page.
- Adds a "Quick Run" button next to LeetCode's native Run/Submit buttons.
- Executes in an isolated Web Worker using Pyodide (CPython compiled to WebAssembly).
- Displays pass/fail, actual output, expected output, and execution time per test case.

### 2.2 Out of scope (explicitly deferred)
- Any language other than Python 3.
- Hidden/edge test cases (remain server-side via LeetCode's own Submit).
- Other judges (Codeforces, HackerRank, etc.) — may be a v2 consideration, not this SRS.
- Firefox/Safari support.
- User accounts, sync, history, or analytics.
- Official verdict of any kind — Quick Run results are advisory only.

## 3. Problem Statement

Every edit-test cycle against the 3 visible examples currently requires a network call to LeetCode's judge, incurring queueing + execution + network latency (typically 1–3+ seconds, more under load). Users repeat this cycle many times per problem while debugging logic that has nothing to do with hidden edge cases. This is pure wasted wait time that can be eliminated for the common case.

## 4. Stakeholders / Users
- **Primary user:** an individual solving LeetCode Python problems who wants faster local iteration.
- **Not a stakeholder in MVP:** LeetCode itself (no API partnership assumed; extension reads the public DOM only).

## 5. Functional Requirements

| ID | Requirement |
|----|-------------|
| FR-1 | The extension SHALL detect LeetCode problem pages and inject a "Quick Run" button into the existing action bar. |
| FR-2 | The extension SHALL extract the user's current Python 3 code from the Monaco editor's in-page content. |
| FR-3 | The extension SHALL extract the visible example test cases (input/expected output pairs) from the problem statement DOM. |
| FR-4 | On Quick Run click, the extension SHALL execute the user's code against each extracted example in an isolated Web Worker running Pyodide. |
| FR-5 | The extension SHALL construct the correct function call for the problem (function name + argument parsing) from the code's method signature, matching LeetCode's calling convention (class `Solution`, method name as given in the stub). |
| FR-6 | The extension SHALL compare actual vs. expected output per test case, accounting for common equivalence rules (list order-insensitivity only where LeetCode itself specifies it — MVP: exact match only, order-sensitive). |
| FR-7 | The extension SHALL display, per test case: pass/fail, input, expected output, actual output, and elapsed time in milliseconds. |
| FR-8 | The extension SHALL enforce a timeout (default 5s, configurable) per test case; a timeout SHALL be reported as a distinct status, not a crash. |
| FR-9 | The extension SHALL catch and display Python exceptions (traceback) without crashing the extension UI. |
| FR-10 | The extension SHALL cache the loaded Pyodide runtime across problems within a browser session so only the first Quick Run per session pays the cold-start cost. |
| FR-11 | The extension SHALL NOT modify, intercept, or interfere with LeetCode's native Run/Submit buttons or network calls. |

## 6. Non-Functional Requirements

| ID | Requirement |
|----|-------------|
| NFR-1 (Performance) | After Pyodide is warm, a Quick Run over 3 example cases SHALL complete in under 300ms for typical LeetCode-scale inputs. |
| NFR-2 (Cold start) | Initial Pyodide load SHALL complete in under 5s on a broadband connection and SHALL show a loading indicator. |
| NFR-3 (Isolation/Safety) | User code SHALL execute in a Web Worker, not the main page thread, so an infinite loop or heavy computation does not freeze the LeetCode tab's UI. |
| NFR-4 (Resource limits) | The worker SHALL be terminable on timeout (Worker.terminate()) to guarantee runaway code cannot exceed the configured time budget. |
| NFR-5 (No data exfiltration) | The extension SHALL make no network requests other than fetching the Pyodide runtime/package assets; user code and problem content SHALL NOT be sent to any external server. |
| NFR-6 (Resilience to DOM changes) | DOM extraction (FR-2, FR-3) SHALL fail gracefully with a clear "couldn't detect test cases" message rather than silently producing wrong results, since LeetCode's DOM structure is not a stable contract. |
| NFR-7 (Non-disruption) | Quick Run SHALL be strictly additive UI; disabling/removing the extension SHALL leave the LeetCode page fully functional. |

## 7. System Architecture (MVP)

```
┌─────────────────────────────────────────────┐
│ LeetCode Problem Page (content script)       │
│  - Reads Monaco editor content               │
│  - Parses example test cases from DOM        │
│  - Injects "Quick Run" button + results panel│
└───────────────┬───────────────────────────────┘
                │ postMessage(code, testCases)
                ▼
┌─────────────────────────────────────────────┐
│ Web Worker (sandboxed, per-run)              │
│  - Loads Pyodide (cached after first load)   │
│  - Wraps user code + calls Solution method   │
│  - Runs each test case with timeout guard    │
│  - Returns {pass, actual, expected, ms}[]    │
└───────────────┬───────────────────────────────┘
                │ postMessage(results)
                ▼
┌─────────────────────────────────────────────┐
│ Results panel (content script UI)            │
└─────────────────────────────────────────────┘
```

## 8. Key Technical Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| DOM structure differs across problem types (e.g., problems with custom input formats, multiple return values, `TreeNode`/`ListNode` inputs) | Wrong or failed extraction | MVP explicitly scoped to problems with primitive/list/string inputs only; complex types (trees, linked lists) flagged as unsupported in v0.1 |
| Output format mismatches (e.g., floating point precision, unordered valid answers) | False negative "fail" when LeetCode would accept | Document as known limitation; exact-match only in MVP |
| Pyodide package size (~6-10MB) | Slow first load | Load once, cache via browser; show explicit progress indicator |
| LeetCode changes its DOM/editor implementation | Extension breaks | NFR-6 graceful failure; no auto-updates assumed, manual maintenance |

## 9. Explicit MVP Constraints (per stakeholder decision)

- **Language: Python 3 only.** No multi-language abstraction layer in v0.1 — do not over-engineer for future languages yet.
- **Test scope: visible examples only.** Hidden test cases are never attempted locally.
- **No backend.** Fully client-side; no server component to build or maintain.

## 10. Success Criteria (MVP "done")

1. On at least 20 manually tested "easy" and "medium" LeetCode Python problems with primitive/list/string signatures, Quick Run produces correct pass/fail matching LeetCode's own visible-case results.
2. Time from clicking Quick Run to seeing results is consistently under 300ms (post warm-up).
3. Extension causes zero observable regressions to native LeetCode Run/Submit behavior.
4. A cold Pyodide load completes with visible progress feedback, not a frozen UI.

## 11. Open Questions (to resolve before build starts)

- Should Quick Run auto-run on every keystroke pause, or only on explicit click? (MVP recommendation: explicit click only, to avoid burning CPU on every keystroke.)
- How to handle problems whose function signature includes custom classes (`TreeNode`, `ListNode`)? (MVP recommendation: detect and show "unsupported input type" rather than guessing.)
- Exact vs. flexible output comparison for problems where multiple valid outputs exist (e.g., "return any valid answer")? (MVP recommendation: flag these as unsupported rather than risk false fails.)
