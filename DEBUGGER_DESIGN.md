# ZeroWait Debugger Design

## Current implementation

**Replay** reruns one case using the source and inputs captured by the most recent test run. The modal shows the expected output, the final replay output, the active source line, and local variable previews. The walkthrough can display two selected integer indices over captured strings or lists and reveal their movement one recorded step at a time. Playback navigates a trace after recording. See the [replay and walkthrough instructions](README.md#replay-a-case).

- `content.js` opens the modal, sends the saved source and case specification to the existing worker, and collects snapshots for the active run ID.
- `pyodide-worker.js` calls `zw_replay` in `harness.py`. Python tracing captures solution-function line, return, and exception events. Replay instruments expressions as Python evaluates them and sends their previews and condition outcomes with the next snapshot from the same frame. The UI compares those snapshots to highlight local changes made by the selected line. Snapshots also include observed return values and newly captured stdout or stderr.
- The worker sends each snapshot in a `step` message and sends output or error details in `replay-end`. Tracing stops at 500 snapshots or 256 KiB. The harness can still finish and return its output after reaching the trace cap.
- After five seconds, the content script renders the snapshots it has received and restarts the worker. Closing the modal while it is recording cancels the recording and restarts the worker.

## Historical debugger proposal

The following draft captures the original design ideas. Its sample APIs, release targets, and competitor comparisons are unverified.

### Overview

This document describes a planned debugger feature for ZeroWait that will provide step-through execution, variable inspection, and interactive debugging for LeetCode Python solutions—all running locally in the browser via Pyodide.

## Goals

### Primary Goals
1. **Match LeetCode Premium debugger capabilities**: breakpoints, stepping, variable inspection, call stack
2. **Leverage local execution advantages**: instant feedback, offline capability, no queue delays
3. **Remain free and open source**: no subscription or account required
4. **Maintain ZeroWait's simplicity**: optional feature that doesn't complicate basic test runs

### Secondary Goals
1. **Exceed Premium features**: time-travel debugging, visual data structures, execution replay
2. **Educational focus**: help users understand algorithm behavior and learn debugging skills
3. **Export and share**: allow users to save and share debugging sessions

## What LeetCode Premium Offers

LeetCode Premium's debugger includes:
- Visual breakpoint setting in the code editor
- Step controls: continue, step over, step into, step out
- Variable inspection panel showing local variables at current execution point
- Call stack visualization
- Watch expressions for monitoring specific values
- Remote server execution with consistent Python interpreter

**Key limitation**: Requires network connection and Premium subscription ($35-159/year).

## Proposed Feature Set

### Phase 1: Foundation (v0.4.0)
**Enhanced execution tracing and replay**

- **Execution recorder**: Capture every line executed with variables and timing
- **Replay UI**: Step forward/backward through recorded execution
- **Variable inspector**: Show local variables at each step
- **Timeline view**: Visual representation of execution flow

**Benefits**:
- Post-execution analysis without re-running
- Time-travel debugging (step backwards)
- Tracing adds execution and memory overhead; measure it in the target browser
- Foundation for interactive debugging

**UI Components**:
```
┌─────────────────────────────────────────┐
│ Solution Code (Monaco Editor)           │
│   ► Line 5 highlighted (current step)   │
│                                         │
├─────────────────────────────────────────┤
│ Debug Controls                          │
│ [◄◄] [◄] [Step 15/234] [►] [►►]       │
├─────────────────────────────────────────┤
│ Variables at Line 5                     │
│ │ nums = [2, 7, 11, 15]                │
│ │ target = 9                            │
│ │ i = 0                                 │
│ │ seen = {}                             │
├─────────────────────────────────────────┤
│ Call Stack                              │
│ 1. twoSum (line 5)                      │
│ 0. <module> (line 1)                    │
└─────────────────────────────────────────┘
```

### Phase 2: Interactive Debugging (v0.5.0)
**Real-time debugging with breakpoints**

- **Breakpoint setting**: Click editor gutter to set/remove breakpoints
- **Debug mode execution**: Run solution with debugger attached
- **Step controls**: Step over, step into, step out during execution
- **Pause/continue**: Interactive control of execution flow
- **Conditional breakpoints**: Break when expression evaluates to true

**Technical approach**:
```python
# debug-harness.py
import bdb
import sys
from js import postMessage

class ZeroWaitDebugger(bdb.Bdb):
    def __init__(self, breakpoints, test_case):
        super().__init__()
        self.breakpoints = set(breakpoints)
        self.test_case = test_case
        self.paused = False
        self.step_mode = None  # 'over', 'into', 'out', None
        
    def user_line(self, frame):
        # Check if we should pause at this line
        should_pause = (
            frame.f_lineno in self.breakpoints or
            self.step_mode in ('over', 'into')
        )
        
        if should_pause:
            # Capture current state
            state = {
                'line': frame.f_lineno,
                'filename': frame.f_code.co_filename,
                'locals': serialize_locals(frame.f_locals),
                'stack': self.get_stack_trace(frame)
            }
            
            # Send to UI and wait for user command
            postMessage({'type': 'paused', 'state': state})
            self.wait_for_command()
    
    def wait_for_command(self):
        # Illustrative only: synchronous pause/resume is not yet demonstrated
        self.paused = True
        while self.paused:
            # Process messages from content script
            raise NotImplementedError("Pause/resume requires a validated worker coordination design")
```

### Phase 3: Advanced Features (v0.6.0+)
**Beyond LeetCode Premium**

**Visual Data Structures**:
- Render linked lists, trees, and graphs visually at each step
- Highlight nodes being accessed in the visualization
- Show pointer movements and structure modifications

**Performance Profiling**:
- Line-level execution time
- Memory usage per step
- Hotspot identification
- Comparison across test cases

**Algorithm Visualization**:
- Automatic detection of common patterns (two pointers, sliding window, DFS/BFS)
- Visual overlay showing algorithm progress
- Array/list state visualization with color coding

**Session Export**:
- Save complete debugging session as JSON
- Share sessions via URL or file
- Load saved sessions for review
- Compare debugging sessions across different solutions

**Enhanced Watch Expressions**:
- Custom expressions evaluated at each step
- Historical graphs of watched values
- Breakpoints triggered by watched conditions

## Architecture

### Component Overview

```
┌──────────────────────────────────────────────────────┐
│                    content.js                         │
│  ┌────────────────────────────────────────────────┐  │
│  │ Debug UI Controller                            │  │
│  │ - Breakpoint management                        │  │
│  │ - Step controls                                │  │
│  │ - Variable rendering                           │  │
│  │ - Timeline visualization                       │  │
│  └────────────────────────────────────────────────┘  │
│           ▲                              │            │
│           │ debug state                  │ commands   │
│           │                              ▼            │
│  ┌────────────────────────────────────────────────┐  │
│  │ Monaco Editor Integration                      │  │
│  │ - Breakpoint decorations                       │  │
│  │ - Current line highlight                       │  │
│  │ - Inline variable hints                        │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
                       │                    ▲
                       │ debug request      │ state updates
                       ▼                    │
┌──────────────────────────────────────────────────────┐
│              pyodide-worker.js                        │
│  ┌────────────────────────────────────────────────┐  │
│  │ Debug Coordinator                              │  │
│  │ - Mode selection (test/debug/replay)           │  │
│  │ - State serialization                          │  │
│  │ - Command routing                              │  │
│  └────────────────────────────────────────────────┘  │
│                           │                           │
│                           ▼                           │
│  ┌────────────────────────────────────────────────┐  │
│  │           debug-harness.py                     │  │
│  │  ┌──────────────────────────────────────────┐ │  │
│  │  │ ZeroWaitDebugger (bdb.Bdb)               │ │  │
│  │  │ - Line tracing                           │ │  │
│  │  │ - Breakpoint checking                    │ │  │
│  │  │ - State capture                          │ │  │
│  │  └──────────────────────────────────────────┘ │  │
│  │  ┌──────────────────────────────────────────┐ │  │
│  │  │ State Serializer                         │ │  │
│  │  │ - Variable serialization                 │ │  │
│  │  │ - Stack trace formatting                 │ │  │
│  │  │ - Custom object handling (ListNode, etc) │ │  │
│  │  └──────────────────────────────────────────┘ │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
```

### Message Protocol

**Debug request**:
```javascript
{
  type: 'debug_run',
  mode: 'interactive', // or 'record'
  code: '...',
  test_cases: [...],
  breakpoints: [5, 12, 18], // line numbers
  options: {
    capture_stdout: true,
    max_steps: 10000,
    timeout: 30000
  }
}
```

**State update (interactive mode)**:
```javascript
{
  type: 'debug_paused',
  case_index: 0,
  state: {
    line: 5,
    filename: 'solution.py',
    locals: {
      'nums': '[2, 7, 11, 15]',
      'target': '9',
      'i': '0'
    },
    stack: [
      {function: 'twoSum', line: 5, file: 'solution.py'},
      {function: '<module>', line: 1, file: '<string>'}
    ],
    step_count: 15,
    elapsed_ms: 2.4
  }
}
```

**Debug command**:
```javascript
{
  type: 'debug_command',
  command: 'step_over' // or 'step_into', 'step_out', 'continue', 'stop'
}
```

**Recorded execution**:
```javascript
{
  type: 'debug_complete',
  case_index: 0,
  execution_trace: [
    {line: 1, locals: {...}, stack: [...], timestamp: 0},
    {line: 2, locals: {...}, stack: [...], timestamp: 0.5},
    // ... all execution steps
  ],
  result: {...},
  stdout: '...',
  stderr: '...'
}
```

### Data Structures

**Execution Trace**:
```javascript
{
  case_id: 'problem-slug_0',
  inputs: [...],
  expected: ...,
  steps: [
    {
      index: 0,
      line: 5,
      filename: 'solution.py',
      function: 'twoSum',
      locals: {
        'nums': {type: 'list', value: [2, 7, 11, 15], id: 'obj_1'},
        'target': {type: 'int', value: 9},
        'i': {type: 'int', value: 0}
      },
      stack_depth: 2,
      timestamp_ms: 1.2,
      memory_delta_kb: 0.5
    },
    // ...
  ],
  result: {...},
  total_steps: 234,
  total_time_ms: 45.6,
  peak_memory_kb: 128
}
```

**Breakpoint**:
```javascript
{
  line: 12,
  enabled: true,
  condition: 'i > 5', // optional
  hit_count: 0,
  log_message: 'Checking element {nums[i]}' // optional
}
```

## UI Design

### Debug Mode Toggle

Add a mode selector to the Test button area:
```
[Test ▼] [Submit]
  ├─ Run Tests (current behavior)
  ├─ Debug Tests (new)
  └─ Record & Replay (new)
```

Or simpler: Hold **Shift+Alt+Enter** to enter debug mode.

### Debug Panel Layout

When debugging is active, transform the results panel into a debug panel:

```
┌─────────────────────────────────────────────────────────┐
│ ◄ Back to Results          Debug: Two Sum (Example 1)   │
├─────────────────────────────────────────────────────────┤
│                                                          │
│  Solution Code (readonly during debug)                   │
│    1  class Solution:                                    │
│    2      def twoSum(self, nums, target):               │
│    3          seen = {}                                  │
│    4          for i, num in enumerate(nums):            │
│ ●→ 5              complement = target - num              │
│    6              if complement in seen:                 │
│    7                  return [seen[complement], i]       │
│    8              seen[num] = i                          │
│    9          return []                                  │
│                                                          │
├─────────────────────────────────────────────────────────┤
│ Controls: [Continue] [Step Over] [Step Into] [Step Out] │
│           [◄◄ First] [◄ Prev] Step 4/234 [Next ►] [Last ►►]│
├───────────────────────┬─────────────────────────────────┤
│ Variables             │ Call Stack                      │
│ ├─ nums: [2,7,11,15]  │ 1. twoSum (line 5)              │
│ ├─ target: 9          │    nums=[2,7,11,15], target=9   │
│ ├─ seen: {}           │ 0. <module> (line 1)            │
│ ├─ i: 0               │                                 │
│ └─ num: 2             │                                 │
│                       │                                 │
│ Watch Expressions     │ Stdout                          │
│ + Add expression      │ (empty)                         │
│ len(seen): 0          │                                 │
│                       │                                 │
└───────────────────────┴─────────────────────────────────┘
```

### Visual Data Structure Rendering

For linked lists, trees, and graphs, show visual representations:

```
Variables
├─ head: ListNode
│   
│  Visual:
│  ┌───┐   ┌───┐   ┌───┐   ┌───┐
│  │ 1 │──>│ 2 │──>│ 3 │──>│ 4 │──> null
│  └───┘   └───┘   └───┘   └───┘
│    ▲ current position
│
└─ n: 2
```

```
Variables
├─ root: TreeNode
│
│  Visual:
│        ┌───┐
│        │ 3 │ ← current
│        └───┘
│       /     \
│   ┌───┐   ┌───┐
│   │ 9 │   │ 20│
│   └───┘   └───┘
│           /    \
│       ┌───┐  ┌───┐
│       │ 15│  │ 7 │
│       └───┘  └───┘
```

### Timeline Visualization

Show execution flow over time:
```
Timeline: ━━━━━━━━━━━━━●━━━━━━━━━━━━━━━━━━━━━━━━━
          ^     ^       ^            ^          ^
        start  L4:     L5:          L7:        end
              loop    complement   return
              
Execution path: L2 → L3 → L4 → L5 → L6 → L7
```

## Implementation Details

### Phase 1: Recorded Execution

**Step 1**: Extend `harness.py` with trace recorder
```python
import sys
import json

class ExecutionTracer:
    def __init__(self):
        self.trace = []
        self.start_time = None
        
    def trace_function(self, frame, event, arg):
        if event == 'line':
            # Capture state at this line
            step = {
                'line': frame.f_lineno,
                'locals': self._serialize_locals(frame.f_locals),
                'timestamp': time.time() - self.start_time
            }
            self.trace.append(step)
        return self.trace_function
    
    def _serialize_locals(self, locals_dict):
        result = {}
        for name, value in locals_dict.items():
            if name.startswith('__'):
                continue
            result[name] = self._serialize_value(value)
        return result
    
    def _serialize_value(self, value):
        # Handle primitives
        if isinstance(value, (int, float, str, bool, type(None))):
            return {'type': type(value).__name__, 'value': value}
        
        # Handle lists/tuples
        if isinstance(value, (list, tuple)):
            return {
                'type': type(value).__name__,
                'value': [self._serialize_value(v) for v in value],
                'length': len(value)
            }
        
        # Handle dicts
        if isinstance(value, dict):
            return {
                'type': 'dict',
                'value': {k: self._serialize_value(v) for k, v in value.items()},
                'length': len(value)
            }
        
        # Handle ListNode, TreeNode
        if hasattr(value, '__class__'):
            class_name = value.__class__.__name__
            if class_name == 'ListNode':
                return self._serialize_listnode(value)
            elif class_name == 'TreeNode':
                return self._serialize_treenode(value)
        
        # Fallback
        return {'type': 'object', 'repr': repr(value)[:100]}

def run_with_trace(solution_code, test_case):
    tracer = ExecutionTracer()
    tracer.start_time = time.time()
    
    # Set trace function
    sys.settrace(tracer.trace_function)
    
    try:
        # Run solution
        result = run_test_case(solution_code, test_case)
    finally:
        sys.settrace(None)
    
    return {
        'result': result,
        'trace': tracer.trace,
        'total_steps': len(tracer.trace)
    }
```

**Step 2**: Add replay UI in `content.js`
```javascript
class DebugReplayUI {
  constructor(trace, container) {
    this.trace = trace;
    this.currentStep = 0;
    this.container = container;
    this.render();
  }
  
  render() {
    const step = this.trace[this.currentStep];
    
    // Highlight current line in editor
    this.highlightLine(step.line);
    
    // Render variables
    this.renderVariables(step.locals);
    
    // Update progress
    this.updateProgress(this.currentStep, this.trace.length);
  }
  
  stepForward() {
    if (this.currentStep < this.trace.length - 1) {
      this.currentStep++;
      this.render();
    }
  }
  
  stepBackward() {
    if (this.currentStep > 0) {
      this.currentStep--;
      this.render();
    }
  }
  
  highlightLine(lineNumber) {
    // Use Monaco editor decorations API
    const decorations = [{
      range: new monaco.Range(lineNumber, 1, lineNumber, 1),
      options: {
        isWholeLine: true,
        className: 'debug-current-line',
        glyphMarginClassName: 'debug-current-line-glyph'
      }
    }];
    
    this.editor.deltaDecorations(this.oldDecorations || [], decorations);
  }
  
  renderVariables(locals) {
    const html = Object.entries(locals)
      .map(([name, value]) => this.formatVariable(name, value))
      .join('');
    
    this.variablesPanel.innerHTML = html;
  }
  
  formatVariable(name, value) {
    // Format based on type
    if (value.type === 'list' || value.type === 'tuple') {
      return `<div class="debug-var">
        <span class="var-name">${name}</span>: 
        <span class="var-value">[${value.value.join(', ')}]</span>
        <span class="var-meta">length: ${value.length}</span>
      </div>`;
    }
    
    // ... handle other types
    
    return `<div class="debug-var">
      <span class="var-name">${name}</span>: 
      <span class="var-value">${value.value}</span>
    </div>`;
  }
}
```

**Step 3**: Add CSS for debug UI
```css
.debug-panel {
  display: grid;
  grid-template-rows: auto auto 1fr;
  height: 600px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
}

.debug-controls {
  display: flex;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid var(--border-color);
  background: var(--surface-color);
}

.debug-controls button {
  padding: 6px 12px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--button-bg);
  cursor: pointer;
}

.debug-progress {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-color);
  font-family: monospace;
  font-size: 12px;
}

.debug-content {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--border-color);
}

.debug-variables, .debug-stack {
  padding: 12px;
  background: var(--bg-color);
  overflow-y: auto;
}

.debug-var {
  padding: 4px 0;
  font-family: monospace;
  font-size: 13px;
}

.var-name {
  color: var(--variable-color);
  font-weight: 600;
}

.var-value {
  color: var(--value-color);
}

.var-meta {
  color: var(--comment-color);
  font-size: 11px;
  margin-left: 8px;
}

.debug-current-line {
  background: rgba(255, 235, 0, 0.2);
  border-left: 3px solid #ffeb00;
}

.debug-current-line-glyph {
  background: #ffeb00;
  width: 8px !important;
  margin-left: 3px;
}

/* Dark mode adjustments */
body.dark-mode .debug-current-line {
  background: rgba(255, 235, 0, 0.15);
}
```

### Phase 2: Interactive Debugging

**Challenge**: Python's `bdb` module uses synchronous execution model, but browser workers are async.

**Solution**: Use Pyodide's event loop integration and async/await:

```python
# debug-harness.py
import bdb
import asyncio
from js import postMessage, debugCommandQueue

class InteractiveDebugger(bdb.Bdb):
    def __init__(self, breakpoints):
        super().__init__()
        self.breakpoints = set(breakpoints)
        self.command_queue = asyncio.Queue()
        
    def user_line(self, frame):
        # Check if we should pause
        if frame.f_lineno in self.breakpoints:
            # Send state to UI
            state = self.capture_state(frame)
            postMessage({'type': 'paused', 'state': state})
            
            # Wait for command
            command = self.wait_for_command()
            
            if command == 'step_over':
                self.set_step()
            elif command == 'step_into':
                self.set_next(frame)
            elif command == 'step_out':
                self.set_return(frame)
            elif command == 'continue':
                self.set_continue()
            elif command == 'stop':
                self.set_quit()
    
    def wait_for_command(self):
        # This would need careful integration with Pyodide's event loop
        # Simplified pseudo-code:
        while True:
            if not debugCommandQueue.empty():
                return debugCommandQueue.get()
            # Yield to event loop
            time.sleep(0.01)
```

**Alternative approach**: Record first, then provide interactive replay (simpler and more reliable).

### Phase 3: Visual Data Structures

Use D3.js or custom SVG rendering:

```javascript
class ListNodeVisualizer {
  render(head, currentNode) {
    const nodes = this.extractNodes(head);
    const svg = this.createSVG(nodes.length);
    
    nodes.forEach((node, i) => {
      // Draw node box
      this.drawNode(svg, i, node.val, node === currentNode);
      
      // Draw arrow to next
      if (node.next) {
        this.drawArrow(svg, i, i + 1);
      }
    });
    
    return svg;
  }
  
  drawNode(svg, index, value, isCurrent) {
    const x = index * 80 + 20;
    const y = 20;
    
    // Box
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', x);
    rect.setAttribute('y', y);
    rect.setAttribute('width', 60);
    rect.setAttribute('height', 40);
    rect.setAttribute('class', isCurrent ? 'node current' : 'node');
    svg.appendChild(rect);
    
    // Value
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', x + 30);
    text.setAttribute('y', y + 25);
    text.setAttribute('text-anchor', 'middle');
    text.textContent = value;
    svg.appendChild(text);
  }
  
  drawArrow(svg, fromIndex, toIndex) {
    const fromX = fromIndex * 80 + 80;
    const toX = toIndex * 80 + 20;
    const y = 40;
    
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', fromX);
    line.setAttribute('y1', y);
    line.setAttribute('x2', toX);
    line.setAttribute('y2', y);
    line.setAttribute('class', 'arrow');
    line.setAttribute('marker-end', 'url(#arrowhead)');
    svg.appendChild(line);
  }
}
```

## User Experience

### Typical Debug Session

1. User writes solution and clicks **Test** → examples pass
2. User notices unexpected behavior on a custom input
3. User clicks **Debug** button or presses **Shift+Alt+Enter**
4. Debug panel opens, showing first line of solution
5. User sets breakpoint at line 7 by clicking gutter
6. Click **Continue** → execution pauses at line 7
7. User inspects variables in the variables panel
8. User notices `complement` is wrong value
9. Click **Step Over** a few times to observe behavior
10. User identifies the bug in the calculation
11. Click **Stop Debug** and fix the code
12. Run normal **Test** to verify fix

### Keyboard Shortcuts

- **Alt+Enter**: Run tests (existing)
- **Shift+Alt+Enter**: Debug tests (new)
- **F5**: Continue (during debug)
- **F10**: Step over
- **F11**: Step into
- **Shift+F11**: Step out
- **F9**: Toggle breakpoint on current line
- **Ctrl+K**: Clear all breakpoints

### Mobile/Responsive Considerations

Debugging is a complex desktop activity. Initial version requires desktop browser with adequate screen space. Mobile support could come later with simplified UI.

## Performance Considerations

### Execution Overhead

**Tracing cost**: `sys.settrace` adds ~10-100x overhead to Python execution.

**Mitigation strategies**:
1. Only trace when debug mode is explicitly enabled
2. Limit trace depth (e.g., only user solution code, not stdlib)
3. Set maximum steps limit (default 10,000)
4. Sample tracing for very long executions
5. Async tracing that doesn't block UI

**Expected impact**:
- Normal test run: 50-200ms (no change)
- Debug/record run: 500-2000ms (acceptable for debugging use case)
- Large inputs (n=10⁵): May need sampling or step limit

### Memory Usage

**Trace size**: Each step ~1-5 KB (locals + stack)
- 1,000 steps: ~1-5 MB
- 10,000 steps: ~10-50 MB

**Mitigation**:
1. Compress old steps (keep every 10th step after first 1000)
2. Discard stdout/stderr from trace (capture separately)
3. Limit string representations (truncate to 100 chars)
4. Don't serialize circular references
5. Offer "light trace mode" (line numbers only, no locals)

### UI Rendering

**Large traces**: 10,000 steps is too many to render all at once.

**Solution**: Virtualized scrolling and progressive rendering
- Only render visible steps in timeline
- Lazy-load variable details on expand
- Paginate step list (show 100 at a time)

## Privacy and Security

### Local Execution

All debugging happens locally in the browser:
- No debug traces sent to any server
- No solution code uploaded during debug sessions
- Breakpoints and watch expressions stored in session only

### Export Caution

If users export debug sessions:
- **Warning**: Exported traces contain your solution code and test inputs
- Optionally anonymize (remove solution code, keep only variable traces)
- Sanitize before sharing publicly

### Pyodide Sandbox

Debugging doesn't add new security concerns beyond existing Pyodide execution:
- Same worker isolation
- Same browser capabilities access
- No additional permissions required

## Testing Strategy

### Unit Tests (Jest/jsdom)

Test individual components:
```javascript
describe('DebugReplayUI', () => {
  test('steps forward through trace', () => {
    const trace = [
      {line: 1, locals: {}},
      {line: 2, locals: {x: 5}}
    ];
    const ui = new DebugReplayUI(trace, container);
    
    expect(ui.currentStep).toBe(0);
    ui.stepForward();
    expect(ui.currentStep).toBe(1);
  });
  
  test('cannot step past end', () => {
    const trace = [{line: 1, locals: {}}];
    const ui = new DebugReplayUI(trace, container);
    
    ui.stepForward();
    expect(ui.currentStep).toBe(0);
  });
});
```

### Integration Tests (Pyodide)

Test Python debugger with real solutions:
```python
# test_debugger.py
def test_execution_tracer():
    code = '''
class Solution:
    def twoSum(self, nums, target):
        for i, num in enumerate(nums):
            if num == target:
                return [i]
        return []
'''
    
    test_case = {
        'inputs': [[2, 7, 11, 15], 9],
        'expected': [0, 1]
    }
    
    result = run_with_trace(code, test_case)
    
    assert 'trace' in result
    assert len(result['trace']) > 0
    assert result['trace'][0]['line'] == 3  # First line of method
    assert 'nums' in result['trace'][0]['locals']
```

### Manual Testing Checklist

Before each release, manually verify:

**Basic functionality**:
- [ ] Record execution trace for simple problem (Two Sum)
- [ ] Step forward/backward through trace
- [ ] Variables update correctly at each step
- [ ] Primitive types display correctly
- [ ] Lists/dicts display correctly
- [ ] Call stack shows correct frames

**Edge cases**:
- [ ] Solution with syntax error
- [ ] Solution with runtime error (crashes mid-trace)
- [ ] Very long execution (10,000+ steps)
- [ ] Recursive solution (deep call stack)
- [ ] Empty solution
- [ ] Solution with no variables (just pass)

**Data structures**:
- [ ] ListNode visualization
- [ ] TreeNode visualization
- [ ] Nested lists
- [ ] Custom class instances

**UI/UX**:
- [ ] Debug panel renders correctly
- [ ] Editor highlighting works
- [ ] Keyboard shortcuts work
- [ ] Dark mode styling
- [ ] Responsive layout (minimum 1280px width)
- [ ] Export/import trace

**Performance**:
- [ ] Normal test run unaffected
- [ ] Debug run completes within reasonable time
- [ ] Large trace doesn't freeze browser
- [ ] Memory usage acceptable

## Migration Path

### Backward Compatibility

Debug feature is **strictly additive**:
- Existing test functionality unchanged
- New debug UI is optional
- Users can ignore debugging entirely
- No breaking changes to manifest or existing files

### Feature Flags

Control rollout via flags in content.js:
```javascript
const FEATURES = {
  DEBUG_RECORD: true,      // Phase 1
  DEBUG_INTERACTIVE: false, // Phase 2
  DEBUG_VISUAL_DS: false,   // Phase 3
  DEBUG_PROFILING: false    // Phase 3
};
```

Enable progressively as features stabilize.

### Documentation Updates

Update README.md:
- Add "Debugging" section after "Use it"
- Include keyboard shortcuts in a new reference section
- Add screenshots of debug UI
- Link to this design document

New file: `DEBUGGING.md` with detailed debugging guide.

## Open Questions

1. **Interactive vs. record-only**: Should Phase 2 (interactive debugging) be pursued, or is record+replay sufficient?
   - **Leaning toward**: Record+replay simpler and more reliable; interactive adds significant complexity

2. **Monaco integration depth**: Should we depend on Monaco's API, or abstract editor interaction?
   - **Leaning toward**: Direct Monaco integration acceptable; it's already a dependency

3. **Export format**: JSON, MessagePack, or custom binary format for debug traces?
   - **Leaning toward**: JSON for Phase 1 (human-readable, debuggable)

4. **Visualization library**: D3.js (powerful but large), vanilla SVG, or Canvas?
   - **Leaning toward**: Vanilla SVG (no deps, good enough)

5. **Breakpoint persistence**: Should breakpoints persist across page reloads?
   - **Leaning toward**: No persistence initially (keep simple); add localStorage later if users want it

6. **Multi-case debugging**: Debug all test cases in sequence, or one at a time?
   - **Leaning toward**: One at a time; multi-case adds UI complexity

## Success Metrics

### Adoption
- % of ZeroWait users who try debug mode within first week
- Average debug sessions per user
- Debug mode vs. test mode usage ratio

### Utility
- Time spent in debug mode per problem
- Average trace length users review
- Breakpoint usage patterns

### Performance
- P50/P95/P99 debug execution time
- Memory usage distribution
- Timeout/crash rate in debug mode

### Feedback
- GitHub issues related to debugger
- Feature requests for debug enhancements
- User testimonials

**Success threshold**: 20%+ of active users try debugging; <5% crash/timeout rate; positive community feedback.

## Timeline

### Phase 1: Record & Replay (v0.4.0)
**Target**: 6-8 weeks
- Week 1-2: Extend harness.py with execution tracer
- Week 3-4: Build replay UI in content.js
- Week 5-6: Variable serialization and visualization
- Week 7: Testing and polish
- Week 8: Documentation and release

### Phase 2: Interactive Debugging (v0.5.0)
**Target**: +4-6 weeks
- Week 1-2: Implement bdb integration
- Week 3-4: Breakpoint UI in Monaco
- Week 5: Step controls and async coordination
- Week 6: Testing and refinement

### Phase 3: Advanced Features (v0.6.0+)
**Target**: +8-12 weeks (staggered)
- Visual data structures: 3-4 weeks
- Performance profiling: 2-3 weeks
- Export/import: 2 weeks
- Algorithm visualization: 4-5 weeks

**Total time to full feature set**: ~20-26 weeks (5-6 months)

## Risks and Mitigation

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|------------|
| Pyodide tracing too slow | High | Medium | Implement sampling, step limits, and "light trace" mode |
| Memory exhaustion on large traces | High | Medium | Compression, step limits, progressive rendering |
| Monaco API changes | Medium | Low | Abstract editor interface, version pin |
| Browser compatibility issues | Medium | Medium | Test across Chrome/Edge versions, fallback UI |
| User confusion (complex UI) | Medium | Medium | Progressive disclosure, good defaults, clear docs |
| Maintenance burden | High | High | Comprehensive tests, clear code structure, community help |

## Alternatives Considered

### 1. Server-side debugging
**Pros**: More powerful, access to full CPython
**Cons**: Requires backend, costs money, slower than local, privacy concerns
**Decision**: Local-first aligns with ZeroWait's philosophy

### 2. Simplified "print debugger"
**Pros**: Much simpler to implement
**Cons**: Not competitive with LeetCode Premium
**Decision**: Pursue as Phase 1, but continue to full debugger

### 3. External tool integration (VS Code extension)
**Pros**: More powerful environment
**Cons**: Separate installation, breaks "works in browser" value prop
**Decision**: Stay in-browser; could add export to IDE later

### 4. Simulation/visualization only (no code execution)
**Pros**: Simpler, avoids execution issues
**Cons**: Doesn't help debug actual solution
**Decision**: Real debugging more valuable

## Conclusion

A local Python debugger would:
1. **Match LeetCode Premium** core debugging features
2. **Exceed Premium** with time-travel, visual data structures, offline use
3. **Stay true to ZeroWait values**: local-first, free, open source
4. **Provide clear user value**: faster debug cycles, better learning

The feature is ambitious but achievable in phases. Phase 1 (record & replay) delivers immediate value and can ship in 6-8 weeks. Later phases add polish and advanced features.

**Recommendation**: Proceed with Phase 1 implementation. Validate user interest and technical feasibility before committing to Phases 2-3.

---

**Next steps**:
1. Create GitHub issue for community feedback
2. Build Phase 1 prototype
3. Recruit beta testers from ZeroWait users
4. Iterate based on feedback
5. Ship v0.4.0 with debugging

**Questions or feedback?** Open an issue at [github.com/pravinraj213/ZeroWait](https://github.com/pravinraj213/ZeroWait)
