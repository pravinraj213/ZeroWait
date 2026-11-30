import { JSDOM } from 'jsdom';
import { loadPyodide } from 'pyodide';
import fs from 'fs';
import assert from 'node:assert/strict';
import { loadContentClass } from './load-content.mjs';
const ROOT = new URL('..', import.meta.url).pathname;
const SAMPLES = new URL('data/samples/', import.meta.url).pathname;
const dom = new JSDOM('<body></body>', { url: 'https://leetcode.com/problems/two-sum/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser, Node: dom.window.Node });
const ZeroWait = loadContentClass();
const z = new ZeroWait();

const py = await loadPyodide();
py.runPython(fs.readFileSync(`${ROOT}/harness.py`, 'utf8'));
const runCase = py.globals.get('zw_run');

const solutions = {
  'two-sum': `class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        d = {}\n        for i, n in enumerate(nums):\n            if target - n in d: return [d[target-n], i]\n            d[n] = i\n`,
  'lru-cache': `class LRUCache:\n    def __init__(self, capacity: int):\n        self.c = capacity; self.d = OrderedDict()\n    def get(self, key: int) -> int:\n        if key not in self.d: return -1\n        self.d.move_to_end(key); return self.d[key]\n    def put(self, key: int, value: int) -> None:\n        self.d[key] = value; self.d.move_to_end(key)\n        if len(self.d) > self.c: self.d.popitem(last=False)\n`,
  'rotate-array': `class Solution:\n    def rotate(self, nums: List[int], k: int) -> None:\n        k %= len(nums)\n        nums[:] = nums[-k:] + nums[:-k]\n`,
  'invert-binary-tree': `class Solution:\n    def invertTree(self, root):\n        if root: root.left, root.right = self.invertTree(root.right), self.invertTree(root.left)\n        return root\n`,
  'reverse-linked-list': `class Solution:\n    def reverseList(self, head):\n        prev = None\n        while head: head.next, prev, head = prev, head, head.next\n        return prev\n`,
  'linked-list-cycle': `class Solution:\n    def hasCycle(self, head):\n        s = f = head\n        while f and f.next:\n            s, f = s.next, f.next.next\n            if s is f: return True\n        return False\n`,
  'group-anagrams': `class Solution:\n    def groupAnagrams(self, strs):\n        d = defaultdict(list)\n        for s in strs: d[''.join(sorted(s))].append(s)\n        return list(d.values())\n`,
  'merge-sorted-array': `class Solution:\n    def merge(self, nums1, m, nums2, n):\n        nums1[:] = sorted(nums1[:m] + nums2)\n`,
  'remove-duplicates-from-sorted-array': `class Solution:\n    def removeDuplicates(self, nums):\n        unique = sorted(set(nums))\n        nums[:len(unique)] = unique\n        return len(unique)\n`,
  'median-of-two-sorted-arrays': `class Solution:\n    def findMedianSortedArrays(self, a, b):\n        c = sorted(a + b); n = len(c)\n        return c[n//2] if n % 2 else (c[n//2-1] + c[n//2]) / 2\n`,
  'remove-element': `class Solution:\n    def removeElement(self, nums, val):\n        k = 0\n        for x in nums:\n            if x != val: nums[k] = x; k += 1\n        return k\n`,
  'add-two-numbers': `class Solution:\n    def addTwoNumbers(self, l1, l2):\n        d = t = ListNode(); c = 0\n        while l1 or l2 or c:\n            v = c + (l1.val if l1 else 0) + (l2.val if l2 else 0)\n            c, v = divmod(v, 10); t.next = ListNode(v); t = t.next\n            l1 = l1 and l1.next; l2 = l2 and l2.next\n        return d.next\n`,
  'valid-parentheses': `class Solution:\n    def isValid(self, s):\n        print("checking", s)\n        st = []\n        for ch in s:\n            if ch in '([{': st.append(ch)\n            elif not st or '([{'[')]}'.index(ch)] != st.pop(): return False\n        return not st\n`,
};

for (const [slug, code] of Object.entries(solutions)) {
  const q = JSON.parse(fs.readFileSync(`${SAMPLES}${slug}.json`, 'utf8')).data.question;
  const problem = { meta: JSON.parse(q.metaData), examples: q.exampleTestcaseList, exampleText: q.exampleTestcases, content: q.content };
  try {
    const cases = z.testCasesFromMetadata(problem);
    assert.ok(cases.length > 0, `${slug}: no cases extracted`);
    z.pendingTestCases = cases;
    const raw = cases.map((tc) => ({ input: tc.display, expected: tc.expected, ...JSON.parse(runCase(code, JSON.stringify(tc.spec))) }));
    const graded = z.gradeResults(raw);
    console.log(`${slug}: ${graded.map((r) => r.status).join(', ')}`);
    for (const r of graded) if (r.status !== 'passed') console.log('   ', JSON.stringify({ input: r.input, expected: r.expected, actual: r.actual, error: r.error }));
    if (graded.some((r) => r.stdout)) console.log('    stdout:', JSON.stringify(graded[0].stdout));
    assert.deepEqual(graded.map((r) => r.status), cases.map(() => 'passed'), `${slug}: unexpected verdict`);
  } catch (e) {
    console.error(`${slug}: ${e.stack}`);
    process.exitCode = 1;
  }
}
// Fallback page parsing (no GraphQL)
const q = JSON.parse(fs.readFileSync(`${SAMPLES}two-sum.json`, 'utf8')).data.question;
document.body.innerHTML = `<div data-track-load="description_content">${q.content}</div>`;
console.log('page fallback:', JSON.stringify(z.testCasesFromPage().map((t) => [t.spec.rawInput, t.expected.value])));
assert.deepEqual(z.testCasesFromPage().map((t) => [t.spec.rawInput, t.expected.value]), [
  [[[2, 7, 11, 15], 9], [0, 1]],
  [[[3, 2, 4], 6], [1, 2]],
  [[[3, 3], 6], [0, 1]]
]);

// Group Anagrams permits order changes within groups, but still checks membership.
assert.equal(z.matches([['b', 'a'], ['c']], [['c'], ['a', 'b']], true, 'anagram-groups'), true);
assert.equal(z.matches([['b', 'a'], ['d']], [['c'], ['a', 'b']], true, 'anagram-groups'), false);
const noisy = JSON.parse(runCase('class Solution:\n    def solve(self):\n        print("x" * 30000)\n        return 1', JSON.stringify({ method: 'solve', args: [] })));
assert.equal(noisy.stdout.length, 20000 + '\n... (output truncated)'.length);
assert.match(noisy.stdout, /output truncated/);
// Outer order may vary, but nested order and returned counts matter.
assert.equal(z.matches([[3, 4], [1, 2]], [[1, 2], [3, 4]], true), true);
assert.equal(z.matches([[2, 1]], [[1, 2]], true), false);
z.pendingTestCases = [{ expected: { known: true, value: [1, 2], returnCount: 2 }, anyOrder: false }];
assert.equal(z.gradeResults([{ actual: [1, 2], returnCount: 1 }])[0].status, 'failed');
assert.equal(z.gradeResults([{ actual: [1, 2], returnCount: 2 }])[0].status, 'passed');
assert.equal(z.gradeResults([{ actual: [1, 2], returnCount: 2, error: 'failure' }])[0].status, 'failed');
z.pendingTestCases = [{ expected: { known: false }, anyOrder: false }];
assert.equal(z.gradeResults([{ actual: null }])[0].status, 'unknown');
const errorResult = JSON.parse(runCase('class Solution:\n    def solve(self):\n        raise ValueError("example error")', JSON.stringify({ method: 'solve', args: [] })));
assert.match(errorResult.error, /ValueError: example error/);
console.log('Fallback, comparison, count, unknown-output, and Python error checks passed.');
