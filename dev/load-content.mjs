import assert from 'node:assert/strict';
import fs from 'node:fs';

// Expose the IIFE-scoped class only in the test copy, never in the extension.
export function loadContentClass() {
  window.__zerowaitLoaded = true;
  const source = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');
  const marker = '})(); // End of IIFE';
  assert.equal(source.split(marker).length, 2, 'Content script test seam must match exactly once');
  new Function(source.replace(marker, 'window.TestZeroWait = ZeroWait; })();'))();
  return window.TestZeroWait;
}
