# Contributing to ZeroWait

Bug reports, documentation improvements, compatibility checks, and focused fixes are welcome. Start with [README.md](README.md) and [ISSUES.md](ISSUES.md) for current scope.

## Set up

1. Fork and clone the repository.
2. Load the repository root as an unpacked extension in Chrome or Edge. Icons are included; no build step is required.
3. Install development dependencies and run checks:

   ```bash
   cd dev
   npm ci
   npm test
   ```

Use Node.js 22.22.2 or newer. After source edits, reload the extension and LeetCode tab.

## Report a bug

Open an issue with the problem URL, browser/version, extension version, selected language, reproduction steps, expected and actual behavior, and a minimal solution/input. Include relevant console output or screenshots when useful. Remove credentials and personal information from logs.

For feature requests, describe the user problem, proposed behavior, and trade-offs. Check existing issues first.

## Make a change

- Create a focused branch and keep changes relevant to one problem.
- Follow existing JavaScript style: `const`/`let`, two-space indentation, semicolons, and descriptive names.
- Prefix extension CSS classes with `zerowait-` and check light/dark themes.
- Explain non-obvious parser or judge assumptions in comments.
- Add regression coverage for behavior changes in parsing, conversion, or grading. Keep fixtures small and do not commit bulk scraped data.
- Update documentation when support, permissions, network requests, or limitations change.

## Verify and submit

Run `cd dev && npm ci && npm test`. The suite checks fixtures, custom inputs, replay, and pointer movement using Pyodide and jsdom. Check live extension behavior separately in a browser.

For page integration or runtime changes, manually test Chrome and Edge on primitive/list, linked-list, tree, design, and in-place problems. Also check custom inputs, wrong answers, exceptions, timeouts, navigation, toolbar rerenders, and dark mode. For replay changes, verify keyboard stepping, pointer movement, and focus restoration. Confirm native Run and Submit still work.

Open a pull request describing the problem, resulting behavior, checks performed, and remaining limitations. Clearly state whether live browser checks were performed; do not present fixture checks as live verification.

By contributing, you agree to distribute your contribution under the project's [MIT license](LICENSE). Be respectful and constructive in issues and reviews.
