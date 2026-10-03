# ZeroWait

**A shorter edit → test → debug loop for LeetCode Python solutions.**

ZeroWait is a Chrome/Edge extension that runs visible LeetCode examples and a custom test locally in your browser using [Pyodide](https://pyodide.org/). It adds a **Test** button alongside LeetCode's controls and shows results without sending a run to the remote judge.

Version **0.3.0** · Manifest V3 · Python 3 via Pyodide 0.26.4 · [MIT license](LICENSE)

This is an experimental local checker. Passing its examples does not mean a solution passes LeetCode's hidden tests. Use LeetCode **Run** and **Submit** for official validation. Live browser integration still needs verification; see [known issues](ISSUES.md).

## What problem does it solve?

Small edits often lead to repeated runs of the same examples. A remote run adds network latency and can involve waiting for judge capacity, even when the input is tiny. That wait interrupts debugging and learning.

ZeroWait moves these repeated example checks onto your device. Once its Python runtime is ready, you can test an edit, inspect output or an exception, and try again without another judge execution request. It requires no application backend or account of its own.

## Who benefits?

| Person or group | Benefit | Trade-off |
| --- | --- | --- |
| Learners and students | Try changes quickly and inspect printed output, errors, and input/output differences while learning an algorithm. | A few passing examples cannot establish correctness. |
| Interview candidates and regular problem solvers | Check examples and a chosen edge case within the existing editor. | Python only; special judge behavior may differ. |
| Teachers and mentors | Use small custom inputs to demonstrate how a solution behaves. | Results are for discussion and debugging, not grading. |
| Platform operators | Each local check used in place of a remote Run can avoid that judge workload. | This is a potential benefit, not a measured saving or a LeetCode partnership; metadata requests still occur. |
| Contributors | Explore extensions, Python/WebAssembly execution, input conversion, and test comparison in a small project. | LeetCode UI and metadata changes require maintenance. |

## Features

- Local Python execution in a **Web Worker**, off the page's main thread.
- Visible examples loaded with problem metadata, with a rendered-description fallback.
- Custom test input with optional expected output and inline validation.
- Common primitive/array inputs, `ListNode`, `TreeNode`, and metadata-backed design classes with method sequences.
- In-place results and selected “return k, inspect the first k elements” conventions.
- Results panel with output differences, captured stdout/stderr, errors, timing, per-case progress, copy controls, and collapsible cases.
- **Alt+Enter** shortcut and dark-mode styling.
- A run timeout that terminates and restarts the worker when execution hangs.

Support varies by problem format. Comparison uses an absolute numeric tolerance of `1e-5` and can ignore outer collection order when the description indicates it; it is not LeetCode's complete checker.

## Install

Use Chrome or Edge with Manifest V3 support. The manifest requires Chromium 111 or newer; use an up-to-date browser.

```bash
git clone https://github.com/pravinraj213/ZeroWait.git
cd ZeroWait
```

1. Open `chrome://extensions/` or `edge://extensions/`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose the repository root containing `manifest.json`.
4. Open or reload a problem at `https://leetcode.com/problems/`.

No build step, npm installation, or Python installation is needed to use the extension. Loading unpacked is the supported installation path.

## Use it

1. Select **Python 3** in LeetCode and write your solution.
2. Wait for ZeroWait's runtime to finish loading. The first uncached load downloads Pyodide and can take several seconds or longer.
3. Click the added **Test** button or press **Alt+Enter**.
4. Inspect each case's input, expected output, actual output, printed text, and errors.
5. Edit and run again. Use LeetCode **Submit** when ready to check hidden cases.

### Add a custom test

Open **Custom Test Case** in the results panel. Enter one JSON value per line in the displayed parameter order. For Two Sum (`nums`, then `target`):

```text
[2,7,11,15]
9
```

Optional expected output:

```json
[0,1]
```

Click **Run all tests** or press **Ctrl+Enter / Cmd+Enter** in the custom editor. This runs visible examples plus your saved custom case. Leave expected output blank to inspect the result manually; entering `null` means the expected value is explicitly null.

Drafts and the last valid custom case are kept per problem in page-session memory. **Clear** removes them without running tests. Reloading loses them. Linked-list, tree, and design inputs depend on available metadata; generic fallback parsing cannot reliably replace it.

## How it works

```text
LeetCode editor ── page-bridge.js ──┐
                                  ▼
Problem metadata / examples ── content.js
                                  │ code + test specifications
                                  ▼
                         pyodide-worker.js
                         Pyodide + harness.py
                                  │ outputs, errors, timing
                                  ▼
                         Local results panel
```

1. `page-bridge.js` runs in the page's MAIN world and reads the Monaco editor model. It replies through `window.postMessage`; the content script also has editor extraction fallbacks.
2. `content.js` requests the current problem's signature, types, and visible examples from LeetCode's same-origin `/graphql/` endpoint. It caches metadata in page-session memory and falls back to parsing the rendered description if the request fails.
3. `pyodide-worker.js` loads the pinned Pyodide runtime from jsDelivr and the bundled `harness.py`. The worker remains available for later runs on that page until restarted or the page closes.
4. The harness creates a fresh solution namespace per case, converts supported JSON inputs to Python objects, executes the solution, captures stdout/stderr and exceptions, and serializes the result.
5. The content script compares outputs and displays local verdicts. A case without a known expected value is marked for review rather than passed.
6. The timeout applies to the **whole run**: `3000 + 2000 × number_of_cases` milliseconds. A hang terminates the worker and requires runtime initialization again.

## Privacy, permissions, and network access

- There is no ZeroWait backend, telemetry service, or account system. The normal run pipeline does not upload solution code or custom input to a ZeroWait server or invoke LeetCode's judge.
- Metadata requests send the problem slug to **LeetCode** using browser credentials and the CSRF cookie. They do not include solution code or custom input.
- **jsDelivr** serves the pinned Pyodide runtime and assets. Availability and cold-start time depend on that download and browser caching.
- The manifest declares host access to `https://leetcode.com/*`; content scripts match problem pages. It requests no additional extension API permissions and exposes worker/harness files to that host.
- Code and tests move through page messages and a local worker. This is not a hardened sandbox for hostile code: page scripts can observe page messaging, and Python through Pyodide can access worker/browser capabilities. Run code you trust.

This is not a fully offline tool: loading LeetCode and obtaining uncached runtime/problem resources require a network connection.

## Limitations and known issues

| Issue | Practical impact |
| --- | --- |
| Hidden cases are unavailable | Passing examples is advisory. Official correctness still comes from LeetCode Submit. |
| Python and leetcode.com only | Other languages, LeetCode CN, other judges, Firefox, and Safari are outside the current supported scope. |
| Unsupported interfaces | Graph/N-ary `Node`, `NestedInteger`, and interactive helpers such as `guess` or `isBadVersion` are not implemented. |
| Approximate judge behavior | Multiple valid answers, nested unordered outputs, special validators, and inferred mutation conventions can produce false failures or misleading passes. |
| UI and metadata dependencies | Editor/toolbar changes, unavailable metadata, or unusual example formatting can break extraction or input conversion. |
| Cold start and resource use | Runtime loading costs time and bandwidth; execution uses your CPU and memory. Large inputs or excessive printing can exhaust resources. There is no explicit memory cap. |
| Coarse timeout | One shared time budget applies to a run; local timing is not comparable to judge runtime. |
| Live integration not yet verified | Fixtures do not prove installation, CDN loading, editor access, toolbar rerenders, and browser policies work on current LeetCode pages. |

There are no reproducible comparative benchmarks in this repository. Faster feedback is the goal; fixed latency, bandwidth savings, and platform cost reductions are not guaranteed. Displayed timing measures the harness's solution call, not total runtime loading or UI latency.

See [ISSUES.md](ISSUES.md) for release risks and [CONTRIBUTING.md](CONTRIBUTING.md) for bug reporting.

## Development and checks

The extension is plain JavaScript/CSS plus a Python harness. Checks require **Node.js 22.22.2+** and npm. Python 3 is useful for syntax checking; browser execution uses Pyodide's Python runtime.

```bash
cd dev
npm ci
npm test
```

The suite explicitly checks the known Group Anagrams nested-order false failure as a limitation; it does not claim that case passes. It runs bundled problem fixtures through the real parser, Pyodide harness, and grader, and checks custom-input behavior in jsdom. It does not launch a real extension or replace manual integration testing. CI runs the same suite.

After editing, reload the extension and LeetCode tab. Before a release, manually check Chrome and Edge with primitive/list, linked-list, tree, design, and mutation problems. Also check custom inputs, syntax/runtime errors, timeouts, navigation, toolbar rerenders, and dark mode.

### Project layout

| Path | Purpose |
| --- | --- |
| `manifest.json` | Metadata, permissions, scripts, and icons |
| `content.js` / `styles.css` | Page integration, parsing/comparison, and results UI |
| `page-bridge.js` | Monaco editor access in the page context |
| `pyodide-worker.js` / `harness.py` | Python runtime loading and execution |
| `dev/` | Checks, bundled fixtures, and optional coverage-survey tools |
| `ISSUES.md` | Current limitations and release checks |
| `SRS-zerowait.md` | Historical MVP requirements; current behavior is documented here |

## Contribute and license

Useful next steps include live-browser verification, more regression fixtures, better special-output handling, and clearer unsupported-input diagnostics. See [CONTRIBUTING.md](CONTRIBUTING.md).

ZeroWait is independent and is not affiliated with or endorsed by LeetCode. Problem examples remain attributed to their source platform. Project code uses the [MIT license](LICENSE).
