import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { loadContentClass } from './load-content.mjs';

const dom = new JSDOM('<body></body>', { url: 'https://leetcode.com/problems/two-sum/', pretendToBeVisual: true });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  Node: dom.window.Node,
  DOMParser: dom.window.DOMParser,
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window)
});
const ZeroWait = loadContentClass();
const z = new ZeroWait();
const problem = slug => {
  const q = JSON.parse(fs.readFileSync(new URL('data/samples/' + slug + '.json', import.meta.url))).data.question;
  return { meta: JSON.parse(q.metaData), examples: q.exampleTestcaseList, exampleText: q.exampleTestcases, content: q.content };
};
const twoSum = problem('two-sum');
const tc = z.createCustomTestCase({ input: '[2,7]\n9', expected: 'null' }, twoSum);
assert.deepEqual(tc.spec.args, [[2,7], 9]);
assert.deepEqual(tc.spec.paramNames, ['nums', 'target']);
assert.equal(tc.expected.known, true);
assert.equal(tc.expected.value, null);
assert.equal(tc.anyOrder, true);
for (const slug of ['reverse-linked-list', 'invert-binary-tree', 'rotate-array', 'lru-cache']) {
  const p = problem(slug);
  const custom = z.createCustomTestCase({ input: p.examples[0], expected: '' }, p);
  assert.deepEqual(custom.spec, z.testCasesFromMetadata(p)[0].spec);
  assert.equal(custom.expected.known, false);
}
for (const [input, expected, field] of [['', '', 'input'], ['[2,7]', '', 'input'], ['[2,7],9', '', 'input'], ['[2,7]\n9', '[', 'expected']]) {
  assert.throws(() => z.createCustomTestCase({ input, expected }, twoSum), error => error.field === field);
}
z.problemCache.set('two-sum', twoSum);
z.resultsPanel = document.createElement('div');
document.body.append(z.resultsPanel);
z.pendingTestCases = z.testCasesFromMetadata(twoSum);
const results = z.pendingTestCases.map(t => ({ input: t.display, expected: t.expected, actual: t.expected.value, status: 'passed', timeMs: 1 }));
z.displayResults(results);
const query = selector => z.resultsPanel.querySelector(selector);
const queryAll = selector => [...z.resultsPanel.querySelectorAll(selector)];
query('.zerowait-custom-toggle').click();
assert.equal(query('.zerowait-custom-container').hidden, false);
query('.zerowait-custom-run-btn').click();
assert.equal(query('.zerowait-custom-input').getAttribute('aria-invalid'), 'true');
const customInputs = queryAll('.zerowait-custom-input');
customInputs[0].value = '[2,7]';
customInputs[1].value = '9';
customInputs.forEach(input => input.dispatchEvent(new dom.window.Event('input')));
assert.equal(z.customTestCases.size, 0);
z.displayResults(results);
assert.deepEqual(queryAll('.zerowait-custom-input').map(input => input.value), ['[2,7]', '9']);
z.runtimeState = 'ready';
z.worker = {};
let runs = 0;
z.handleQuickRun = () => { runs++; };
query('.zerowait-custom-run-btn').click();
assert.equal(runs, 1);
assert.equal(z.customTestCases.size, 1);
query('.zerowait-custom-clear-btn').click();
assert.equal(runs, 1);
assert.equal(z.customTestCases.size, 0);
assert.equal(z.customTestDrafts.size, 0);
z.isRunning = true;
z.updateButtonState();
assert.equal(query('.zerowait-custom-run-btn').disabled, true);
console.log('Custom case parsing, metadata, validation, drafts, clearing, and busy-state checks passed.');
