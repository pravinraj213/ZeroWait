# ZeroWait

**Find where your LeetCode solution goes off track.**

ZeroWait is a free, open-source Chrome and Edge extension for practicing Python 3 on LeetCode. When a case fails, replay it line by line to see what Python evaluated, which conditions were true, and where your variables changed.

[Install on Chrome or Edge](#install) · [Replay your first case](#replay-a-case)

## What you can do

- **Try the edge case you have in mind.** Run the visible examples or add a custom input. See expected and actual output together, along with print statements and errors.
- **See what changed.** Step forward or backward through a case to inspect expression values, true or false conditions, and highlighted changes such as `i: 0 → 1`.
- **Follow both pointers.** Turn on **Two pointers**, choose your index variables, and watch them move through a list or string as you step.
- **Stay on the problem page.** Press **Alt+Enter** to test directly in your browser. ZeroWait runs your Python in a local worker and requires no ZeroWait account.

## Why choose ZeroWait?

ZeroWait is a good fit when you're practicing Python on LeetCode and want to understand a failing example or edge case. **Run the test, open Replay from its result, and rewind to the step where the output started to go wrong.** For a palindrome solution, you can see the exact characters being compared, the comparison's result, and how each pointer moved in that same replay.

- **LeetCode Premium's debugger** is built for setting breakpoints and stepping through a live run in the editor. ZeroWait gives you a free, recorded Python walkthrough you can rewind and revisit with the step slider. [LeetCode Premium](https://leetcode.com/subscribe/)
- **Browser tracers such as CodeTracer** also offer local replay and can be a good fit for grid problems. ZeroWait focuses on the workflow from an example or custom test result to its expression values, highlighted variable changes, and two selectable index tracks. [CodeTracer for LeetCode](https://chromewebstore.google.com/detail/codetracer-for-leetcode/ndgfobmahdhhcoehbakejdacdeohblel)
- **VS Code debuggers** are useful when you want breakpoints in your local project. ZeroWait keeps the test and replay on the LeetCode page, with Python running in your browser. [Debugger for LeetCode on VS Code](https://marketplace.visualstudio.com/items?itemName=bindsi.leetcode-debug)

## Install

Use Chrome or Edge with Manifest V3 support. The manifest requires Chromium 111 or newer; use an up-to-date browser.

```bash
git clone https://github.com/pravinraj213/ZeroWait.git
cd ZeroWait
```

1. Open `chrome://extensions/` or `edge://extensions/`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose the repository root containing `manifest.json`.
4. Open or reload a problem page on `leetcode.com`.

The browser lists the extension as **ZeroWait - Python Tests & Replay for LeetCode**.

No build step, npm installation, or Python installation is needed to use the extension. Loading unpacked is the supported installation path.

Version **0.3.0** · Manifest V3 · Python 3 via Pyodide 0.26.4 · [MIT license](LICENSE)

## Use it

1. Select **Python 3** in LeetCode and write your solution.
2. Wait for ZeroWait's runtime to finish loading. The first uncached load downloads Pyodide and can take several seconds or longer.
3. Click the added **Test** button or press **Alt+Enter**.
4. Inspect each case's input, expected output, actual output, printed text, and errors.
5. Edit and run again. Use LeetCode **Submit** when ready to check hidden cases.

Drag the results panel by its header to move it. Use **Reset position** to return it to its default corner. Use **Expand all** to open the case details or **Show errors only** to focus on failed cases when there are failures.

### Replay a case

After running **Test**, choose **Replay** in the case header to open the full-screen debugger. ZeroWait reruns that input using the source captured for the test run. Use **←** and **→**, the **Previous** and **Next** buttons, or the step slider to inspect the highlighted line and its local variables. Click outside the replay box, press **Esc**, or choose **Back to results** to return to the case. The expected output and final replay output stay visible as you step through the recording. Line snapshots show values before the line executes. Run **Test** again to include editor changes.

Replay records line, return, and exception events from solution functions. It previews up to 12 local bindings per step, shortens collections and strings, marks cycles, and displays custom objects as placeholders. The trace stores up to 500 steps or 256 KiB of serialized steps. If replay reaches its five-second timeout, the panel shows the steps received so far and restarts the worker.

**Expressions on this step** shows up to 12 captured expression values and marks conditions as true or false. Short-circuited expressions are skipped. The **Local variables** table highlights changes made by the selected line and shows the previous and new previews when both snapshots were recorded. On a return step, the source line shows the returned value. **Printed output** follows the current step, and **Final replay output** shows whether the case passed when an expected value is available.

### Follow two pointers

Turn on **Two pointers** in Replay to show the walkthrough. The checkbox starts off for each replay and appears when the recorded locals include a string or list and at least two eligible integer variables. Use **Choose variables** to select a sequence and an index for each row. Both pointers can use the same sequence. Each row previews the first 24 elements and marks the one-past-the-end position with **End**. Negative indices highlight the corresponding element when it is visible.

Use the replay controls to see both pointer positions update with each step. The walkthrough, locals, and outputs sit beside the source on wide screens and below it on narrow screens. Reduced-motion mode shows the highlighted positions without animation.

### Add a custom test

Open **Custom test case** in the results panel. Enter one JSON value in each named field. If there is a single **Input** field, enter one value per line in parameter order. For Two Sum, enter `[2,7,11,15]` for `nums` and `9` for `target`. You can enter `[0,1]` in **Expected output**. For design problems, enter the operation names in **Operations** and the corresponding array of argument lists in **Arguments**.

Click **Run all tests** or press **Ctrl+Enter / Cmd+Enter** in the custom editor. This runs visible examples plus your saved custom case. Leave expected output blank to inspect the result manually; entering `null` means the expected value is explicitly null.

The current draft and last saved case are kept per problem until the page reloads. **Clear** removes both without running tests. **Delete custom test** in the custom result header removes the case and reruns the visible examples. Linked-list, tree, and design inputs depend on problem metadata for type and operation details.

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
                    Local results and replay UI
```

1. `page-bridge.js` runs in the page's MAIN world and reads the Monaco editor model. It replies through `window.postMessage`; the content script also has editor extraction fallbacks.
2. `content.js` requests the current problem's signature, types, and visible examples from LeetCode's same-origin `/graphql/` endpoint. It caches metadata in page-session memory and falls back to parsing the rendered description if the request fails.
3. `pyodide-worker.js` loads the pinned Pyodide runtime from jsDelivr and the bundled `harness.py`. The worker remains available for later runs on that page until restarted or the page closes.
4. The harness creates a fresh solution namespace per case, converts supported JSON inputs to Python objects, runs the solution, combines stdout and stderr in a bounded buffer, and serializes the result or exception.
5. The content script compares outputs and displays local verdicts. A case without a known expected value is marked for review rather than passed.
6. Each case has a 5-second execution budget. A timeout terminates the worker and requires runtime initialization again; completed results from that run are not retained.
7. Replay runs one case through the harness with Python tracing enabled. The worker streams snapshots to the content script and sends the final output or error separately.

## Privacy, permissions, and network access

- There is no ZeroWait backend, telemetry service, or account system. The normal run pipeline does not upload solution code or custom input to a ZeroWait server or invoke LeetCode's judge.
- The read-only problem metadata query sends the slug to **LeetCode** using the browser's existing same-origin session and CSRF cookie. ZeroWait falls back to the page description if the request fails or redirects. ZeroWait makes no sign-in or sign-out requests and does not write or clear session cookies.
- **jsDelivr** serves the pinned Pyodide runtime and assets. Availability and cold-start time depend on that download and browser caching.
- The manifest declares host access to `https://leetcode.com/*`; content scripts match problem pages. It requests no additional extension API permissions and exposes worker/harness files to that host.
- Code and tests move through page messages and a local worker. This is not a hardened sandbox for hostile code: page scripts can observe page messaging, and Python through Pyodide can access worker/browser capabilities. Run code you trust.

This is not a fully offline tool: loading LeetCode and obtaining uncached runtime/problem resources require a network connection.

## Limitations and known issues

The local runner handles common primitives and arrays, `ListNode`, `TreeNode`, metadata-backed design classes, and selected in-place output conventions. Numeric comparisons use an absolute tolerance of `1e-5`. The runner supports unordered results for recognized cases, including unordered groups and elements in Group Anagrams.

| Issue | Practical impact |
| --- | --- |
| Hidden cases are unavailable | Passing examples is advisory. Official correctness still comes from LeetCode Submit. |
| Python and leetcode.com only | Other languages, LeetCode CN, other judges, Firefox, and Safari are outside the current supported scope. |
| Unsupported interfaces | Graph/N-ary `Node`, `NestedInteger`, and interactive helpers such as `guess` or `isBadVersion` are not implemented. |
| Approximate judge behavior | Multiple valid answers, nested unordered outputs, special validators, and inferred mutation conventions can produce false failures or misleading passes. |
| UI and metadata dependencies | Editor/toolbar changes, unavailable metadata, or unusual example formatting can break extraction or input conversion. |
| Cold start and resource use | Runtime loading costs time and bandwidth; execution uses your CPU and memory. Large inputs can exhaust resources. Captured output is bounded, but there is no general memory cap. |
| Coarse timeout | Each case has a fixed time budget; local timing is not comparable to judge runtime. |
| Browser coverage | The runner and replay have been manually exercised on LeetCode. The automated suite uses fixtures; browser versions and page changes still require release checks. |

There are no reproducible comparative benchmarks in this repository. Faster feedback is the goal; fixed latency, bandwidth savings, and platform cost reductions are not guaranteed. Displayed timing measures the harness's solution call, not total runtime loading or UI latency.

See [ISSUES.md](ISSUES.md) for release risks and [CONTRIBUTING.md](CONTRIBUTING.md) for bug reporting.

## Development and checks

The extension is plain JavaScript/CSS plus a Python harness. Checks require **Node.js 22.22.2+** and npm. Python 3 is useful for syntax checking; browser execution uses Pyodide's Python runtime.

```bash
cd dev
npm ci
npm test
```

The suite runs bundled problem fixtures through the parser, Pyodide harness, and grader. It covers Group Anagrams comparison, custom inputs, replay output and trace limits, keyboard stepping, and pointer positions. UI checks use jsdom. CI runs the same suite, and live extension behavior requires manual verification.

After editing, reload the extension and LeetCode tab. Before a release, manually check Chrome and Edge with primitive/list, linked-list, tree, design, and mutation problems. Check custom inputs, syntax and runtime errors, timeouts, and navigation. Verify replay and the walkthrough in both light and dark mode.

### Project layout

| Path | Purpose |
| --- | --- |
| `manifest.json` | Metadata, permissions, scripts, and icons |
| `content.js` / `styles.css` | Page integration, parsing/comparison, and results UI |
| `page-bridge.js` | Monaco editor access in the page context |
| `pyodide-worker.js` / `harness.py` | Python runtime loading and execution |
| `dev/` | Checks, bundled fixtures, and optional coverage-survey tools |
| `ISSUES.md` | Current limitations and release checks |
| [Design patterns](DESIGN_PATTERNS.md) | Shared theme, controls, and replay layout |
| `DEBUGGER_DESIGN.md` | Current replay architecture and historical debugger proposal |
| `SRS-zerowait.md` | Historical MVP requirements; current behavior is documented here |

## Contribute and license

Useful next steps include live-browser verification, more regression fixtures, better special-output handling, and clearer unsupported-input diagnostics. See [CONTRIBUTING.md](CONTRIBUTING.md).

ZeroWait is independent and is not affiliated with or endorsed by LeetCode. Problem examples remain attributed to their source platform. Project code uses the [MIT license](LICENSE).
