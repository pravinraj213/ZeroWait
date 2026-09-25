# ZeroWait - Known Issues & Bug Tracking

**Last Updated:** September 25, 2026

## Critical Issues (False Positives)

### 🔴 Issue #1: Incorrect Return Count Passes Validation
**Severity:** Critical - Can mark wrong solutions as Accepted  
**Location:** `harness.py:267`

**Problem:**  
On problems like "Remove Element", a solution that filters the array correctly but returns an incorrect count (e.g., 999) passes validation. The harness slices the array using the returned count but never validates the count itself against the expected value.

**Example:**
```python
# Problem: Remove Element
# Expected: k=2, nums[:2] = [2,2]
# Actual: k=999, nums[:2] = [2,2]
# Result: PASS (should FAIL)
```

**Impact:** False positives on partial-return problems (Remove Element, Remove Duplicates, etc.)

**Fix Required:**
- Add explicit validation of the return value when `outputSize` is specified
- Compare both the count AND the array prefix
- Fail if count doesn't match expected

**Priority:** HIGH - Fix before v0.4.0

---

### 🔴 Issue #2: "Any Order" Grading Scrambles Nested Arrays
**Severity:** Critical - Incorrect validation logic  
**Location:** `content.js:652`

**Problem:**  
The "any order" comparator recursively sorts ALL levels, including nested arrays. This incorrectly accepts `[[2,1]]` when the expected output is `[[1,2]]`. For problems with ordered pairs, paths, or coordinates, inner order matters even when outer collection permits any order.

**Example:**
```javascript
// Problem: "Return pairs in any order"
// Expected: [[1,2], [3,4]]
// Actual:   [[2,1], [4,3]]
// Result: PASS (should FAIL)
```

**Impact:** False positives on problems with nested structures where inner order is significant

**Fix Required:**
- Only sort the top level when "any order" is detected
- Do not recursively sort nested arrays/objects
- Preserve inner structure ordering

**Priority:** HIGH - Fix before v0.4.0

---

## Major Issues (Functionality Broken)

### 🟠 Issue #3: Custom Tests Lose Problem Metadata
**Severity:** Major - Feature completely broken  
**Location:** `content.js:409`

**Problem:**  
Custom tests always use generic function mode, discarding parameter types and design-problem configuration. This causes multiple failures:

**Reproduction:**
1. **Multi-arg functions fail:**
   - Input: `[2,7,11,15], 9`
   - Error: Missing argument (only sees first array)

2. **Linked-list inputs remain Python lists:**
   - Input: `[1,2,3]`
   - Error: `.next` access fails (not converted to ListNode)

3. **Design problems fail:**
   - Input: `["LRUCache", "put"], [[2], [1,1]]`
   - Error: "Could not find class Solution"

**Root Cause:**  
Custom test code path bypasses problem metadata entirely, using only raw input parsing without type information.

**Impact:** Custom tests don't work for 80%+ of LeetCode problems

**Fix Required:**
- Preserve problem metadata (parameter types, design mode) when custom test is added
- Apply same type conversion logic as standard tests
- Support design problems in custom tests

**Priority:** HIGH - Core feature broken

---

### 🟠 Issue #4: Multiline Expected Outputs Get Truncated
**Severity:** Major - Results in "Check Manually"  
**Location:** `content.js:382`

**Problem:**  
Expected outputs with newlines (e.g., from problem description HTML) get truncated during parsing. An output like `[[1,2],\n[3,4]]` becomes `[[1,2],`, which cannot be parsed as valid JSON, resulting in "Check Manually" instead of automatic validation.

**Example:**
```
Expected (from HTML): "[[1,2],\n[3,4]]"
Parsed as:            "[[1,2],"
Result:               Check Manually (should validate automatically)
```

**Impact:** Reduces automatic validation coverage, forces manual checking

**Fix Required:**
- Strip or normalize newlines before parsing expected output
- Handle whitespace-separated multi-line JSON
- Improve lenient parser to handle malformed JSON fragments

**Priority:** MEDIUM - Reduces UX but doesn't break core functionality

---

## Testing Infrastructure Issues

### 🟡 Issue #5: Test Suite Crashes Immediately
**Severity:** Major - Development workflow broken  
**Location:** `dev/e2e.mjs:9`

**Problem:**  
Running `npm test --prefix dev` throws `ReferenceError: ZeroWait is not defined`. The test loader tries to access a class enclosed inside an IIFE, making it unavailable to test code.

**Error:**
```
ReferenceError: ZeroWait is not defined
    at dev/e2e.mjs:9
```

**Impact:** Cannot run automated tests, development workflow broken

**Fix Required:**
- Export ZeroWait class from IIFE for test environment
- Use proper module system for testability
- Separate production bundle from test-friendly code

**Priority:** MEDIUM - Blocks automated testing but doesn't affect users

---

### 🟡 Issue #6: Custom Expected Output of `null` Treated as Missing
**Severity:** Minor - Edge case mishandled  
**Location:** `content.js:410`

**Problem:**  
When user explicitly enters `null` as expected output for custom test, it's treated as "no expected value" and produces "Check Manually" instead of comparing against `null`.

**Example:**
```
Input:    [1,2,3]
Expected: null
Result:   "Check Manually" (should compare and validate)
```

**Impact:** Cannot test functions that explicitly return `null`

**Fix Required:**
- Distinguish between "no expected value" and "expected value is null"
- Check for explicit null vs undefined/empty string
- Validate null returns correctly

**Priority:** LOW - Rare edge case

---

## Test Coverage Status

**Existing test cases:** 13 sample problems  
**Status:** All pass under Pyodide (in memory, bypassing test loader issue)

**Missing coverage:**
- Partial return problems (Issue #1)
- Nested array "any order" problems (Issue #2)
- Custom test cases (Issue #3)
- Multiline expected outputs (Issue #4)
- Null expected values (Issue #6)

**Live Chrome/LeetCode integration:** Not yet verified

---

## Priority Fix Order

### Before v0.4.0 Release:
1. **Issue #1:** Fix incorrect return count validation (CRITICAL)
2. **Issue #2:** Fix nested array sorting in "any order" (CRITICAL)
3. **Issue #3:** Fix custom test metadata loss (HIGH - core feature)
4. **Issue #5:** Fix test runner for development workflow (HIGH)

### After v0.4.0:
4. **Issue #4:** Fix multiline expected output parsing (MEDIUM)
5. **Issue #6:** Handle explicit null in custom tests (LOW)

---

## Notes

- No files changed in this investigation
- Issues discovered through code review and targeted testing
- Live Chrome/LeetCode integration requires manual verification
- All issues are reproducible with specific test cases

## Action Items

- [ ] Write regression tests for each issue
- [ ] Fix Issues #1 and #2 (false positives)
- [ ] Refactor custom test handling (Issue #3)
- [ ] Set up proper test infrastructure (Issue #5)
- [ ] Verify fixes on live LeetCode problems
- [ ] Update documentation with known limitations

---

**Discovered by:** Code review and testing, September 25, 2026
