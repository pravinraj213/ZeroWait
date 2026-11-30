/**
 * Pyodide Web Worker
 * Loads Pyodide plus the ZeroWait harness (harness.py) and runs test cases in isolated namespaces.
 */

const PYODIDE_VERSION = '0.26.4';
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

let pyodide = null;
let runCase = null;
let loading = null;

async function loadRuntime(harnessSource) {
  if (runCase) return;
  if (!loading) {
    loading = (async () => {
      importScripts(`${PYODIDE_BASE}pyodide.js`);
      pyodide = await loadPyodide({ indexURL: PYODIDE_BASE });
      pyodide.runPython(harnessSource);
      runCase = pyodide.globals.get('zw_run');
    })();
  }
  try {
    await loading;
    self.postMessage({ type: 'ready' });
  } catch (error) {
    loading = null;
    self.postMessage({ type: 'init-error', error: `Failed to load Python runtime: ${error.message || error}` });
  }
}

function runTests(userCode, testCases, runId) {
  const results = [];
  for (let index = 0; index < testCases.length; index++) {
    self.postMessage({
      type: 'progress',
      runId,
      currentCase: index + 1,
      totalCases: testCases.length
    });
    const testCase = testCases[index];
    const result = {
      input: testCase.display,
      expected: testCase.expected,
      actual: null,
      stdout: '',
      error: null,
      timeMs: 0
    };
    try {
      const output = JSON.parse(runCase(userCode, JSON.stringify(testCase.spec)));
      result.actual = output.actual;
      result.stdout = output.stdout;
      result.error = output.error;
      result.timeMs = output.timeMs;
      result.returnCount = output.returnCount;
    } catch (error) {
      result.error = String(error.message || error);
    }
    results.push(result);
  }
  return results;
}

self.addEventListener('message', async (event) => {
  const { type, payload } = event.data;

  switch (type) {
    case 'init':
      await loadRuntime(payload.harness);
      break;
    case 'replay': {
      const { runId, source, spec } = payload;
      const replay = pyodide.globals.get('zw_replay');
      try {
        const emit = step => self.postMessage({ type: 'step', runId, step: JSON.parse(step) });
        const summary = JSON.parse(replay(source, JSON.stringify(spec), emit));
        self.postMessage({ type: 'replay-end', runId, ...summary });
      } catch (error) {
        self.postMessage({ type: 'replay-end', runId, error: String(error) });
      } finally {
        replay.destroy();
      }
      break;
    }
    case 'run':
      if (!runCase) {
        self.postMessage({ type: 'error', runId: payload.runId, error: 'Python runtime is not loaded yet.' });
        return;
      }
      self.postMessage({ type: 'results', runId: payload.runId, results: runTests(payload.userCode, payload.testCases, payload.runId) });
      break;
    default:
      self.postMessage({ type: 'error', error: `Unknown message type: ${type}` });
  }
});
