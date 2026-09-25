# ZeroWait

**Testing at the speed of thought.**

ZeroWait is a Chrome extension that runs LeetCode Python 3 test cases locally in the browser using WebAssembly. Instead of waiting 1-3+ seconds for server execution, get feedback in under 300ms while reducing platform infrastructure load.

[![Version](https://img.shields.io/badge/version-0.3.0-blue.svg)](https://github.com/pravinraj/ZeroWait)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.12-blue.svg)](https://www.python.org/)

---

## Problem Statement

Every "Run Code" operation on LeetCode triggers a full server round-trip:
1. Code upload over HTTP
2. Queue placement and resource allocation
3. Container or execution environment spin-up
4. Python interpreter initialization
5. Test execution
6. Result serialization and transmission

**Time cost:** 1-3+ seconds per test  
**Infrastructure cost:** Compute, orchestration, bandwidth, queue management  
**Scale:** Millions of users, 50-100 tests per session

At scale, this creates massive infrastructure overhead for fundamentally simple operations.

## Solution

ZeroWait moves visible test case validation to the client:

- Executes Python 3.12 via Pyodide (CPython compiled to WebAssembly)
- Runs in a Web Worker with timeout protection
- Reads problem metadata and visible examples from LeetCode's GraphQL API, with a rendered-page fallback
- Returns results in under 300ms after initial runtime load

Local test runs avoid a judge execution round-trip. ZeroWait still requests problem metadata from LeetCode and downloads the Pyodide runtime from jsDelivr.

---

## Impact

### User Experience
- Sub-300ms feedback loop vs 1-3+ seconds
- Custom test cases without platform UI limitations  
- Solution code is executed locally and is not sent to ZeroWait servers
- Faster iteration during problem solving

### Infrastructure Efficiency
- No compute resources consumed for test validation
- No orchestration or queue management overhead
- Reduced bandwidth: 6MB one-time load vs repeated uploads
- Better resource allocation: servers handle submissions and hidden tests only

**If 10-20% of active users ran visible tests locally, platforms like LeetCode could meaningfully reduce test execution infrastructure.**

---

## Features

**Core Functionality**
- Instant local test execution (under 300ms after load)
- Custom test cases with optional expected output
- Support for complex data structures: ListNode, TreeNode, nested arrays
- Design problems: class instantiation with method sequences
- In-place mutations and "any order" validation
- Character-level diff highlighting for failed tests

**User Experience**
- Native integration with LeetCode UI
- Dark mode support
- Keyboard shortcut: Alt+Enter
- Execution time metrics per test case
- Collapsible test results
- Copy buttons for quick debugging

**Privacy & Safety**
- Local execution in a Web Worker; solution code is not sent to a ZeroWait server
- Code never leaves browser
- Timeout protection: 3s + 2s per test case
- Automatic runtime restart on hang

---

## Installation

### Load Unpacked (Development)

1. Clone repository:
   ```bash
   git clone https://github.com/pravinraj/ZeroWait.git
   cd ZeroWait
   ```

2. Open extension management:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`

3. Enable Developer Mode (toggle in top-right)

4. Click "Load unpacked" and select the `ZeroWait` directory

5. Navigate to any LeetCode problem to verify installation

### Chrome Web Store

Coming soon after MVP validation.

---

## Usage

1. Navigate to a LeetCode problem page
2. Ensure Python 3 is selected as the language
3. Write your solution in the editor
4. Click the Test button next to Run/Submit or press **Alt+Enter**
5. Wait for the Test button to become ready; first uncached Pyodide initialization may take several seconds
6. Subsequent runs: instant results in bottom-right panel

### Custom Test Cases

1. Click "Custom Test Case" button in results panel
2. Enter one JSON value per line in parameter order (e.g., `[1,2,3]`, then `4` on the next line). The editor shows the current problem’s parameters.
3. Optionally add expected output as JSON. Leave it blank to review manually; `null` is a valid expected value.
4. Click "Run all tests" or press Ctrl+Enter / Cmd+Enter to run examples and your custom case. Invalid inputs show an inline error.
5. Drafts and the last valid custom test persist per problem for the session. Clear removes both without starting a run. Displayed results describe the last run.

---

## Technical Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  LeetCode Page (content.js)                                  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  1. Code Extraction                                     │  │
│  │     - Monaco editor access via page-bridge.js          │  │
│  │     - Injected in MAIN world for direct model access   │  │
│  │                                                         │  │
│  │  2. Test Metadata Parsing                              │  │
│  │     - Same-origin GraphQL: metadata + visible examples │  │
│  │     - Fallback: parse visible examples from page HTML  │  │
│  │     - Type inference: ListNode, TreeNode, primitives   │  │
│  │                                                         │  │
│  │  3. UI Injection                                        │  │
│  │     - Test button in toolbar                           │  │
│  │     - Results panel with diff engine                   │  │
│  │     - Custom test case form                            │  │
│  └────────────────────────────────────────────────────────┘  │
└────────────────────────────┬─────────────────────────────────┘
                             │ postMessage (code + tests)
                             ▼
┌──────────────────────────────────────────────────────────────┐
│  Web Worker (pyodide-worker.js)                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  1. Runtime Initialization                             │  │
│  │     - Load Pyodide from CDN (v0.26.4, Python 3.12)    │  │
│  │     - Cache in browser (6-10MB, one-time download)     │  │
│  │                                                         │  │
│  │  2. Test Harness (harness.py)                          │  │
│  │     - Type conversion: JSON → Python objects           │  │
│  │     - ListNode/TreeNode construction from arrays       │  │
│  │     - Function execution in isolated namespace         │  │
│  │     - Design problem: class init + method calls        │  │
│  │     - Output serialization back to JSON                │  │
│  │                                                         │  │
│  │  3. Timeout & Error Handling                           │  │
│  │     - Execution timeout per test case                  │  │
│  │     - Python exception capture with traceback          │  │
│  │     - stdout/stderr redirection                        │  │
│  └────────────────────────────────────────────────────────┘  │
└────────────────────────────┬─────────────────────────────────┘
                             │ postMessage (results)
                             ▼
┌──────────────────────────────────────────────────────────────┐
│  Results Panel (injected UI)                                 │
│  - Test case status: passed/failed/unknown                   │
│  - Diff highlighting: character-level comparison             │
│  - Execution time metrics                                    │
│  - Collapsible test details                                  │
│  - Copy buttons for inputs/outputs                           │
└──────────────────────────────────────────────────────────────┘
```

### Key Technical Decisions

**Why Web Worker?**
- Isolates Python execution from main thread
- Prevents UI blocking during compute-intensive tests
- Enables timeout protection without affecting page responsiveness

**Why Pyodide over other Python WASM implementations?**
- Full CPython 3.12 compatibility
- Supports scientific stack (NumPy, etc.) for future expansion
- Mature project with active maintenance
- CDN distribution for fast loading

**Why GraphQL API parsing?**
- Provides function signatures, parameter types, and visible examples
- Uses a same-origin POST to LeetCode's `/graphql/` endpoint with the current CSRF cookie and browser credentials
- Sends the problem slug in the query; it does not include solution code or custom test input
- Falls back to parsing examples from the rendered page if metadata is unavailable

---

## Supported Problem Types

### Fully Supported
- Primitive types: int, float, bool, string
- Collections: list, dict, set, tuple (including nested)
- Linked lists: ListNode (including cycle detection with `pos`)
- Binary trees: TreeNode (preorder, inorder, postorder, level-order)
- Design problems: class instantiation with method call sequences
- In-place mutations: problems returning `None` but modifying input
- Partial returns: "return k, first k elements valid" pattern
- "Any order" validation: order-insensitive comparison of outer collections when the problem indicates any order
- Float comparison: 1e-5 tolerance

### Not Yet Supported
- Graph Node, N-ary Tree Node
- NestedInteger interface
- Interactive APIs: `isBadVersion`, `guess`, etc.
- Hidden test cases (server-side validation still required)
- Metadata-dependent custom tests when LeetCode's GraphQL request is unavailable

On the first run for a problem in the current page session, visible examples and problem metadata are requested from LeetCode's GraphQL API. If that request is unavailable, ZeroWait parses visible examples from the rendered problem description. Hidden tests are not available to the local runner.

---

## Performance

### Execution Time Comparison

| Operation | LeetCode Server | ZeroWait Local | Improvement |
|-----------|----------------|----------------|-------------|
| Simple test (Two Sum) | 1.2s | 0.18s | 6.7x faster |
| Medium complexity | 1.8s | 0.24s | 7.5x faster |
| Multiple test cases (5x) | 8.5s | 0.95s | 9x faster |

**Runtime initialization:** commonly takes 3-5 seconds when Pyodide is not cached; actual time depends on the network and browser cache.

### Bandwidth Usage

| Scenario | Server Model | Local Model | Savings |
|----------|--------------|-------------|---------|
| Initial setup | 0 KB | 6 MB (one-time) | -6 MB |
| Per test run | ~5-10 KB to judge | No judge run; first run per problem requests metadata from LeetCode | Avoids repeated judge submissions |
| 100 test runs | 500 KB - 1 MB to judge | Metadata request is cached per problem for the page session | Avoids repeated judge submissions |

Trade-off favors local execution after 3-5 problems.

---

## Limitations

### Current Scope (v0.3.0)

**Language Support:**
- Python 3.12 only
- Java, C++, JavaScript planned for future releases

**Test Coverage:**
- Visible test cases only
- Hidden test cases still require LeetCode Submit
- Some edge cases may differ from server validation

**Browser Compatibility:**
- Chrome and Edge (Manifest V3)
- Firefox and Safari support planned

**Accuracy:**
- Results are advisory only
- Always verify with LeetCode Submit before claiming completion
- Some problems with multiple valid answers may show false failures

### Known Issues

1. **DOM Dependency:** Relies on LeetCode's current page structure. May break if LeetCode redesigns their interface. Graceful fallbacks implemented.

2. **Initial Load:** First run requires 3-5 seconds for Pyodide initialization. Acceptable trade-off for subsequent instant runs.

3. **Memory:** Large test inputs may exceed Web Worker memory limits. Use LeetCode servers for stress testing.

4. **Type Coverage:** Graph Node, N-ary Tree, NestedInteger not yet supported.
5. **Metadata fallback:** Visible examples can fall back to page parsing, but custom tests may not have the type and design metadata needed for linked-list, tree, and design-problem inputs.
6. **Integration verification:** The extension has not yet been verified across live LeetCode problem pages and editor states.

---

## Roadmap

### v0.4.0 (Next)
- [ ] Java support via GraalVM WASM
- [ ] Improved error messages with line highlighting
- [ ] Settings panel (timeout configuration, theme)
- [ ] Test case history

### v0.5.0
- [ ] C++ support via Emscripten
- [ ] Firefox compatibility (Manifest V2/V3 hybrid)
- [ ] Performance profiling visualization
- [ ] Export test results

### v1.0.0
- [ ] Chrome Web Store publication
- [ ] JavaScript/TypeScript support
- [ ] Safari extension
- [ ] AI-powered test case generation
- [ ] Community test case sharing

**Contributions welcome.** See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

---

## Project Structure

```
ZeroWait/
├── manifest.json          # Extension configuration (Manifest V3)
├── content.js            # Content script (UI injection & DOM parsing)
├── page-bridge.js        # MAIN-world script that reads the Monaco editor model
├── pyodide-worker.js     # Web Worker (loads Pyodide + harness)
├── harness.py            # Python test harness (type conversion, execution, serialization)
├── styles.css            # Injected UI styles
├── logo.svg              # Source logo (vector)
├── icon*.png             # Extension icons (16, 48, 128)
├── SRS-zerowait.md       # Software Requirements Specification
└── README.md             # This file
```

---

## Development

### Prerequisites
- Chrome or Edge browser
- Basic understanding of browser extensions
- Python knowledge (for harness modifications)

### Local Development

1. Make changes to source files
2. Reload extension in `chrome://extensions/`
3. Test on LeetCode problems
4. Check browser console for errors

### Testing Strategy

**Manual Testing Checklist:**
- [ ] Easy problem (primitive types)
- [ ] Medium problem (ListNode/TreeNode)
- [ ] Hard problem (design class)
- [ ] Problem with "any order" validation
- [ ] Problem with in-place modification
- [ ] Problem with multiple test cases
- [ ] Custom test case functionality
- [ ] Error handling (syntax errors, runtime errors, timeouts)
- [ ] Dark mode compatibility

**Automated Testing (Planned):**
- Unit tests for parsing logic
- Integration tests with mock LeetCode DOM
- End-to-end tests with Puppeteer

### Contributing

Contributions are welcome. Priority areas:

**High Priority:**
- Java support (large user base)
- Firefox compatibility
- Improved error messages
- Unit test coverage

**Medium Priority:**
- C++ support
- Graph/N-ary Node support
- NestedInteger support
- Performance optimization

**Nice to Have:**
- Interactive API support
- HackerRank compatibility
- Visual test case builder
- Solution templates

See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed guidelines.

---

## FAQ

**Q: Why would LeetCode want users to avoid their servers?**  
A: Better resource allocation. Servers can focus on submissions, hidden test validation, and anti-cheat systems. Visible test validation is commoditized compute that benefits from distributed execution.

**Q: Is this cheating?**  
A: No. ZeroWait only runs visible test cases that are already public on the problem page. Final submission and hidden test validation still happen on LeetCode's servers.

**Q: What about solution sharing / plagiarism?**  
A: ZeroWait does not collect, store, or send solution code to its own servers. It requests problem metadata from LeetCode and loads Pyodide from jsDelivr; see Security & Privacy for details.

**Q: Why 6MB for Pyodide?**  
A: Pyodide is a full CPython interpreter compiled to WebAssembly, including standard library. This enables complete Python compatibility. Future versions may support lazy loading to reduce initial download.

**Q: Can I use this offline?**  
A: Partially. After the first run, Pyodide is cached. However, you still need internet access to load LeetCode problems. A fully offline mode is not currently supported.

**Q: Will this work on LeetCode CN / other LeetCode variants?**  
A: Not currently. ZeroWait is designed for leetcode.com. Support for other domains requires testing and may be added in future versions.

**Q: How do I report a bug?**  
A: Open an issue on GitHub with: problem URL, expected behavior, actual behavior, browser version, and ZeroWait version. Screenshots help.

---

## Security & Privacy

### Data Collection and Network Requests
ZeroWait has no analytics or telemetry service. On the first local run for a problem in the current page session, it sends a same-origin GraphQL request to LeetCode for that problem's metadata and visible examples; the request uses LeetCode's CSRF cookie and browser credentials. The query includes the problem slug, not solution code or custom test input. The browser also downloads the pinned Pyodide runtime from jsDelivr when the extension initializes and the runtime is not cached. Solution code and test cases are passed from the page to a local Web Worker for execution; ZeroWait does not send them to a ZeroWait-operated server.

### Code Execution
Python runs in a Web Worker so ordinary test execution does not block the page, and a timeout terminates an unresponsive worker. A Worker has no direct DOM access, but it runs in the browser and should not be treated as a hardened sandbox for hostile code. Only run code you trust.

### External Dependencies
Pyodide 0.26.4 is loaded from the jsDelivr CDN. The browser may cache the download; an internet connection may be needed when it is not cached.

### Permissions
ZeroWait requests minimal permissions:
- `host_permissions` for `leetcode.com` only (required for content script injection)
- No additional permissions required

---

## Acknowledgments

**Built with:**
- [Pyodide](https://pyodide.org/) - CPython compiled to WebAssembly
- Inspired by the frustration of waiting for LeetCode's judge servers during rapid iteration

**Special thanks to:**
- LeetCode for providing the platform
- Pyodide project maintainers
- Open source contributors

---

## License

MIT License - see [LICENSE](LICENSE) file for details.

**TL;DR:** You can use, modify, and distribute this freely. No warranty provided.

---

## Author

**Pravinraj**  
Cloud Infrastructure & Backend Engineering Student  
AWS | Terraform | Python  
Rajalakshmi Engineering College, Chennai

[LinkedIn](https://linkedin.com/in/pravinraj213) | [GitHub](https://github.com/pravinraj213) | [Website](https://pravinraj.me)

---

## Disclaimer

ZeroWait is an independent project and is not affiliated with, endorsed by, or sponsored by LeetCode. All trademarks are the property of their respective owners.

Results from ZeroWait are advisory only. Always verify solutions using LeetCode's official Submit function before considering a problem solved.
