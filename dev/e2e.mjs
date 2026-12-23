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

const replay = py.globals.get('zw_replay');
const steps = [];
const record = source => JSON.parse(replay(source, JSON.stringify({method: 'solve', args: []}),
  step => steps.push(JSON.parse(step))));
const replayResult = record('class Solution:\n    def solve(self):\n        a = []\n        a.append(a)\n        raise ValueError("oops")');
assert.equal(steps[0].function, 'solve');
assert.equal(steps[0].line, 3);
assert.match(replayResult.error, /oops/);
assert.ok(steps.some(s => s.values.a === '[]'));
assert.ok(steps.some(s => s.event === 'exception' && s.values.a === '[<cycle>]'));
assert.ok(steps.every(s => !Object.hasOwn(s, 'returned')));
steps.length = 0;
assert.equal(record('class Solution:\n    def solve(self):\n        for i in range(2000):\n            pass').truncated, true);
assert.equal(steps.length, 500);
assert.equal(record('class Solution:\n    def solve(self):\n        return False').actual, false);
assert.equal(Object.hasOwn(replayResult, 'actual'), false);
const pointerSteps = [];
replay('class Solution:\n    def solve(self, s, t):\n        i, j = 0, 0\n        j += 1\n        i += 1\n        j = -1\n        return True',
  JSON.stringify({method: 'solve', args: ['a', 'ba']}), raw => pointerSteps.push(JSON.parse(raw)));
const medianSource = [
  'class Solution:',
  '    def findMedianSortedArrays(self, nums1, nums2):',
  '        nums = sorted(nums1 + nums2)',
  '        n = len(nums)',
  '        print(nums[n // 2])',
  '        return (nums[n // 2] + nums[n // 2 - 1]) / 2'
];
const medianSteps = [];
const medianResult = JSON.parse(replay(medianSource.join('\n'),
  JSON.stringify({method: 'findMedianSortedArrays', args: [[1, 3], [2, 4]]}),
  raw => medianSteps.push(JSON.parse(raw))));
assert.equal(medianResult.actual, 2.5);
assert.equal(medianSteps.map(step => step.printed ?? '').join(''), '3\n');
assert.equal(medianSteps.find(step => step.printed).line, 6);
assert.equal(medianSteps.at(-1).returned, '2.5');
const conditionSource = [
  'class Flag:',
  '    def __bool__(self):',
  '        self.calls += 1',
  '        return True',
  'class Solution:',
  '    def solve(self, values):',
  '        flag = Flag()',
  '        flag.calls, i = 0, 0',
  '        while i < len(values) and (flag and values[i] > 0):',
  '            i += 1',
  '        return i + flag.calls',
];
const conditionSteps = [];
const conditionResult = JSON.parse(replay(conditionSource.join('\n'),
  JSON.stringify({method: 'solve', args: [[3]]}), raw => conditionSteps.push(JSON.parse(raw))));
assert.equal(conditionResult.error, null);
assert.equal(conditionResult.actual, 2); // The custom truth test ran exactly once.
const evaluations = new Map(conditionSteps.filter(step => step.evaluated)
  .map(({evaluated}) => [evaluated.step, evaluated.entries]));
const loopSteps = conditionSteps.flatMap((step, index) => step.line === 9 ? [index] : []);
assert.equal(evaluations.get(loopSteps[0]).at(-1).value, 'True');
assert.ok(evaluations.get(loopSteps[0]).some(entry => entry.expression === 'values[i]' && entry.value === '3'));
assert.equal(evaluations.get(loopSteps[1]).at(-1).value, 'False');
assert.ok(evaluations.get(loopSteps[1]).every(entry => entry.expression !== 'values[i]'));
assert.equal(evaluations.get(conditionSteps.findIndex(step => step.line === 11)).at(-1).value, '2');
const constantSource = 'class Solution:\n    def solve(self):\n        a = ("a" + "b") * 3\n        b = "ababab"\n        return a is b';
const constantSpec = JSON.stringify({method: 'solve', args: []});
assert.equal(JSON.parse(replay(constantSource, constantSpec, () => {})).actual,
  JSON.parse(runCase(constantSource, constantSpec)).actual);
replay.destroy();

const panel = document.createElement('div');
const dialog = document.createElement('dialog');
dialog.append(panel);
document.body.append(dialog);
z.replay = {panel, steps: steps.slice(0, 2), lines: [], testCase: {expected: {known: true, value: null}}};
z.endReplay({truncated: true, actual: false});
assert.deepEqual([...panel.querySelectorAll('.zw-replay-outputs pre')].map(el => el.textContent), ['null', 'false']);
assert.equal(panel.querySelector('.zw-replay-verdict').textContent, 'Failed');
const [prev, next] = panel.querySelectorAll('button');
assert.match(panel.textContent, /recorded portion/);
assert.ok(prev.disabled);
next.click();
assert.match(panel.textContent, /Step 2\/2/);
assert.ok(next.disabled);
prev.click();
assert.match(panel.textContent, /Step 1\/2/);

const slider = panel.querySelector('input');
function pressArrow(target, key) {
  const event = new window.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true});
  target.dispatchEvent(event);
  assert.ok(event.defaultPrevented);
}
pressArrow(slider, 'ArrowRight');
assert.equal(slider.value, '2');
pressArrow(slider, 'ArrowRight');
assert.equal(slider.value, '2');
pressArrow(dialog, 'ArrowLeft');
pressArrow(dialog, 'ArrowLeft');
assert.equal(slider.value, '1');

z.replay = {panel, steps: pointerSteps, lines: []};
z.endReplay({actual: true});
const walk = panel.querySelector('.zw-walkthrough');
const pointerToggle = walk.querySelector('input');
const pointerBody = walk.querySelector('#zw-pointer-body');
const timeline = panel.querySelector('input[type=range]');
const pointerLanes = walk.querySelectorAll('.zw-pointer-cells');
assert.equal(pointerToggle.checked, false);
assert.equal(pointerToggle.disabled, true);
assert.match(walk.querySelector('.zw-pointer-toolbar').textContent, /Feature under work/);
assert.ok(pointerBody.hidden);
timeline.value = pointerSteps.findIndex(step => step.line === 4) + 1;
timeline.oninput();
assert.equal(walk.querySelector('.active'), null);
pointerToggle.click();
assert.equal(pointerToggle.checked, false);
assert.ok(pointerBody.hidden);
assert.equal(panel.querySelector('.zw-replay-structures').hidden, false);
assert.equal(panel.querySelector('.zw-structure-cell.is-pointed').textContent, "'a'");

z.replay = {panel, steps: medianSteps, lines: medianSource, testCase: {expected: {known: true, value: 2.5}}};
z.endReplay(medianResult);
assert.equal(panel.querySelector('.zw-walkthrough'), null);
const medianTimeline = panel.querySelector('input[type=range]');
const printedPanel = panel.querySelector('.zw-replay-printed');
assert.ok(printedPanel.hidden);
medianTimeline.value = medianSteps.length;
medianTimeline.oninput();
assert.equal(panel.querySelector('.current .zw-replay-return').textContent, 'Returned 2.5');
assert.equal(printedPanel.querySelector('pre').textContent, '3\n');
medianTimeline.value = 1;
medianTimeline.oninput();
assert.ok(printedPanel.hidden);
assert.ok(panel.querySelector('.zw-replay-return').hidden);

z.replay = {panel, steps: conditionSteps, lines: conditionSource, testCase: {display: 'nums = [1, 2]', expected: {known: true, value: 2}}};
z.endReplay(conditionResult);
const conditionTimeline = panel.querySelector('input[type=range]');
assert.equal(panel.querySelector('.zw-replay-input pre').textContent, 'nums = [1, 2]');
assert.equal(panel.querySelector('.zw-replay-verdict').textContent, 'Passed');
assert.ok(panel.querySelectorAll('.zw-replay-tick').length >= 1);
conditionTimeline.value = loopSteps[0] + 1;
conditionTimeline.oninput();
assert.match(panel.querySelector('.zw-replay-expressions dd[data-condition="met"]').textContent, /True/);
assert.match(panel.querySelector('.current .zw-replay-inline').textContent, /True/);
conditionTimeline.value = conditionSteps.findIndex(step => step.line === 10) + 1;
conditionTimeline.oninput();
assert.equal(panel.querySelector('.zw-replay-changed').cells[1].textContent, '0 → 1');
assert.match(panel.querySelector('.current .zw-replay-inline').textContent, /0 → 1/);
panel.querySelector('.zw-jump-event').click();
assert.ok(panel.querySelector('.current .zw-replay-return').textContent.includes('Returned'));
panel.querySelector('.zerowait-debug-source [data-line="10"]').click();
assert.equal(panel.querySelector('.current').dataset.line, '10');
conditionTimeline.value = loopSteps[1] + 1;
conditionTimeline.oninput();
assert.match(panel.querySelector('.zw-replay-expressions dd[data-condition="unmet"]').textContent, /False/);
