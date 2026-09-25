/**
 * Coverage survey: run every row of dev/data/meta.jsonl through the real
 * content.js spec builder and the real harness.py, then report which problems
 * the Quick Run pipeline still can't handle.
 *
 * The "solution" is the LeetCode snippet template itself (body is `pass`), so
 * answers are always wrong. That is fine: what we care about is whether the
 * pipeline can *build arguments and run* at all. A stub can only fail in ways
 * that are the harness's fault (arity mismatch, missing class, unsupported
 * type, missing import).
 *
 *   cd dev && node survey.mjs            # full run, writes out/survey.json
 *   cd dev && node survey.mjs --limit 50 # smoke test
 */

import { JSDOM } from 'jsdom';
import { loadPyodide } from 'pyodide';
import fs from 'fs';

const ROOT = new URL('..', import.meta.url).pathname;
const META = new URL('data/meta.jsonl', import.meta.url).pathname;
const OUT = new URL('out/', import.meta.url).pathname;

const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg >= 0 ? Number(process.argv[limitArg + 1]) : Infinity;

const dom = new JSDOM('<body></body>', { url: 'https://leetcode.com/problems/two-sum/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser, Node: dom.window.Node });
window.__zerowaitLoaded = true;
const ZeroWait = new Function(fs.readFileSync(`${ROOT}/content.js`, 'utf8') + '\nreturn ZeroWait;')();
const z = new ZeroWait();

const py = await loadPyodide();
py.runPython(fs.readFileSync(`${ROOT}/harness.py`, 'utf8'));
const runCase = py.globals.get('zw_run');

const rows = fs.readFileSync(META, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

/**
 * LeetCode snippets end after the signature (sometimes mid-whitespace), so fill in `pass`
 * wherever a `def`/`class` header has no deeper-indented body. Design problems have
 * several incomplete methods, hence doing this per header rather than appending one line.
 */
function withStubBodies(code) {
  // Some snippets arrive with CRLF endings, which would defeat the trailing-colon check.
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const parens = (line) => [...line].reduce((depth, char) => (char === '(' ? depth + 1 : char === ')' ? depth - 1 : depth), 0);
  const closes = (line, depth) => depth <= 0 && /:[ \t]*$/.test(line);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const header = lines[i].match(/^(\s*)(?:async\s+)?(?:def|class)\s+\w+/);
    if (!header) continue;
    // Annotated signatures can span lines (the concurrency problems do); find where one closes.
    let depth = parens(lines[i]);
    let end = i;
    while (!closes(lines[end], depth) && end + 1 < lines.length) {
      end++;
      depth += parens(lines[end]);
    }
    if (end > i) {
      for (let k = i + 1; k <= end; k++) out.push(lines[k]);
      i = end;
    }
    let j = end + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    const nextIndent = j < lines.length ? lines[j].match(/^\s*/)[0].length : -1;
    if (nextIndent <= header[1].length) out.push(`${header[1]}    pass`);
  }
  return out.join('\n');
}

/** Named parameters of `def <name>(...)`, ignoring `self`, across multi-line signatures. */
function defParams(code, name) {
  const start = code.search(new RegExp(`^[ \\t]*(?:async\\s+)?def\\s+${name}\\s*\\(`, 'm'));
  if (start < 0) return null;
  const open = code.indexOf('(', start);
  let depth = 0;
  let end = open;
  for (; end < code.length; end++) {
    if (code[end] === '(') depth++;
    else if (code[end] === ')' && --depth === 0) break;
  }
  return code
    .slice(open + 1, end)
    .split(',')
    .map((p) => p.split(/[:=]/)[0].trim())
    .filter((p) => p && p !== 'self' && p !== '*');
}

// Priority order: the first flag that matches becomes the problem's bucket.
const BUCKETS = [
  'row_error',
  'parse_error',
  'no_cases',
  'unsupported_type',
  'missing_class',
  'design_missing_class',
  'arity_mismatch',
  'missing_import',
  'stub_syntax',
  'infra_error',
  'stub_error',
  'unknown_expected',
  'ok'
];

const report = { generatedAt: new Date().toISOString(), total: 0, counts: {}, problems: [] };

for (const [index, row] of rows.entries()) {
  if (report.total >= LIMIT) break;
  report.total++;
  const flags = [];
  const detail = {};
  let cases = null;

  try {
    const snippet = (row.codeSnippets || []).find((s) => s.langSlug === 'python3' || s.langSlug === 'pythondata');
    detail.lang = snippet?.langSlug || null;
    const code = snippet?.code || '';
    detail.manual = !!JSON.parse(row.metaData || '{}').manual;

    const meta = JSON.parse(row.metaData);
    // Static drift between the metadata and the snippet we are about to run.
    const defNames = [...code.matchAll(/^\s*def\s+(\w+)\s*\(/gm)].map((m) => m[1]);
    const classes = [...code.matchAll(/^\s*class\s+(\w+)/gm)].map((m) => m[1]);
    detail.defNames = defNames;
    detail.classes = classes;
    detail.metaName = meta.name || null;
    detail.paramCount = (meta.params || []).length;
    if (meta.name && defNames.length && !defNames.includes(meta.name)) flags.push('method_name_mismatch');
    const params = defParams(code, meta.name);
    if (params && params.length !== detail.paramCount) {
      flags.push('param_count_mismatch');
      detail.defParams = params;
    }
    if (/class Node\b|class NestedInteger\b/.test(code)) flags.push('custom_node_class');

    const problem = {
      meta,
      examples: row.exampleTestcaseList,
      exampleText: row.exampleTestcases || '',
      content: row.content || ''
    };
    cases = z.testCasesFromMetadata(problem);
    if (!cases.length) {
      flags.push('no_cases');
    } else {
      if (cases.some((c) => !c.expected.known)) flags.push('unknown_expected');
      detail.caseCount = cases.length;
      detail.expected = cases[0].expected.raw?.slice(0, 80) ?? null;

      const result = JSON.parse(runCase(withStubBodies(code), JSON.stringify(cases[0].spec)));
      if (result.error) {
        const error = result.error;
        detail.error = error.slice(0, 300);
        if (/not supported by Quick Run yet/.test(error)) flags.push('unsupported_type');
        else if (/Could not find class Solution/.test(error)) flags.push('missing_class');
        else if (/Could not find class \w+/.test(error)) flags.push('design_missing_class');
        else if (/takes \d+ positional argument|unexpected keyword argument|takes from \d+ to \d+/.test(error)) flags.push('arity_mismatch');
        else if (/name '[A-Za-z_][\w.]*' is not defined/.test(error)) flags.push('missing_import');
        else if (/^(IndentationError|SyntaxError|TabError):/.test(error)) flags.push('stub_syntax');
        else if (!/^Line \d+/.test(error)) flags.push('infra_error');
        else flags.push('stub_error');
      }
    }
  } catch (error) {
    flags.push('parse_error');
    detail.error = error.message.slice(0, 300);
  }

  const bucket = BUCKETS.find((name) => flags.includes(name)) || 'ok';
  report.counts[bucket] = (report.counts[bucket] || 0) + 1;
  report.counts[`cat:${row.category}`] = (report.counts[`cat:${row.category}`] || 0) + 1;
  report.problems.push({ slug: row.slug, category: row.category, bucket, flags, ...detail });

  if (index && index % 500 === 0) console.error(`  ... ${index}/${rows.length}`);
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}survey.json`, JSON.stringify(report, null, 1));

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

const problems = report.problems;
const show = (flag, max = 12) => {
  const hits = problems.filter((p) => p.flags.includes(flag));
  if (!hits.length) return;
  console.log(`\n${flag} (${hits.length})`);
  for (const hit of hits.slice(0, max)) console.log(`  ${hit.slug} — ${hit.error || (hit.expected ?? '')}`);
  if (hits.length > max) console.log(`  ... and ${hits.length - max} more`);
};

console.log(`\nSurveyed ${report.total} problems`);
console.log('\nbuckets:');
for (const bucket of BUCKETS) if (report.counts[bucket]) console.log(`  ${bucket.padEnd(20)} ${report.counts[bucket]}`);

for (const flag of ['method_name_mismatch', 'param_count_mismatch', 'custom_node_class']) {
  const hits = problems.filter((p) => p.flags.includes(flag));
  if (hits.length) console.log(`\n${flag} (${hits.length}): ${hits.slice(0, 10).map((h) => h.slug).join(', ')}${hits.length > 10 ? ', ...' : ''}`);
}

// A stub hides argument-type mismatches: it never touches the values it is handed. Anything
// LeetCode drives with a custom judge or custom node class has to be checked with real code.
const suspects = problems.filter((p) => p.bucket === 'ok' && (p.manual || p.flags.includes('custom_node_class')));
if (suspects.length) {
  console.log(`\nPassed with a stub, but needs a real solution to verify (${suspects.length}):`);
  for (const suspect of suspects) console.log(`  ${suspect.slug}${suspect.manual ? ' [manual judge]' : ''}`);
}

for (const flag of BUCKETS.slice(0, -1)) show(flag);

console.log(`\nFull report: dev/out/survey.json`);
