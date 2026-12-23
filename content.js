/**
 * ZeroWait Content Script
 * Injects the Quick Run UI and coordinates between the LeetCode page, the page bridge and the Pyodide worker.
 */

(() => {
'use strict';

const FLOAT_TOLERANCE = 1e-5;
const BRIDGE_TIMEOUT_MS = 1000;
const CASE_TIMEOUT_MS = 5000;
const ANY_ORDER_PATTERN = /in any order|order of the elements may be changed/i;
const ZW_MARK = '<svg class="zerowait-mark" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect width="16" height="16" rx="3.5" fill="#111"/><path d="M3.2 4.8h6.2v1.5L5.5 9.2h4V10.8H3.2V9.2L7.2 6.3H3.2Z" fill="#fff"/><rect x="10" y="10.8" width="2.8" height="1" fill="#FF6B4A"/></svg>';
const ZW_PANEL_ACTIONS = `
        <div class="zerowait-header-actions">
          <button type="button" class="zerowait-reset-position" aria-label="Reset panel position" title="Reset position">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 8V4m0 0h4M4 4l5 5"/><path d="M20 16v4m0 0h-4m4 0-5-5"/><path d="M15 9l5-5m0 0v4m0-4h-4"/><path d="M9 15l-5 5m0 0v-4m0 4h4"/>
            </svg>
          </button>
          <button type="button" class="zerowait-minimize" aria-label="Minimize" title="Minimize">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9"/></svg>
          </button>
          <button type="button" class="zerowait-close" aria-label="Close" title="Close">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </div>`;

class ZeroWait {
  constructor() {
    this.worker = null;
    this.runtimeState = 'idle'; // idle | loading | ready | failed
    this.isRunning = false;
    this.runId = 0;
    this.runTimeoutId = null;
    this.quickRunButton = null;
    this.resultsPanel = null;
    this.problemCache = new Map();
    this.customTestDrafts = new Map();
    this.customTestCases = new Map(); // Store custom tests per problem slug
    this.customTestEditorState = new Map(); // Remember explicit editor toggles per problem
    this.bridgeRequestId = 0;
    this.buttonSearchStarted = Date.now();
    this.showFailedOnly = false;
    this.panelPosition = null;
  }

  init() {
    this.injectResultsPanel();
    this.initWorker();
    // LeetCode is a single-page app that re-renders its toolbar, so keep the button attached.
    this.ensureButton();
    setInterval(() => this.ensureButton(), 1000);
  }

  // ---------------------------------------------------------------------------
  // Worker lifecycle
  // ---------------------------------------------------------------------------

  async initWorker() {
    this.runtimeState = 'loading';
    this.updateButtonState();

    try {
      const [workerScript, harness] = await Promise.all([
        fetch(chrome.runtime.getURL('pyodide-worker.js')).then((r) => r.text()),
        fetch(chrome.runtime.getURL('harness.py')).then((r) => r.text())
      ]);

      // A blob worker runs in the page's origin, so it can load Pyodide from the CDN.
      const blobUrl = URL.createObjectURL(new Blob([workerScript], { type: 'application/javascript' }));
      const worker = new Worker(blobUrl);
      URL.revokeObjectURL(blobUrl);
      this.worker = worker;

      worker.addEventListener('message', (event) => {
        if (worker !== this.worker) return;
        this.handleWorkerMessage(event.data);
      });

      worker.addEventListener('error', (event) => {
        if (worker !== this.worker) return;
        console.error('[ZeroWait] Worker error:', event);
        this.failRuntime(`Python worker crashed: ${event.message || 'unknown error'}`);
      });

      worker.postMessage({ type: 'init', payload: { harness } });
    } catch (error) {
      console.error('[ZeroWait] Failed to create worker:', error);
      this.failRuntime(`Failed to start the Python runtime: ${error.message}`);
    }
  }

  handleWorkerMessage(data) {
    switch (data.type) {
      case 'ready':
        this.runtimeState = 'ready';
        this.updateButtonState();
        break;

      case 'init-error':
        this.failRuntime(data.error);
        break;

      case 'step':
        if (this.replay && data.runId === this.runId) this.replay.steps.push(data.step);
        break;

      case 'replay-end':
        if (this.replay && data.runId === this.runId) this.endReplay(data);
        break;

      case 'results':
        if (data.runId !== this.runId) return;
        this.finishRun();
        this.displayResults(this.gradeResults(data.results));
        break;

      case 'progress':
        if (data.runId !== this.runId) return;
        if (this.runTimeoutId !== null) clearTimeout(this.runTimeoutId);
        this.runTimeoutId = setTimeout(() => this.handleRunTimeout(CASE_TIMEOUT_MS, data.currentCase), CASE_TIMEOUT_MS);
        this.updateRunProgress(data);
        break;

      case 'error':
        if (data.runId !== undefined && data.runId !== this.runId) return;
        this.finishRun();
        this.displayError(data.error);
        break;
    }
  }

  failRuntime(message) {
    this.worker?.terminate();
    this.worker = null;
    this.runtimeState = 'failed';
    if (this.isRunning) this.finishRun();
    this.updateButtonState();
    this.displayError(`${message}\n\nClick "Retry" to try loading it again.`);
  }

  restartWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.initWorker();
  }

  finishRun() {
    if (this.runTimeoutId !== null) {
      clearTimeout(this.runTimeoutId);
      this.runTimeoutId = null;
    }
    this.isRunning = false;
    this.updateButtonState();
  }

  handleRunTimeout(timeout, caseNumber = null) {
    if (!this.isRunning) return;
    console.warn('[ZeroWait] Terminating unresponsive worker');
    this.runId++;
    this.finishRun();
    this.displayError(
      `Time Limit Exceeded: ${caseNumber ? `case ${caseNumber}` : "execution"} took longer than ${timeout / 1000}s ` +
      '(possible infinite loop). The Python runtime is restarting.'
    );
    this.restartWorker();
  }

  showRunProgress() {
    this.showPanel(`
      <div class="zerowait-header zerowait-run-header">
        <h3><span class="zerowait-mini-summary zerowait-run-mini-summary">Preparing…</span><span class="zerowait-full-title">${ZW_MARK}<span class="zerowait-brand">ZeroWait</span><span class="zerowait-title-divider" aria-hidden="true"></span>Test run</span></h3>
        ${ZW_PANEL_ACTIONS}
        <div class="zerowait-progress-bar"><div class="zerowait-progress-fill"></div></div>
      </div>
      <div class="zerowait-run-progress" role="status" aria-live="polite">
        <div class="zerowait-run-progress-heading">
          <strong class="zerowait-run-progress-label">Preparing examples…</strong>
          <span class="zerowait-run-progress-detail">Getting your code and visible examples ready.</span>
        </div>
        <div class="zerowait-run-progress-track is-indeterminate" role="progressbar" aria-label="Example run progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div class="zerowait-run-progress-fill"></div>
        </div>
      </div>
    `);
  }

  updateRunProgress({ currentCase, totalCases }) {
    if (!this.resultsPanel?.querySelector('.zerowait-run-progress')) this.showRunProgress();
    const label = this.resultsPanel.querySelector('.zerowait-run-progress-label');
    const detail = this.resultsPanel.querySelector('.zerowait-run-progress-detail');
    const track = this.resultsPanel.querySelector('.zerowait-run-progress-track');
    const fill = this.resultsPanel.querySelector('.zerowait-run-progress-fill');
    const miniSummary = this.resultsPanel.querySelector('.zerowait-run-mini-summary');
    const compactFill = this.resultsPanel.querySelector('.zerowait-progress-fill');
    if (!label || !detail || !track || !fill || !totalCases) return;

    const completed = Math.max(0, currentCase - 1);
    const remaining = Math.max(0, totalCases - currentCase);
    label.textContent = `Running example ${currentCase} of ${totalCases}`;
    detail.textContent = `${completed} completed · ${remaining} remaining after this`;
    if (miniSummary) miniSummary.textContent = `${currentCase}/${totalCases}`;
    track.classList.remove('is-indeterminate');
    track.setAttribute('aria-valuemax', String(totalCases));
    track.setAttribute('aria-valuenow', String(completed));
    track.setAttribute('aria-valuetext', `Example ${currentCase} of ${totalCases} running; ${remaining} remaining after this`);
    fill.style.width = `${(completed / totalCases) * 100}%`;
    if (compactFill) compactFill.style.width = `${(completed / totalCases) * 100}%`;
  }

  // ---------------------------------------------------------------------------
  // UI injection
  // ---------------------------------------------------------------------------

  createButton() {
    // Create separator line
    const separator = document.createElement('div');
    separator.className = 'w-[1px] flex-none bg-layer-bg-gray dark:bg-layer-bg-gray';
    
    // Create button container
    const container = document.createElement('div');
    container.className = 'group flex flex-none items-center justify-center hover:bg-fill-quaternary dark:hover:bg-fill-quaternary';
    
    const button = document.createElement('button');
    button.id = 'zerowait-quick-run';
    button.type = 'button';
    button.className = 'zerowait-button font-medium items-center whitespace-nowrap focus:outline-none inline-flex rounded-none p-1.5 bg-transparent dark:bg-transparent text-text-primary dark:text-text-primary';
    button.setAttribute('aria-label', 'Test');
    button.title = 'Test (Alt+Enter)';
    button.innerHTML = `
      <span class="zerowait-button-icon" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512" fill="currentColor">
          <path d="M437.2 403.5L320 215V64h8c13.3 0 24-10.7 24-24V24c0-13.3-10.7-24-24-24H120c-13.3 0-24 10.7-24 24v16c0 13.3 10.7 24 24 24h8v151L10.8 403.5C-18.5 450.6 15.3 512 70.9 512h306.2c55.7 0 89.4-61.5 60.1-108.5zM137.9 320l48.2-77.6c3.7-5.2 5.8-11.6 5.8-18.4V64h64v160c0 6.9 2.2 13.2 5.8 18.4l48.2 77.6h-172z"/>
        </svg>
      </span>
    `;
    button.addEventListener('click', () => this.handleButtonClick());
    
    container.appendChild(button);
    
    // Create wrapper to hold both separator and container
    const wrapper = document.createElement('div');
    wrapper.className = 'zerowait-button-wrapper flex';
    wrapper.appendChild(separator);
    wrapper.appendChild(container);
    
    return wrapper;
  }

  ensureButton() {
    const runButton = document.querySelector('[data-e2e-locator="console-run-button"]');
    const existing = document.querySelector('.zerowait-button-wrapper');
    
    if (runButton && !existing) {
      // Position button near (after) the Run button
      const wrapper = this.createButton();
      this.quickRunButton = wrapper.querySelector('#zerowait-quick-run');
      
      // Insert after the Run button's parent group
      const buttonGroup = runButton.closest('.group');
      if (buttonGroup?.parentElement) {
        buttonGroup.parentElement.insertBefore(wrapper, buttonGroup.nextSibling);
      } else {
        // Fallback: insert after Run button
        runButton.parentElement.insertBefore(wrapper, runButton.nextSibling);
      }
      
      this.updateButtonState();
    }
  }

  injectResultsPanel() {
    this.resultsPanel = document.createElement('div');
    this.resultsPanel.id = 'zerowait-results';
    this.resultsPanel.className = 'zerowait-results hidden';
    this.resultsPanel.setAttribute('role', 'region');
    this.resultsPanel.setAttribute('aria-label', 'ZeroWait test results');
    this.resultsPanel.tabIndex = -1;
    document.body.appendChild(this.resultsPanel);

    // Use capture phase to intercept Alt+Enter before Monaco editor gets it
    window.addEventListener('keydown', (event) => {
      if (this.resultsPanel.querySelector('dialog[open]')) return;
      if (event.altKey && event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        this.handleButtonClick();
      } else if (event.key === 'Escape' && !this.resultsPanel.classList.contains('hidden')) {
        event.preventDefault();
        this.resultsPanel.classList.add('hidden');
        this.quickRunButton?.focus();
      }
    }, true);
  }

  updateButtonState() {
    this.resultsPanel?.querySelectorAll('.zerowait-custom-run-btn, .zerowait-custom-clear-btn, .zerowait-delete-custom-btn').forEach(button => {
      button.disabled = this.isRunning;
    });
    const customRun = this.resultsPanel?.querySelector('.zerowait-custom-run-btn');
    const customRunLabel = customRun?.querySelector('.zerowait-custom-run-label');
    if (customRunLabel) customRunLabel.textContent = this.isRunning ? 'Running…' : 'Run all tests';
    else if (customRun) customRun.textContent = this.isRunning ? 'Running…' : 'Run all tests';
    const button = this.quickRunButton;
    if (!button) return;

    if (this.isRunning) {
      button.disabled = true;
      button.setAttribute('aria-label', 'Running tests');
      button.title = 'Running tests…';
      button.dataset.state = 'running';
    } else if (this.runtimeState === 'ready') {
      button.disabled = false;
      button.setAttribute('aria-label', 'Run local tests');
      button.title = 'Test (Alt+Enter)';
      button.dataset.state = 'ready';
    } else if (this.runtimeState === 'failed') {
      button.disabled = false;
      button.setAttribute('aria-label', 'Retry');
      button.title = 'Retry';
      button.dataset.state = 'failed';
    } else {
      button.disabled = true;
      button.setAttribute('aria-label', 'Preparing Python runtime');
      button.title = 'Preparing Python…';
      button.dataset.state = 'loading';
    }
  }

  handleButtonClick() {
    if (this.runtimeState === 'failed') {
      this.resultsPanel.classList.add('hidden');
      this.restartWorker();
    } else {
      this.handleQuickRun();
    }
  }

  // ---------------------------------------------------------------------------
  // Code extraction
  // ---------------------------------------------------------------------------

  requestBridge(type, payload = {}, timeoutMs = BRIDGE_TIMEOUT_MS) {
    return new Promise((resolve) => {
      const id = ++this.bridgeRequestId;
      const onMessage = (event) => {
        if (event.source !== window || event.data?.source !== 'zerowait-bridge' || event.data.id !== id) return;
        window.removeEventListener('message', onMessage);
        clearTimeout(timer);
        resolve(event.data);
      };
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMessage);
        resolve(null);
      }, timeoutMs);
      window.addEventListener('message', onMessage);
      window.postMessage({ source: 'zerowait-content', type, id, ...payload }, window.location.origin);
    });
  }

  /**
   * Ask the MAIN-world bridge for the Monaco model contents; fall back to the rendered DOM.
   */
  async getUserCode() {
    const fromBridge = await this.requestBridge('get-code');

    if (fromBridge?.code) {
      if (fromBridge.language && !/python/i.test(fromBridge.language)) {
        throw new Error(`The editor language is "${fromBridge.language}". ZeroWait only runs Python 3 — switch the language to Python3.`);
      }
      return fromBridge.code;
    }

    console.warn('[ZeroWait] Monaco bridge unavailable, reading code from the DOM (long solutions may be cut off)');
    return this.extractCodeFromDom();
  }

  extractCodeFromDom() {
    const editor = document.querySelector('.monaco-editor .view-lines');
    if (!editor) {
      throw new Error('Could not find the code editor. Make sure the editor is visible.');
    }
    // Monaco positions lines absolutely, so DOM order isn't guaranteed to be source order.
    const lines = Array.from(editor.querySelectorAll('.view-line'))
      .map((line) => ({ top: parseFloat(line.style.top) || 0, text: line.textContent || '' }))
      .sort((a, b) => a.top - b.top)
      .map((line) => line.text);
    return lines.join('\n').replace(/ /g, ' ');
  }

  // ---------------------------------------------------------------------------
  // Problem data and test cases
  // ---------------------------------------------------------------------------

  getSlug() {
    const match = window.location.pathname.match(/^\/problems\/([^/]+)/);
    return match ? match[1] : null;
  }

  parseQuestionPayload(question) {
    if (!question?.metaData) return null;
    return {
      meta: JSON.parse(question.metaData),
      examples: question.exampleTestcaseList || null,
      exampleText: question.exampleTestcases || '',
      content: question.content || ''
    };
  }

  /**
   * Read problem metadata embedded in Next.js __NEXT_DATA__ when it matches the active slug.
   */
  extractProblemFromPageData(slug) {
    try {
      const raw = document.getElementById('__NEXT_DATA__')?.textContent;
      if (!raw) return null;
      const root = JSON.parse(raw);
      const queue = [root?.props?.pageProps];
      const seen = new Set();
      while (queue.length) {
        const node = queue.shift();
        if (!node || typeof node !== 'object' || seen.has(node)) continue;
        seen.add(node);
        const q = node.question;
        if (q && typeof q === 'object' && q.titleSlug === slug && q.metaData) {
          return this.parseQuestionPayload(q);
        }
        for (const value of Array.isArray(node) ? node : Object.values(node)) {
          if (value && typeof value === 'object') queue.push(value);
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  async fetchProblem(slug) {
    if (this.problemCache.has(slug)) return this.problemCache.get(slug);

    const fromPageData = this.extractProblemFromPageData(slug);
    if (fromPageData) {
      this.problemCache.set(slug, fromPageData);
      return fromPageData;
    }

    const query = `query ($titleSlug: String!) {
      question(titleSlug: $titleSlug) { metaData exampleTestcaseList exampleTestcases content }
    }`;

    try {
      let result = null;
      if (document.documentElement?.dataset?.zerowaitBridge === '1') {
        result = await this.requestBridge('fetch-problem', { slug, query }, 5000);
      }

      if (!result) {
        // Never send session/CSRF cookies or accept Set-Cookie on extension metadata fetches.
        const response = await fetch('/graphql/', {
          method: 'POST',
          credentials: 'omit',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, variables: { titleSlug: slug } })
        });
        result = {
          ok: response.ok,
          status: response.status,
          json: response.ok ? await response.json() : null
        };
      }

      if (result.error) {
        throw new Error(result.error);
      }

      if (!result.ok) {
        console.warn(`[ZeroWait] GraphQL returned ${result.status}, falling back to page parsing`);
        return null;
      }

      const problem = this.parseQuestionPayload(result.json?.data?.question);
      if (!problem) {
        console.warn('[ZeroWait] Incomplete metadata, falling back to page parsing');
        return null;
      }

      this.problemCache.set(slug, problem);
      return problem;
    } catch (error) {
      // Silently fall back to page parsing - never let GraphQL errors surface
      console.warn('[ZeroWait] Metadata fetch failed, using page fallback:', error.message);
      return null;
    }
  }

  /**
   * Pair up the "Input:" / "Output:" labels of a problem description, in order.
   */
  extractExamples(root) {
    const examples = [];
    let pending = null;
    for (const label of root.querySelectorAll('strong, b')) {
      const kind = label.textContent.trim().replace(/:$/, '').trim().toLowerCase();
      if (kind !== 'input' && kind !== 'output') continue;
      const value = this.textAfterLabel(label);
      if (kind === 'input') {
        pending = { input: value, output: null };
        examples.push(pending);
      } else if (pending && pending.output === null) {
        pending.output = value;
      }
    }
    return examples;
  }

  textAfterLabel(label) {
    let text = '';
    for (let node = label.nextSibling; node; node = node.nextSibling) {
      if (node.nodeType === Node.ELEMENT_NODE && ['STRONG', 'B'].includes(node.tagName)) break;
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
        text += '\n';
        continue;
      }
      const chunk = node.textContent || '';
      text += chunk;
    }
    return text.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  }

  async buildTestCases() {
    const slug = this.getSlug();
    let problem = null;
    if (slug) {
      problem = await this.fetchProblem(slug);
    }
    
    const baseTestCases = problem ? this.testCasesFromMetadata(problem) : this.testCasesFromPage();
    if (!baseTestCases.length) throw new Error('No visible example test cases were found for this problem.');
    
    const customTest = this.customTestCases.get(slug);
    if (customTest) baseTestCases.push(this.createCustomTestCase(customTest, problem));

    return baseTestCases;
  }

  createCustomTestCase({ input, expected }, problem = this.problemCache.get(this.getSlug())) {
    const fail = (message, field = 'input') => {
      const error = new Error(message);
      error.field = field;
      throw error;
    };
    const parse = (text, label, field = 'input') => {
      try { return JSON.parse(text); }
      catch { fail(label + ' must be a valid value. Put text in double quotes; use null for an empty node.', field); }
    };
    if (!input.trim()) fail('Enter an input before running your test.');
    const lines = input.trim().split('\n').map(line => line.trim()).filter(Boolean);
    lines.forEach((line, index) => parse(line, 'Input on line ' + (index + 1)));
    const meta = problem?.meta;
    if (meta) {
      const count = meta.systemdesign || meta.classname ? 2 : (meta.params || []).length;
      if (lines.length !== count) fail('Enter ' + count + ' lines: one value for each parameter, in order.');
      if (meta.systemdesign || meta.classname) {
        const [ops, args] = lines.map(line => JSON.parse(line));
        if (!Array.isArray(ops) || !Array.isArray(args) || !ops.length ||
            ops.length !== args.length || ops.some(op => typeof op !== 'string') ||
            args.some(arg => !Array.isArray(arg))) {
          fail('Use an operations array and an equally sized array of argument arrays.');
        }
        if (ops[0] !== meta.classname) fail('The first operation must be "' + meta.classname + '".');
      }
    }
    const expectedText = expected.trim();
    const expectedResult = expectedText
      ? { known: true, value: parse(expectedText, 'Expected output', 'expected'), raw: expectedText }
      : { known: false, value: null, raw: '(not provided)' };
    const testCase = problem
      ? this.testCasesFromMetadata({ ...problem, examples: [lines.join('\n')] }, true)[0]
      : { 
          display: lines.join('\n'), 
          anyOrder: false, 
          spec: {
            mode: 'function', rawInput: lines.length === 1 ? JSON.parse(lines[0]) : lines.map(line => JSON.parse(line))
          } 
        };
    return { ...testCase, expected: expectedResult, isCustom: true };
  }

  testCasesFromMetadata({ meta, examples, exampleText, content }, preferProvidedExamples = false) {
    const doc = new DOMParser().parseFromString(content, 'text/html');
    const descriptionExamples = this.extractExamples(doc.body).filter((example) => example.input);
    const outputs = descriptionExamples.map((example) => example.output);
    const isDesignProblem = Boolean(meta.systemdesign || meta.classname);
    const hasPairedDescriptionExamples = !preferProvidedExamples && !isDesignProblem && descriptionExamples.length > 0 &&
      descriptionExamples.every((example) => example.output !== null);
    const providedExamples = examples?.length ? examples : (exampleText ? [exampleText] : []);
    const inputExamples = hasPairedDescriptionExamples
      ? descriptionExamples.map((example) => example.input)
      : providedExamples;
    const anyOrder = ANY_ORDER_PATTERN.test(doc.body.textContent || '');

    if (isDesignProblem) {
      const lines = inputExamples;
      const ctorTypes = (Object.hasOwn(meta, 'constructor') ? meta.constructor.params || [] : []).map((p) => p.type);
      const methodTypes = Object.fromEntries((meta.methods || []).map((m) => [m.name, (m.params || []).map((p) => p.type)]));
      return lines.map((text, index) => {
        const [opsLine, argsLine] = text.split('\n');
        const ops = JSON.parse(opsLine);
        const opArgs = JSON.parse(argsLine);
        return {
          display: `${opsLine}\n${argsLine}`,
          expected: this.parseExpected(outputs[index]),
          anyOrder: false,
          spec: { mode: 'design', ops, opArgs, ctorTypes, methodTypes }
        };
      });
    }

    const params = meta.params || [];
    let inputs = inputExamples;
    if (!inputs?.length) {
      const lines = exampleText.split('\n');
      const size = Math.max(params.length, 1);
      inputs = [];
      for (let i = 0; i + size <= lines.length; i += size) inputs.push(lines.slice(i, i + size).join('\n'));
    }

    const unsupported = params.find((p) => /^(Node|NestedInteger)\b|<(Node|NestedInteger)>/.test(p.type));
    if (unsupported) {
      throw new Error(`This problem uses the "${unsupported.type}" type, which Quick Run doesn't support yet.`);
    }

    return inputs.map((text, index) => {
      const lines = text.split('\n');
      const parsedInput = hasPairedDescriptionExamples ? this.parseValue(text) : null;
      const args = hasPairedDescriptionExamples
        ? (params.length === 1 ? [parsedInput] : parsedInput)
        : lines.map((line) => JSON.parse(line));
      const display = hasPairedDescriptionExamples
        ? args.map((value, i) => `${params[i]?.name || `Input ${i + 1}`} = ${JSON.stringify(value)}`).join('\n')
        : lines.map((line, i) => (params[i] ? `${params[i].name} = ${line}` : line)).join('\n');
      return {
        display,
        expected: this.parseExpected(outputs[index]),
        anyOrder,
        comparison: meta.name === "groupAnagrams" ? "anagram-groups" : null,
        spec: {
          mode: 'function',
          method: meta.name,
          args,
          paramTypes: params.map((p) => p.type),
          paramNames: params.map((p) => p.name),
          returnType: meta.return?.type || null,
          outputIndex: meta.output?.paramindex ?? null,
          outputSize: meta.output?.size ?? null
        }
      };
    });
  }

  testCasesFromPage() {
    const description = document.querySelector('[data-track-load="description_content"]') || document.body;
    const examples = this.extractExamples(description).filter((example) => example.input);
    if (examples.length === 0) {
      throw new Error('No example test cases found on this page.');
    }
    const anyOrder = ANY_ORDER_PATTERN.test(description.textContent || '');
    return examples.map((example) => ({
      display: example.input,
      expected: this.parseExpected(example.output),
      anyOrder,
      spec: { mode: 'function', rawInput: this.parseValue(example.input) }
    }));
  }

  /**
   * Parse an expected-output string. Returns { value, known } where `known` is false when the
   * output is prose (e.g. "2, nums = [1,2,_]") and can't be compared automatically.
   */
  parseExpected(text) {
    if (text === null || text === undefined || text === '') return { known: false, value: null, raw: text || '' };
    try {
      return { known: true, value: JSON.parse(text), raw: text };
    } catch {
      // Fall through to the lenient parser.
    }
    // "2, nums = [1,2,_]": LeetCode only judges the array prefix, so drop the "_" placeholders.
    const prefix = text.match(/^\s*(-?\d+)\s*(?:,|\s)\s*\w+\s*=\s*(\[[\s\S]*\])\s*$/);
    if (prefix) {
      try {
        return { known: true, value: JSON.parse(prefix[2].replace(/,?\s*_\s*/g, '').replace(/\[\s*,/, '[')), returnCount: Number(prefix[1]), raw: text };
      } catch {
        // Fall through to the lenient parser.
      }
    }
    const value = this.parseValue(text);
    const known = !(typeof value === 'string' && value === text.trim()) && !JSON.stringify(value).includes('"_"');
    return { known, value, raw: text };
  }

  /**
   * Lenient parser for example values written like "nums = [1,2], target = 3" or "True".
   */
  parseValue(str) {
    str = str.trim();

    const parts = this.splitTopLevel(str, [',', '\n']);
    const assignments = parts.map((part) => this.findTopLevelCharacter(part, '='));
    if (assignments.length > 0 && assignments.every((index) => index > 0)) {
      const parsed = parts.map((part, index) => this.parseValue(part.slice(assignments[index] + 1)));
      return parsed.length === 1 ? parsed[0] : parsed;
    }

    if (str === 'null' || str === 'None') return null;
    if (str === 'true' || str === 'True') return true;
    if (str === 'false' || str === 'False') return false;

    try {
      return JSON.parse(str);
    } catch {
      // Continue to other parsing strategies
    }

    if ((str.startsWith('[') && str.endsWith(']')) || (str.startsWith('(') && str.endsWith(')'))) {
      const inner = str.slice(1, -1).trim();
      return inner ? this.splitTopLevel(inner, ',').map((item) => this.parseValue(item)) : [];
    }

    if (str !== '' && !isNaN(str)) return Number(str);

    if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
      return str.slice(1, -1);
    }

    return str;
  }

  splitTopLevel(str, separators) {
    const parts = [];
    let start = 0;
    this.scanTopLevel(str, (char, index) => {
      if (separators.includes(char)) {
        parts.push(str.slice(start, index).trim());
        start = index + 1;
      }
      return false;
    });
    parts.push(str.slice(start).trim());
    return parts.filter(Boolean);
  }

  findTopLevelCharacter(str, character) {
    return this.scanTopLevel(str, (char) => char === character);
  }

  /**
   * Walk `str` outside of quotes and brackets; returns the first index where `visit` returns true.
   */
  scanTopLevel(str, visit) {
    const brackets = { '[': ']', '{': '}', '(': ')' };
    const stack = [];
    let quote = null;
    let escaped = false;
    for (let index = 0; index < str.length; index++) {
      const char = str[index];
      if (quote) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === quote) quote = null;
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (brackets[char]) {
        stack.push(brackets[char]);
      } else if (stack.length && char === stack[stack.length - 1]) {
        stack.pop();
      } else if (stack.length === 0 && visit(char, index)) {
        return index;
      }
    }
    return -1;
  }

  // ---------------------------------------------------------------------------
  // Running and grading
  // ---------------------------------------------------------------------------

  async handleQuickRun() {
    if (this.isRunning || this.runtimeState !== 'ready' || !this.worker) return;

    this.isRunning = true;
    const runId = ++this.runId;
    this.updateButtonState();
    this.showRunProgress();

    try {
      const [userCode, testCases] = await Promise.all([this.getUserCode(), this.buildTestCases()]);
      if (runId !== this.runId) return;
      if (!userCode.trim()) throw new Error('The editor is empty.');

      this.recordedSource = userCode;
      this.pendingTestCases = testCases;
      const timeout = CASE_TIMEOUT_MS;
      this.runTimeoutId = setTimeout(() => this.handleRunTimeout(timeout), timeout);
      this.worker.postMessage({
        type: 'run',
        payload: {
          runId,
          userCode,
          testCases: testCases.map(({ display, expected, spec }) => ({ display, expected, spec }))
        }
      });
    } catch (error) {
      console.error('[ZeroWait] Run failed:', error);
      this.finishRun();
      this.displayError(error.message);
    }
  }

  gradeResults(results) {
    return results.map((result, index) => ({
      ...result,
      status: this.caseStatus(result, this.pendingTestCases[index])
    }));
  }

  caseStatus(result, {expected, anyOrder, comparison}) {
    if (result.error) return 'failed';
    if (!expected.known) return 'unknown';
    return (expected.returnCount === undefined || result.returnCount === expected.returnCount) &&
      this.matches(result.actual, expected.value, anyOrder, comparison) ? 'passed' : 'failed';
  }

  matches(actual, expected, anyOrder, comparison = null) {
    if (this.deepEqual(actual, expected)) return true;
    if (comparison === 'anagram-groups') {
      if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) return false;
      const remaining = expected.slice();
      for (const group of actual) {
        const index = remaining.findIndex(candidate => this.unorderedEqual(group, candidate));
        if (index < 0) return false;
        remaining.splice(index, 1);
      }
      return true;
    }
    if (!anyOrder || !Array.isArray(actual) || !Array.isArray(expected)) return false;
    return this.unorderedEqual(actual, expected);
  }

  unorderedEqual(actual, expected) {
    if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) return false;
    const unmatched = expected.slice();
    for (const item of actual) {
      const matchIndex = unmatched.findIndex((candidate) => this.deepEqual(item, candidate));
      if (matchIndex < 0) return false;
      unmatched.splice(matchIndex, 1);
    }
    return unmatched.length === 0;
  }

  deepEqual(a, b) {
    if (typeof a === 'number' && typeof b === 'number') {
      return a === b || Math.abs(a - b) <= FLOAT_TOLERANCE;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      return a.length === b.length && a.every((item, index) => this.deepEqual(item, b[index]));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const keys = Object.keys(a);
      return keys.length === Object.keys(b).length && keys.every((key) => this.deepEqual(a[key], b[key]));
    }
    return a === b;
  }

  // ---------------------------------------------------------------------------
  // Results panel
  // ---------------------------------------------------------------------------

  displayResults(results) {
    const customIndex = this.pendingTestCases.findIndex((testCase) => testCase.isCustom);
    const exampleResults = results.filter((_, index) => index !== customIndex);
    const customResult = customIndex >= 0 ? results[customIndex] : null;
    const passCount = exampleResults.filter((r) => r.status === 'passed').length;
    const failCount = exampleResults.filter((r) => r.status === 'failed').length;
    const allFailCount = results.filter((r) => r.status === 'failed').length;
    if (allFailCount === 0) this.showFailedOnly = false;
    const totalTime = results.reduce((sum, r) => sum + (r.timeMs || 0), 0);
    const summaryClass = allFailCount > 0 ? 'failure' : results.every((r) => r.status === 'passed') ? 'success' : 'unknown';
    const summaryText = allFailCount > 0
      ? (results.some((r) => r.error) ? 'Runtime error' : customResult?.status === 'failed' && failCount === 0 ? 'Custom test failed' : 'Some examples failed')
      : results.every((r) => r.status === 'passed') ? 'All tests passed'
        : customResult?.status === 'unknown' ? 'Review custom test output' : 'Review results';
    
    const statusIcon = allFailCount > 0
      ? '<svg class="zerowait-summary-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8 2.146 2.854z"/></svg>'
      : results.length > 0 && results.every((result) => result.status === 'passed')
      ? '<svg class="zerowait-summary-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/></svg>'
      : '<svg class="zerowait-summary-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/></svg>';
    
    const miniSummary = `${statusIcon}${passCount}/${exampleResults.length} examples${customResult ? ` · Custom ${customResult.status}` : ''} · ${this.formatTime(totalTime)}`;
    
    // Progress bar
    const progressPercent = exampleResults.length ? (passCount / exampleResults.length) * 100 : 0;
    const progressBar = `
      <div class="zerowait-progress-bar">
        <div class="zerowait-progress-fill" style="width: ${progressPercent}%"></div>
      </div>
    `;

    let html = `
      <div class="zerowait-header" data-summary-class="${summaryClass}">
        <h3><span class="zerowait-mini-summary">${miniSummary}</span><span class="zerowait-full-title">${ZW_MARK}<span class="zerowait-brand">ZeroWait</span><span class="zerowait-title-divider" aria-hidden="true"></span>Test results<span class="zerowait-local-badge">Local check</span></span></h3>
        ${ZW_PANEL_ACTIONS}
        ${progressBar}
      </div>
      <div class="zerowait-summary ${summaryClass}" role="status">
        <span class="zerowait-summary-status">${statusIcon}${summaryText}</span>
        <span class="zerowait-summary-detail"><span>${passCount} of ${exampleResults.length} visible examples passed${customResult ? ` · Custom test: ${customResult.status === 'passed' ? 'passed' : customResult.status === 'failed' ? 'failed' : 'output only'}` : ''}</span><span class="zerowait-summary-time">${this.formatTime(totalTime)}</span></span>
        <p class="zerowait-local-note">Local check only. LeetCode’s hidden tests still determine submission results.</p>
      </div>
      <div class="zerowait-result-tools">
        ${allFailCount > 0 ? `<button type="button" class="zerowait-filter-btn" aria-pressed="${this.showFailedOnly}">${this.showFailedOnly ? 'Show all cases' : 'Show errors only'}</button>` : ''}
        <span class="zerowait-case-tools"><button type="button" class="zerowait-toggle-cases">Expand all</button></span>
      </div>
      <div class="zerowait-content">
      <div class="zerowait-test-cases">
    `;

    const icons = {
      passed: '<svg class="zerowait-icon" viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/></svg>',
      failed: '<svg class="zerowait-icon" viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8 2.146 2.854z"/></svg>',
      unknown: '<svg class="zerowait-icon" viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/></svg>'
    };

    results.forEach((result, index) => {
      const testCase = this.pendingTestCases[index];
      const isCustom = testCase?.isCustom || false;
      
      const block = (label, content, extraClass = '', isDiffContent = false) => {
        const escapedContent = isDiffContent ? content : this.escapeHtml(content).replace(/"/g, '&quot;');
        const copyContent = isDiffContent ? this.escapeHtml(content).replace(/"/g, '&quot;') : escapedContent;
        return `
        <div class="zerowait-io">
          <div class="zerowait-label">
            ${label}
            <button class="zerowait-copy-btn" data-copy-content="${copyContent}" title="Copy" aria-label="Copy ${label}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
            </button>
          </div>
          <div class="zerowait-value ${extraClass}">${isDiffContent ? content : this.escapeHtml(content)}</div>
        </div>`;
      };

      let body = block('Input', result.input);
      
      if (result.error) {
        body += block('Error', result.error, 'zerowait-error');
      } else {
        const actualValue = JSON.stringify(result.actual);
        const expectedKnown = result.expected.known;
        const expectedValue = expectedKnown ? JSON.stringify(result.expected.value) : result.expected.raw || '(not available)';

        if (result.expected.returnCount !== undefined && result.returnCount !== undefined &&
            result.returnCount !== result.expected.returnCount) {
          body += block('Returned count', String(result.returnCount), 'zerowait-error');
          body += block('Expected count', String(result.expected.returnCount), 'zerowait-error');
        }
        
        // Use diff highlighting for failed tests where we know the expected value
        if (result.status === 'failed' && expectedKnown) {
          const diff = this.createDiff(expectedValue, actualValue);
          body += block('Output', diff.actual, 'zerowait-diff-output', true);
          body += block('Expected', diff.expected, 'zerowait-diff-output', true);
        } else {
          body += block('Output', actualValue);
          body += block('Expected', expectedValue);
        }
      }
      
      if (result.stdout) body += block('Stdout', result.stdout);

      const caseLabel = isCustom 
        ? '<span class="zerowait-custom-badge">Custom</span>' 
        : `Case ${index + 1}`;
      
      const deleteBtn = isCustom 
        ? '<button class="zerowait-delete-custom-btn" title="Delete custom test" aria-label="Delete custom test"><svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4L4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg></button>'
        : '';

      const expanded = false;
      const statusLabel = { passed: 'Passed', failed: 'Failed', unknown: 'Review' }[result.status];
      html += `
        <div class="zerowait-test-case ${result.status} ${expanded ? '' : 'collapsed'} ${isCustom ? 'zerowait-custom-case' : ''}">
          <div class="zw-case-toolbar"><button type="button" class="zerowait-test-header" aria-expanded="${expanded}">
            ${icons[result.status]}
            <span>${caseLabel}</span>
            <span class="zerowait-case-status">${statusLabel}</span>
            ${result.error ? '' : `<span class="zerowait-time">${this.formatTime(result.timeMs)}</span>`}
            <svg class="zerowait-expand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </button><button type="button" class="zw-secondary-action" data-replay="${index}" aria-haspopup="dialog" aria-label="Replay ${isCustom ? 'custom case' : 'case ' + (index + 1)}">
            <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 6a5.2 5.2 0 1 1 .3 4M3 2.5V6h3.5"/></svg>Replay</button>${deleteBtn}</div>
          <div class="zerowait-test-body">${body}</div>
        </div>
      `;
    });

    html += `</div>
      <div class="zerowait-custom-test">
        <button class="zerowait-custom-toggle" aria-controls="zerowait-custom-editor" aria-expanded="false">
          <svg class="zerowait-toggle-icon" viewBox="0 0 20 20" fill="currentColor">
            <path fill-rule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clip-rule="evenodd"/>
          </svg>
          <span>Custom test case</span>
        </button>
        <div id="zerowait-custom-editor" class="zerowait-custom-container" hidden>
          <p id="zerowait-custom-help" class="zerowait-custom-help">Enter each value as shown in the LeetCode examples. Put lists in square brackets, text in quotes, and numbers as plain numbers.</p>
          <div class="zerowait-custom-inputs"></div>
          <div class="zerowait-custom-field">
            <label class="zerowait-custom-label" for="zerowait-custom-expected">Expected output <span>(optional)</span></label>
            <textarea id="zerowait-custom-expected" class="zerowait-custom-expected" placeholder="Leave blank to inspect the output" rows="2" spellcheck="false" aria-describedby="zerowait-expected-help zerowait-custom-error"></textarea>
          </div>
          <p id="zerowait-expected-help" class="zerowait-custom-help">Leave blank to see the output without comparison. Enter an expected value to check it; use null for a null result.</p>
          <p id="zerowait-custom-error" class="zerowait-custom-error" role="alert" hidden></p>
          <div class="zerowait-custom-actions">
            <button class="zerowait-custom-run-btn" aria-label="Run all tests including custom test">
              <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14" aria-hidden="true">
                <path d="M8 5v14l11-7z"/>
              </svg>
              <span class="zerowait-custom-run-label">Run all tests</span>
            </button>
            <button class="zerowait-custom-clear-btn" aria-label="Clear custom test">Clear</button>
            <span class="zerowait-custom-shortcut">Ctrl / ⌘ + Enter</span>
          </div>
        </div>
      </div>
</div>`;
    this.showPanel(html, results);
    this.resultsPanel?.querySelectorAll('[data-replay]').forEach(button => {
      button.onclick = () => this.startReplay(Number(button.dataset.replay), button);
    });
  }

  startReplay(index, trigger) {
    if (this.isRunning || this.runtimeState !== 'ready') return;
    const runId = ++this.runId;
    this.isRunning = true;
    this.updateButtonState();
    const dialog = document.createElement('dialog');
    dialog.className = 'zerowait-replay-dialog';
    const caseName = this.pendingTestCases[index].isCustom ? 'Custom case' : `Case ${index + 1}`;
    dialog.setAttribute('aria-label', `Execution replay · ${caseName}`);
    dialog.innerHTML = `<div class="zw-replay-sheet"><div class="zw-replay-bar"><div class="zw-replay-heading">${ZW_MARK}<h2><span class="zerowait-brand">ZeroWait</span> Replay</h2><span class="zw-replay-case"></span></div>
      <button type="button" class="zw-secondary-action" autofocus>Back to results</button></div><div class="zw-replay-main"></div></div>`;
    dialog.querySelector('.zw-replay-case').textContent = caseName;
    dialog.querySelector('button').onclick = () => dialog.close();
    let pressedOutside = false;
    dialog.onpointerdown = event => {
      pressedOutside = event.target === dialog && event.button === 0;
    };
    dialog.onclick = event => {
      if (pressedOutside && event.target === dialog) dialog.close();
      pressedOutside = false;
    };
    dialog.onkeydown = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dialog.close();
    };
    dialog.onclose = () => {
      if (this.replay?.panel === panel) {
        this.replay = null;
        this.finishRun();
        this.restartWorker();
      }
      dialog.remove();
      trigger.focus();
    };
    const panel = dialog.querySelector('.zw-replay-main');
    this.resultsPanel.append(dialog);
    dialog.showModal();
    this.replay = { panel, testCase: this.pendingTestCases[index], steps: [], lines: this.recordedSource.split('\n') };
    panel.textContent = 'Recording this case…';
    this.runTimeoutId = setTimeout(() => {
      this.endReplay({ error: 'Time limit reached. Showing the recorded portion.' });
      this.restartWorker();
    }, CASE_TIMEOUT_MS);
    this.worker.postMessage({ type: 'replay', payload: {
      runId, source: this.recordedSource, spec: this.pendingTestCases[index].spec
    } });
  }

  endReplay({ error, truncated, actual, returnCount }) {
    const { panel, steps, lines, testCase } = this.replay;
    const expected = testCase?.expected;
    this.replay = null;
    this.finishRun();
    panel.replaceChildren();
    const status = document.createElement('p');
    status.className = 'zw-replay-status';
    status.textContent = [error, truncated && 'Trace limit reached. Showing the recorded portion.',
      !steps.length && 'No solution steps recorded.'].filter(Boolean).join(' ');
    if (status.textContent) panel.append(status);
    const outputs = document.createElement('div');
    outputs.className = 'zw-replay-outputs';
    const addOutput = (label, text, count, verdict) => {
      const field = document.createElement('div');
      const heading = document.createElement('strong');
      const value = document.createElement('pre');
      heading.textContent = label;
      if (verdict === 'passed' || verdict === 'failed') {
        const badge = document.createElement('span');
        badge.className = 'zw-replay-verdict';
        badge.dataset.verdict = verdict;
        badge.textContent = verdict === 'passed' ? 'Passed' : 'Failed';
        heading.append(badge);
      }
      value.className = 'zerowait-value';
      value.textContent = count === undefined ? text : `Count: ${count}\n${text}`;
      field.append(heading, value);
      outputs.append(field);
    };
    addOutput('Expected output', expected?.known ? JSON.stringify(expected.value) :
      expected?.raw || 'No expected value provided.', expected?.returnCount);
    const verdict = testCase && (error || actual !== undefined)
      ? this.caseStatus({error, actual, returnCount}, testCase) : undefined;
    addOutput('Final replay output', actual === undefined ? 'No result returned.' :
      JSON.stringify(actual), returnCount, verdict);
    const summary = document.createElement('div');
    summary.className = 'zw-replay-summary';
    if (testCase?.display) {
      const inputBox = document.createElement('div');
      inputBox.className = 'zw-replay-input';
      const inputLabel = document.createElement('strong');
      inputLabel.textContent = 'Input';
      const inputValue = document.createElement('pre');
      inputValue.className = 'zerowait-value';
      inputValue.textContent = testCase.display;
      inputBox.append(inputLabel, inputValue);
      summary.append(inputBox);
    }
    summary.append(outputs);
    if (!steps.length) {
      panel.append(summary);
      return;
    }
    const view = document.createElement('section');
    view.className = 'zerowait-debug';
    view.setAttribute('aria-label', 'Execution replay');
    view.innerHTML = `
      <div class="zw-replay-columns">
        <section class="zw-replay-code" aria-label="Python source">
          <div class="zerowait-debug-location"></div>
          <div class="zerowait-debug-source" tabindex="0" aria-label="Source lines"></div>
        </section>
        <aside class="zw-replay-inspector">
          <section class="zw-replay-structures" hidden>
            <h3>Active sequences</h3>
            <div class="zw-structures-list"></div>
          </section>
          <section class="zw-replay-expressions" hidden>
            <h3>Expressions on this step</h3>
            <dl></dl>
          </section>
          <div class="zw-replay-locals"><table class="zw-replay-vars"><caption>Local variables</caption><thead><tr><th scope="col">Name</th><th scope="col">Value</th></tr></thead><tbody></tbody></table></div>
          <section class="zw-replay-printed" hidden>
            <h3>Printed output</h3>
            <pre class="zerowait-value"></pre>
          </section>
        </aside>
      </div>
      <div class="zerowait-replay-controls">
        <output></output>
        <div class="zw-replay-slider-wrap">
          <input type="range" min="1" aria-label="Replay step">
          <div class="zw-replay-ticks" aria-hidden="true"></div>
        </div>
        <button type="button" class="zw-secondary-action" title="Previous step (←)" aria-keyshortcuts="ArrowLeft">Previous</button>
        <button type="button" class="zw-secondary-action" title="Next step (→)" aria-keyshortcuts="ArrowRight">Next</button>
        <button type="button" class="zw-secondary-action zw-jump-change" title="Jump to next variable change">Next change</button>
        <button type="button" class="zw-secondary-action zw-jump-event" title="Jump to next return or exception">Next return/error</button>
      </div>`;
    view.prepend(summary);
    panel.append(view);
    const inspector = view.querySelector('.zw-replay-inspector');
    const [previous, next, jumpChange, jumpEvent] = view.querySelectorAll('.zerowait-replay-controls button');
    const slider = view.querySelector('input[type="range"]');
    const ticks = view.querySelector('.zw-replay-ticks');
    slider.max = steps.length;
    slider.disabled = steps.length === 1;
    const source = view.querySelector('.zerowait-debug-source');
    const structures = view.querySelector('.zw-replay-structures');
    const structuresList = structures.querySelector('.zw-structures-list');
    const variables = view.querySelector('tbody');
    const expressions = view.querySelector('.zw-replay-expressions');
    const expressionList = expressions.querySelector('dl');
    const printed = view.querySelector('.zw-replay-printed');
    const printedValue = printed.querySelector('pre');
    let printedText = '';
    const printOffsets = steps.map(step => {
      printedText += step.printed ?? '';
      return printedText.length;
    });
    const evaluations = new Map();
    const lastByFrame = new Map();
    const afterLine = new Map();
    const executedLines = new Set();
    const lineHitCount = new Array(steps.length).fill(1);
    const frameLineHits = new Map();
    const callStacks = new Array(steps.length);
    const activeStack = [];
    steps.forEach((step, index) => {
      if (step.evaluated) evaluations.set(step.evaluated.step, step.evaluated.entries);
      const prior = lastByFrame.get(step.frame);
      if (prior !== undefined && steps[prior].event === 'line') afterLine.set(prior, step);
      lastByFrame.set(step.frame, index);
      executedLines.add(step.line);
      const hitKey = `${step.frame}:${step.line}`;
      const hits = (frameLineHits.get(hitKey) || 0) + 1;
      frameLineHits.set(hitKey, hits);
      lineHitCount[index] = hits;
      const stackIdx = activeStack.findIndex(entry => entry.frame === step.frame);
      if (stackIdx === -1) activeStack.push({ frame: step.frame, fn: step.function });
      else activeStack.length = stackIdx + 1;
      callStacks[index] = activeStack.map(entry => entry.fn);
      if (step.event === 'return' && step.returned !== undefined) activeStack.pop();
    });
    const stepHasChange = steps.map((step, index) => {
      const after = afterLine.get(index);
      if (!after) return false;
      const names = new Set([...Object.keys(step.values), ...Object.keys(after.values)]);
      for (const name of names) {
        const before = Object.hasOwn(step.values, name) ? step.values[name] : undefined;
        const val = Object.hasOwn(after.values, name) ? after.values[name] : undefined;
        if (name === 'self' && (before ?? val) === '<object>') continue;
        if (before !== val && (before !== undefined || !step.localsTruncated) && (val !== undefined || !after.localsTruncated)) return true;
      }
      return false;
    });
    if (steps.length > 1) {
      steps.forEach((step, index) => {
        const kind = step.event === 'exception' ? 'exception' : step.event === 'return' ? 'return' : step.printed ? 'printed' : null;
        if (!kind) return;
        const tick = document.createElement('span');
        tick.className = `zw-replay-tick zw-tick-${kind}`;
        tick.style.left = `${(index / (steps.length - 1)) * 100}%`;
        ticks.append(tick);
      });
    }
    const returned = document.createElement('span');
    returned.className = 'zw-replay-return';
    returned.hidden = true;
    const inlineNote = document.createElement('span');
    inlineNote.className = 'zw-replay-inline';
    inlineNote.hidden = true;
    lines.forEach((line, index) => {
      const lineNo = index + 1;
      const row = document.createElement('div');
      row.dataset.line = lineNo;
      if (executedLines.has(lineNo)) {
        row.classList.add('zw-line-clickable');
        row.title = `Click to jump to line ${lineNo}`;
      }
      const number = document.createElement('span');
      number.textContent = lineNo;
      const code = document.createElement('code');
      code.textContent = line;
      row.append(number, code);
      source.append(row);
    });
    let cursor = 0;
    const walkthrough = this.pointerWalkthrough(inspector, steps, () => cursor);
    const revealCurrentLine = () => {
      const active = source.querySelector('.current');
      if (!active) return;
      const lineBounds = active.getBoundingClientRect();
      const paneBounds = source.getBoundingClientRect();
      if (lineBounds.top < paneBounds.top) source.scrollTop += lineBounds.top - paneBounds.top;
      else if (lineBounds.bottom > paneBounds.bottom) source.scrollTop += lineBounds.bottom - paneBounds.bottom;
    };
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(revealCurrentLine);
      observer.observe(source);
      panel.closest('dialog')?.addEventListener('close', () => observer.disconnect(), {once: true});
    }
    const sourceText = lines.join('\n');
    const DEFAULT_INDEX_NAME = /^(?:[ijlk]|left|right|mid|lo|hi|low|high|start|end|idx|index|pos|slow|fast|p[12]?)$/;
    const seqIndexers = new Map();
    const getIndexers = (seqName) => {
      if (seqIndexers.has(seqName)) return seqIndexers.get(seqName);
      const escaped = seqName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const found = new Set();
      const bracketRe = new RegExp(`\\b${escaped}\\s*\\[([^\\]]+)\\]`, 'g');
      for (const match of sourceText.matchAll(bracketRe)) {
        for (const id of match[1].match(/\b[A-Za-z_]\w*\b/g) || []) found.add(id);
      }
      seqIndexers.set(seqName, found);
      return found;
    };
    const pickActiveIndex = (seqName, step, prevStep) => {
      const indexEntries = Object.entries(step.indices || {});
      const indexers = getIndexers(seqName);
      const candidates = indexEntries.filter(([name]) =>
        indexers.size ? indexers.has(name) : DEFAULT_INDEX_NAME.test(name)
      );
      if (!candidates.length) return null;
      const lineText = lines[step.line - 1] || '';
      const escaped = seqName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const lineBracket = lineText.match(new RegExp(`\\b${escaped}\\s*\\[([^\\]]+)\\]`));
      if (lineBracket) {
        const ids = lineBracket[1].match(/\b[A-Za-z_]\w*\b/g) || [];
        const match = candidates.find(([name]) => ids.includes(name));
        if (match) return match[1];
      }
      const onLine = candidates.find(([name]) => new RegExp(`\\b${name}\\b`).test(lineText));
      if (onLine) return onLine[1];
      const changed = prevStep && candidates.find(([name, pos]) => prevStep.indices?.[name] !== pos);
      return (changed || candidates[0])[1];
    };
    const renderStructures = (step, prevStep) => {
      const seqEntries = Object.entries(step.sequences || {});
      structures.hidden = !seqEntries.length;
      structuresList.replaceChildren();
      if (!seqEntries.length) return;
      for (const [seqName, seq] of seqEntries) {
        if (!seq.cells.length) continue;
        const card = document.createElement('div');
        card.className = 'zw-structure-card';
        const title = document.createElement('strong');
        title.className = 'zw-structure-name';
        title.textContent = seqName;
        const cells = document.createElement('div');
        cells.className = 'zw-structure-cells';
        const activeIdx = pickActiveIndex(seqName, step, prevStep);
        seq.cells.forEach((val, idx) => {
          const cell = document.createElement('code');
          cell.className = 'zw-structure-cell';
          if (idx === activeIdx) cell.classList.add('is-pointed');
          cell.textContent = val;
          cells.append(cell);
        });
        card.append(title, cells);
        structuresList.append(card);
      }
      structures.hidden = !structuresList.children.length;
    };
    const render = () => {
      const step = steps[cursor];
      const position = `Step ${cursor + 1}/${steps.length}`;
      view.querySelector('output').textContent = position;
      slider.value = cursor + 1;
      slider.setAttribute('aria-valuetext', position);
      const event = step.event === 'line' ? 'Before line' : step.event === 'return' ? 'Return at line' : 'Exception at line';
      const stackLabel = callStacks[cursor]?.join(' → ') || step.function;
      const hitLabel = lineHitCount[cursor] > 1 ? ` · Visit #${lineHitCount[cursor]}` : '';
      view.querySelector('.zerowait-debug-location').textContent = `${stackLabel} · ${event} ${step.line}${hitLabel}`;
      source.querySelector('.current')?.classList.remove('current');
      const active = source.children[step.line - 1];
      active?.classList.add('current');
      returned.hidden = step.returned === undefined;
      if (!returned.hidden) {
        returned.textContent = `Returned ${step.returned}`;
        active?.append(returned);
      }
      const outputLength = printOffsets[cursor];
      printed.hidden = outputLength === 0;
      printedValue.textContent = printedText.slice(0, outputLength);
      revealCurrentLine();
      const evaluated = evaluations.get(cursor) ?? [];
      expressions.hidden = !evaluated.length;
      expressionList.replaceChildren();
      for (const {expression, value, condition} of evaluated) {
        const entry = document.createElement('div');
        const term = document.createElement('dt');
        const result = document.createElement('dd');
        term.textContent = expression;
        result.textContent = value;
        if (condition) {
          result.dataset.condition = value === 'True' ? 'met' : 'unmet';
          result.textContent += value === 'True' ? ' · Condition met' : ' · Condition false';
        }
        entry.append(term, result);
        expressionList.append(entry);
      }
      variables.replaceChildren();
      const after = afterLine.get(cursor);
      const afterValues = after?.values ?? {};
      const names = new Set([...Object.keys(step.values), ...Object.keys(afterValues)]);
      const inlineChips = [];
      const primaryEval = evaluated.find(entry => entry.condition) || evaluated[0];
      if (primaryEval) {
        inlineChips.push(primaryEval.condition ? `${primaryEval.expression} → ${primaryEval.value}` : `${primaryEval.expression} = ${primaryEval.value}`);
      }
      for (const name of names) {
        const before = Object.hasOwn(step.values, name) ? step.values[name] : undefined;
        const value = Object.hasOwn(afterValues, name) ? afterValues[name] : undefined;
        if (name === 'self' && (before ?? value) === '<object>') continue;
        const changed = after && before !== value &&
          (before !== undefined || !step.localsTruncated) &&
          (value !== undefined || !after.localsTruncated);
        const row = variables.insertRow();
        const term = row.insertCell();
        const detail = row.insertCell();
        term.textContent = name;
        if (changed) {
          row.classList.add('zw-replay-changed');
          const change = document.createElement('span');
          change.className = 'zw-replay-previous';
          change.textContent = before === undefined ? 'New · ' : `${before} → `;
          detail.append(change, value ?? 'Removed');
          if (inlineChips.length < 3) {
            inlineChips.push(before === undefined ? `${name} = ${value}` : `${name}: ${before} → ${value ?? 'Removed'}`);
          }
        } else {
          detail.textContent = before ?? value;
        }
      }
      inlineNote.hidden = !inlineChips.length || !active;
      if (!inlineNote.hidden) {
        inlineNote.textContent = inlineChips.join(' · ');
        active.append(inlineNote);
      }
      if (!variables.rows.length) {
        const empty = variables.insertRow().insertCell();
        empty.colSpan = 2;
        empty.textContent = 'No local values to display.';
      }
      renderStructures(step, cursor > 0 ? steps[cursor - 1] : null);
      walkthrough();
      previous.disabled = cursor === 0;
      next.disabled = cursor === steps.length - 1;
      jumpChange.disabled = !stepHasChange.some((flag, i) => flag && i > cursor);
      jumpEvent.disabled = !steps.some((s, i) => i > cursor && (s.event === 'return' || s.event === 'exception'));
    };
    source.onclick = (event) => {
      const row = event.target.closest?.('[data-line]');
      if (!row) return;
      const targetLine = Number(row.dataset.line);
      let target = steps.findIndex((s, i) => i > cursor && s.line === targetLine);
      if (target === -1) target = steps.findIndex(s => s.line === targetLine);
      if (target !== -1) { cursor = target; render(); }
    };
    const dialog = panel.closest('dialog');
    dialog?.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target.tagName === 'SELECT') return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      const button = event.key === 'ArrowLeft' ? previous : next;
      button.click();
    });
    slider.oninput = () => { cursor = Number(slider.value) - 1; render(); };
    previous.onclick = () => { cursor--; render(); };
    next.onclick = () => { cursor++; render(); };
    jumpChange.onclick = () => {
      const target = stepHasChange.findIndex((flag, i) => flag && i > cursor);
      if (target !== -1) { cursor = target; render(); }
    };
    jumpEvent.onclick = () => {
      const target = steps.findIndex((s, i) => i > cursor && (s.event === 'return' || s.event === 'exception'));
      if (target !== -1) { cursor = target; render(); }
    };
    render();
  }

  pointerWalkthrough(inspector, steps, position) {
    const names = field => [...new Set(steps.flatMap(step => Object.keys(step[field] || {})))];
    const sequences = names('sequences');
    const indices = names('indices');
    if (!sequences.length || indices.length < 2) return () => {};

    const box = document.createElement('section');
    box.className = 'zw-walkthrough';
    box.innerHTML = `
      <div class="zw-pointer-toolbar">
        <label class="zw-pointer-switch" title="Feature under work">
          <input type="checkbox" class="zw-switch-input" aria-controls="zw-pointer-body" disabled>
          <span class="zw-switch-track" aria-hidden="true"><span class="zw-switch-thumb"></span></span>
          <span class="zw-pointer-label">Two pointers</span>
          <span class="zw-pointer-wip">Feature under work</span>
        </label>
      </div>
      <div id="zw-pointer-body" hidden>
        <div class="zw-lanes"></div>
        <details class="zw-pointer-settings"><summary>Choose variables</summary><div></div></details>
      </div>`;
    inspector.prepend(box);
    const enabled = box.querySelector('input');
    const body = box.querySelector('#zw-pointer-body');
    const settingsList = box.querySelector('.zw-pointer-settings > div');
    const laneList = box.querySelector('.zw-lanes');
    const lanes = [];
    const select = (options, initial) => {
      const field = document.createElement('select');
      options.forEach(name => {
        const option = document.createElement('option');
        option.textContent = name;
        field.append(option);
      });
      field.value = initial;
      field.onchange = () => { last = -1; draw(); };
      return field;
    };
    for (let n = 0; n < 2; n++) {
      const lane = document.createElement('div');
      const seq = select(sequences, sequences[n] || sequences[0]);
      const idx = select(indices, indices[n]);
      const cells = document.createElement('div');
      cells.className = 'zw-pointer-cells';
      const settings = document.createElement('div');
      for (const [caption, field] of [[`Sequence ${n + 1}`, seq], [`Pointer ${n + 1}`, idx]]) {
        const label = document.createElement('label');
        label.append(caption, field);
        settings.append(label);
      }
      settingsList.append(settings);
      const heading = document.createElement('div');
      heading.className = 'zw-lane-label';
      const sequenceName = document.createElement('strong');
      const pointerValue = document.createElement('small');
      heading.append(sequenceName, pointerValue);
      lane.append(heading, cells);
      const status = document.createElement('p');
      status.className = 'zw-pointer-status';
      status.hidden = true;
      lane.append(status);
      laneList.append(lane);
      lanes.push({seq, idx, cells, sequenceName, pointerValue, status});
    }
    let last = -1;
    const revealPointer = cells => {
      const cell = cells.querySelector('.active');
      if (!cell) return;
      const start = cell.offsetLeft;
      const end = start + cell.offsetWidth;
      if (start < cells.scrollLeft) cells.scrollLeft = start;
      else if (end > cells.scrollLeft + cells.clientWidth) cells.scrollLeft = end - cells.clientWidth;
    };
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(entries => {
        if (enabled.checked) entries.forEach(({target}) => revealPointer(target));
      });
      lanes.forEach(({cells}) => observer.observe(cells));
      box.closest('dialog')?.addEventListener('close', () => observer.disconnect(), {once: true});
    }
    function draw() {
      if (!enabled.checked) { last = -1; return; }
      const pos = position();
      const step = steps[pos];
      const old = steps[last];
      const adjacent = old?.frame === step.frame && Math.abs(last - pos) === 1;
      const local = (values, name) => values && Object.hasOwn(values, name) ? values[name] : undefined;
      lanes.forEach(({seq, idx, cells, sequenceName, pointerValue, status}) => {
        const data = local(step.sequences, seq.value);
        const index = local(step.indices, idx.value);
        sequenceName.textContent = seq.value;
        pointerValue.textContent = `${idx.value} = ${index ?? '—'}`;
        const prior = local(old?.indices, idx.value);
        const oldMarker = cells.querySelector('.zw-pointer-marker')?.getBoundingClientRect();
        cells.replaceChildren();
        cells.hidden = !data;
        status.hidden = false;
        if (!data) {
          status.textContent = 'Sequence unavailable at this step.';
          return;
        }
        const labels = [...data.cells];
        if (data.length > labels.length) labels.push('…');
        labels.push('End');
        const offset = index < 0 ? data.length + index : index;
        const priorOffset = prior < 0 ? local(old?.sequences, seq.value)?.length + prior : prior;
        const active = index === data.length ? labels.length - 1 :
          offset >= 0 && offset < data.cells.length ? offset : -1;
        labels.forEach((label, i) => {
          const cell = document.createElement('span');
          cell.textContent = label;
          cell.dataset.position = i === labels.length - 1 ? String(data.length) :
            i < data.cells.length ? String(i) : '';
          if (i === labels.length - 1) cell.classList.add('zw-pointer-end');
          if (i === active) {
            cell.classList.add('active');
            cell.setAttribute('aria-current', 'true');
            const marker = document.createElement('i');
            marker.className = 'zw-pointer-marker';
            marker.setAttribute('aria-hidden', 'true');
            cell.append(marker);
          }
          if (adjacent && prior !== index && i === priorOffset && i < data.cells.length) cell.classList.add('departed');
          cells.append(cell);
        });
        const marker = cells.querySelector('.zw-pointer-marker');
        revealPointer(cells);
        if (marker && oldMarker && adjacent && prior !== index &&
            !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          const delta = oldMarker.left - marker.getBoundingClientRect().left;
          marker.animate?.([{transform: `translateX(${delta}px)`}, {transform: 'none'}], 220);
        }
        status.hidden = active >= 0;
        if (active < 0) {
          status.textContent = index === undefined ? 'Pointer unavailable at this step.' :
            offset < 0 || offset > data.length ? 'Pointer is out of range.' : 'Pointer is outside the preview.';
        }
      });
      last = pos;
    }
    enabled.onchange = () => {
      body.hidden = !enabled.checked;
      draw();
    };
    return draw;
  }

  displayError(errorMessage) {
    this.showPanel(`
      <div class="zerowait-header" data-summary-class="failure">
        <h3><span class="zerowait-mini-summary"><svg class="zerowait-summary-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8 2.146 2.854z"/></svg>Error</span><span class="zerowait-full-title">${ZW_MARK}<span class="zerowait-brand">ZeroWait</span><span class="zerowait-title-divider" aria-hidden="true"></span>Test error</span></h3>
        ${ZW_PANEL_ACTIONS}
      </div>
      <div class="zerowait-error-message" role="alert">${this.escapeHtml(errorMessage)}</div>
    `);
  }

  showPanel(html, results = null) {
    if (!this.resultsPanel) return;
    this.resultsPanel.innerHTML = html;
    if (this.panelPosition) {
      this.resultsPanel.style.left = `${this.panelPosition.left}px`;
      this.resultsPanel.style.top = `${this.panelPosition.top}px`;
      this.resultsPanel.style.right = 'auto';
      this.resultsPanel.style.bottom = 'auto';
    }

    const updateResetPositionButton = () => {
      const button = this.resultsPanel.querySelector('.zerowait-reset-position');
      if (!button) return;
      button.disabled = !this.panelPosition;
      button.setAttribute('aria-disabled', String(!this.panelPosition));
      button.title = this.panelPosition ? 'Reset position' : 'Panel is at its default position';
    };
    updateResetPositionButton();
    this.resultsPanel.querySelector('.zerowait-reset-position')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.panelPosition = null;
      this.resultsPanel.style.left = '';
      this.resultsPanel.style.top = '';
      this.resultsPanel.style.right = '';
      this.resultsPanel.style.bottom = '';
      updateResetPositionButton();
    });
    
    this.resultsPanel.querySelector('.zerowait-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resultsPanel.classList.add('hidden');
      this.quickRunButton?.focus();
    });
    
    this.resultsPanel.querySelector('.zerowait-minimize')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const minimized = this.resultsPanel.classList.toggle('minimized');
      e.currentTarget.setAttribute('aria-label', minimized ? 'Restore panel' : 'Minimize');
      e.currentTarget.title = minimized ? 'Restore panel' : 'Minimize';
    });
    
    // Handle inline custom test input
    const customInputsContainer = this.resultsPanel.querySelector('.zerowait-custom-inputs');
    const customExpected = this.resultsPanel.querySelector('.zerowait-custom-expected');
    const customRunBtn = this.resultsPanel.querySelector('.zerowait-custom-run-btn');
    const customClearBtn = this.resultsPanel.querySelector('.zerowait-custom-clear-btn');
    const customToggle = this.resultsPanel.querySelector('.zerowait-custom-toggle');
    const customContainer = this.resultsPanel.querySelector('.zerowait-custom-container');
    
    if (customInputsContainer && customExpected && customToggle && customContainer) {
      const slug = this.getSlug();
      const saved = this.customTestDrafts.get(slug) || this.customTestCases.get(slug);
      const errorBox = this.resultsPanel.querySelector('.zerowait-custom-error');
      const help = this.resultsPanel.querySelector('#zerowait-custom-help');
      const problem = this.problemCache.get(slug);
      const meta = problem?.meta;
      const isDesignProblem = Boolean(meta?.systemdesign || meta?.classname);
      const params = isDesignProblem
        ? [{ name: 'Operations', exampleIndex: 0 }, { name: 'Arguments', exampleIndex: 1 }]
        : (meta?.params || []);
      const sampleLines = (problem?.examples?.[0] || problem?.exampleText || '').split('\n');
      const inputFields = [];
      const hasSeparateFields = params.length > 0;
      const inputDefinitions = params.length
        ? params.map((param, index) => ({ name: param.name || `Input ${index + 1}`, example: sampleLines[index] || '' }))
        : [{ name: 'Input', example: problem?.examples?.[0] || problem?.exampleText || '[1, 2, 3]\n4', multiline: true }];
      inputDefinitions.forEach((definition, index) => {
        const field = document.createElement('div');
        field.className = 'zerowait-custom-field';
        const label = document.createElement('label');
        label.className = 'zerowait-custom-label';
        label.htmlFor = `zerowait-custom-input-${index}`;
        label.textContent = `${definition.name} =`;
        const textarea = document.createElement('textarea');
        textarea.id = label.htmlFor;
        textarea.className = 'zerowait-custom-input';
        textarea.placeholder = definition.example;
        textarea.rows = definition.multiline ? 3 : 1;
        textarea.spellcheck = false;
        textarea.setAttribute('aria-describedby', 'zerowait-custom-help zerowait-custom-error');
        field.append(label, textarea);
        customInputsContainer.append(field);
        inputFields.push(textarea);
      });
      const getInputValue = () => hasSeparateFields ? inputFields.map((field) => field.value).join('\n') : inputFields[0].value;
      const setInputValue = (value) => {
        if (!hasSeparateFields) {
          inputFields[0].value = value || '';
          return;
        }
        const lines = String(value || '').split('\n');
        inputFields.forEach((field, index) => { field.value = lines[index] || ''; });
      };
      if (problem) {
        help.textContent = isDesignProblem
          ? `Design problem format: ${meta.classname || 'class name'} operations array on line 1, argument arrays on line 2.`
          : 'Enter each value as shown in the LeetCode examples. Put lists in square brackets, text in quotes, and numbers as plain numbers.';
      } else {
        help.textContent = 'Enter each value as shown in the LeetCode examples. Put lists in square brackets, text in quotes, and numbers as plain numbers.';
      }
      const setExpanded = (expanded, remember = false) => {
        if (remember) this.customTestEditorState.set(slug, expanded);
        if (expanded === !customContainer.hidden && customContainer.classList.contains('is-collapsed') === !expanded) return;

        if (expanded) {
          customContainer.classList.add('is-collapsed');
          customContainer.hidden = false;
          requestAnimationFrame(() => customContainer.classList.remove('is-collapsed'));
        } else {
          customContainer.classList.add('is-collapsed');
          const finishCollapse = (event) => {
            if (event && event.target !== customContainer) return;
            if (customContainer.classList.contains('is-collapsed')) customContainer.hidden = true;
            customContainer.removeEventListener('transitionend', finishCollapse);
          };
          customContainer.addEventListener('transitionend', finishCollapse);
          // Keep the panel usable if reduced motion or a browser prevents transitionend.
          setTimeout(finishCollapse, 240);
        }
        customToggle.setAttribute('aria-expanded', String(expanded));
      };
      let defaultExpanded = false;
      if (saved) {
        setInputValue(saved.input);
        customExpected.value = saved.expected;
        const isShowingResults = Array.isArray(results);
        const customTestIndex = isShowingResults
          ? this.pendingTestCases?.findIndex((testCase) => testCase.isCustom) ?? -1
          : -1;
        const customTestResult = customTestIndex >= 0 ? results[customTestIndex] : null;
        const anyRunError = isShowingResults && results.some((result) =>
          result.status === 'failed' || Boolean(result.error)
        );
        const customTestCanCollapse = customTestResult &&
          !customTestResult.error &&
          (customTestResult.status === 'passed' || customTestResult.status === 'unknown');

        // Keep drafts open, and leave the editor available whenever the run needs attention.
        defaultExpanded = !(isShowingResults && customTestCanCollapse && !anyRunError);
      }
      setExpanded(this.customTestEditorState.has(slug)
        ? this.customTestEditorState.get(slug)
        : defaultExpanded);
      customToggle.addEventListener('click', () => {
        setExpanded(customContainer.hidden || customContainer.classList.contains('is-collapsed'), true);
        if (!customContainer.hidden) inputFields[0]?.focus();
      });
      const clearError = () => {
        errorBox.hidden = true;
        inputFields.forEach((field) => field.removeAttribute('aria-invalid'));
        customExpected.removeAttribute('aria-invalid');
      };
      const saveDraft = () => {
        this.customTestDrafts.set(slug, { input: getInputValue(), expected: customExpected.value });
        clearError();
      };
      const runCustomTest = () => {
        if (this.isRunning) return;
        clearError();
        const draft = { input: getInputValue(), expected: customExpected.value };
        try {
          this.createCustomTestCase(draft, problem);
          if (this.runtimeState !== 'ready' || !this.worker) {
            throw new Error('Python is not ready yet. Use the Test button to load or retry it.');
          }
          this.customTestCases.set(slug, draft);
          this.customTestDrafts.set(slug, draft);
          // A fresh run gets the automatic pass/fail behavior; later manual toggles persist.
          this.customTestEditorState.delete(slug);
          this.handleQuickRun();
        } catch (error) {
          errorBox.textContent = error.message;
          errorBox.hidden = false;
          if (error.field) {
            const field = error.field === 'expected' ? customExpected : inputFields[0];
            field.setAttribute('aria-invalid', 'true');
            field.focus();
          }
        }
      };
      const handleKeydown = (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          runCustomTest();
        }
      };
      [...inputFields, customExpected].forEach(field => {
        field.addEventListener('input', saveDraft);
        field.addEventListener('keydown', handleKeydown);
      });
      customRunBtn.addEventListener('click', runCustomTest);
      customClearBtn.addEventListener('click', () => {
        if (this.isRunning) return;
        inputFields.forEach((field) => { field.value = ''; });
        customExpected.value = '';
        this.customTestDrafts.delete(slug);
        this.customTestCases.delete(slug);
        this.customTestEditorState.delete(slug);
        clearError();
        inputFields[0]?.focus();
      });
    }
    
    // Click header to restore when minimized
    const header = this.resultsPanel.querySelector('.zerowait-header');
    header?.addEventListener('click', () => {
      if (this.resultsPanel.classList.contains('minimized')) {
        this.resultsPanel.classList.remove('minimized');
        const minimize = this.resultsPanel.querySelector('.zerowait-minimize');
        if (minimize) {
          minimize.setAttribute('aria-label', 'Minimize');
          minimize.title = 'Minimize';
        }
      }
    });
    header?.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      const rect = this.resultsPanel.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      const move = (moveEvent) => {
        const left = Math.max(8, Math.min(window.innerWidth - this.resultsPanel.offsetWidth - 8, moveEvent.clientX - offsetX));
        const top = Math.max(8, Math.min(window.innerHeight - 48, moveEvent.clientY - offsetY));
        this.panelPosition = { left, top };
        Object.assign(this.resultsPanel.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
        updateResetPositionButton();
      };
      const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', stop);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop, { once: true });
    });
    
    this.resultsPanel.querySelector('.zerowait-filter-btn')?.addEventListener('click', (event) => {
      this.showFailedOnly = !this.showFailedOnly;
      event.currentTarget.setAttribute('aria-pressed', String(this.showFailedOnly));
      event.currentTarget.textContent = this.showFailedOnly ? 'Show all cases' : 'Show errors only';
      this.resultsPanel.querySelectorAll('.zerowait-test-case').forEach((testCase) => {
        testCase.hidden = this.showFailedOnly && !testCase.classList.contains('failed');
      });
    });
    const updateCaseToggle = () => {
      const cases = Array.from(this.resultsPanel.querySelectorAll('.zerowait-test-case'));
      const allExpanded = cases.length > 0 && cases.every((testCase) => !testCase.classList.contains('collapsed'));
      const button = this.resultsPanel.querySelector('.zerowait-toggle-cases');
      if (!button) return;
      button.textContent = allExpanded ? 'Collapse all' : 'Expand all';
      button.setAttribute('aria-label', allExpanded ? 'Collapse all cases' : 'Expand all cases');
    };
    this.resultsPanel.querySelector('.zerowait-toggle-cases')?.addEventListener('click', () => {
      const cases = this.resultsPanel.querySelectorAll('.zerowait-test-case');
      const allExpanded = cases.length > 0 && Array.from(cases).every((testCase) => !testCase.classList.contains('collapsed'));
      cases.forEach((testCase) => {
        testCase.classList.toggle('collapsed', allExpanded);
        testCase.querySelector('.zerowait-test-header')?.setAttribute('aria-expanded', String(!allExpanded));
      });
      updateCaseToggle();
    });

    // Add collapsible test case handlers
    this.resultsPanel.querySelectorAll('.zerowait-test-header').forEach((header) => {
      header.addEventListener('click', (e) => {
        const testCase = e.currentTarget.closest('.zerowait-test-case');
        testCase.classList.toggle('collapsed');
        e.currentTarget.setAttribute('aria-expanded', !testCase.classList.contains('collapsed'));
        updateCaseToggle();
      });
    });
    
    // Add delete custom test handlers
    this.resultsPanel.querySelectorAll('.zerowait-delete-custom-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const slug = this.getSlug();
        this.customTestCases.delete(slug);
        this.customTestDrafts.delete(slug);
        this.handleQuickRun(); // Re-run without custom test
      });
    });
    
    // Add copy button handlers
    this.resultsPanel.querySelectorAll('.zerowait-copy-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const content = e.currentTarget.getAttribute('data-copy-content');
        const unescaped = this.unescapeHtml(content);
        try {
          await navigator.clipboard.writeText(unescaped);
          btn.classList.add('copied');
          btn.setAttribute('aria-label', 'Copied');
          btn.title = 'Copied';
          setTimeout(() => {
            btn.classList.remove('copied');
            const label = btn.closest('.zerowait-io')?.querySelector('.zerowait-label')?.textContent.trim() || 'value';
            btn.setAttribute('aria-label', `Copy ${label}`);
            btn.title = 'Copy';
          }, 2000);
        } catch (error) {
          console.error('[ZeroWait] Copy failed:', error);
        }
      });
    });
    
    this.resultsPanel.classList.remove('hidden');
    this.resultsPanel.querySelectorAll('.zerowait-test-case').forEach((testCase) => {
      testCase.hidden = this.showFailedOnly && !testCase.classList.contains('failed');
    });
    updateCaseToggle();
    if (Array.isArray(results)) this.resultsPanel.querySelector('.zerowait-filter-btn')?.setAttribute('aria-pressed', String(this.showFailedOnly));
    this.resultsPanel.focus({ preventScroll: true });
  }

  unescapeHtml(text) {
    const div = document.createElement('div');
    div.innerHTML = text;
    return div.textContent || '';
  }

  formatTime(ms) {
    if (!ms) return '0 ms';
    return ms < 1 ? `${ms.toFixed(2)} ms` : `${Math.round(ms)} ms`;
  }

  formatValue(value) {
    if (value === undefined) return 'undefined';
    return this.escapeHtml(JSON.stringify(value));
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text);
    return div.innerHTML;
  }

  /**
   * Create diff highlighting between two strings
   * Returns object with { expected: htmlString, actual: htmlString }
   */
  createDiff(expected, actual) {
    const expectedStr = typeof expected === 'string' ? expected : JSON.stringify(expected);
    const actualStr = typeof actual === 'string' ? actual : JSON.stringify(actual);
    
    // Simple character-by-character diff
    const maxLen = Math.max(expectedStr.length, actualStr.length);
    let expectedHtml = '';
    let actualHtml = '';
    
    for (let i = 0; i < maxLen; i++) {
      const expChar = expectedStr[i] || '';
      const actChar = actualStr[i] || '';
      
      if (expChar === actChar) {
        expectedHtml += this.escapeHtml(expChar);
        actualHtml += this.escapeHtml(actChar);
      } else {
        if (expChar) {
          expectedHtml += `<span class="zerowait-diff-expected">${this.escapeHtml(expChar)}</span>`;
        }
        if (actChar) {
          actualHtml += `<span class="zerowait-diff-actual">${this.escapeHtml(actChar)}</span>`;
        }
      }
    }
    
    return { expected: expectedHtml, actual: actualHtml };
  }
}

if (!window.__zerowaitLoaded) {
  window.__zerowaitLoaded = true;
  new ZeroWait().init();
}

})(); // End of IIFE
