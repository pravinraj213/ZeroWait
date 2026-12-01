"""
ZeroWait Python test harness.

Loaded once into Pyodide by pyodide-worker.js. The worker calls `zw_run(user_code, spec_json)`
for each test case and gets back a JSON string:
    {"actual": <LeetCode-style JSON value>, "stdout": str, "error": str | None, "timeMs": float}

spec fields:
    mode        "function" | "design"
    method      method name on Solution (function mode; optional, auto-detected when missing)
    args        list of JSON argument values (function mode)
    rawInput    single parsed value when the argument split is unknown (no metadata)
    paramTypes  LeetCode metadata types for each argument ("integer[]", "TreeNode", ...)
    paramNames  LeetCode parameter names
    returnType  LeetCode return type ("void" for in-place problems)
    outputIndex index of the argument to report for in-place problems
    outputSize  "ret" when only the first <return value> elements of that argument are judged
    ops, opArgs design-problem operation names and argument lists
    ctorTypes   constructor parameter types (design mode)
    methodTypes {method: [param types]} (design mode)
"""

import ast
import io
import json
import linecache
import math
import sys
import time
import traceback
import warnings
from collections import deque

_FILENAME = "<solution>"
_MAX_STDOUT = 20000

# Mirrors the names LeetCode pre-imports for Python 3 submissions.
_PRELUDE = """
from typing import *
from collections import *
from heapq import *
from bisect import *
from itertools import *
from functools import *
from math import inf, gcd, lcm, sqrt, ceil, floor, log, log2, log10, comb, perm, factorial, isqrt
import collections, heapq, bisect, itertools, functools, math, operator, string, re, random, copy, statistics, sys
from string import ascii_lowercase, ascii_uppercase, ascii_letters, digits

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right
"""

_prelude_code = compile(_PRELUDE, "<prelude>", "exec")


class _Unsupported(Exception):
    pass


def _base_type(t):
    return (t or "").strip()


def _build_list(values, ns):
    if values is None:
        return None
    cls = ns["ListNode"]
    dummy = cls(0)
    tail = dummy
    for v in values:
        tail.next = cls(v)
        tail = tail.next
    return dummy.next


def _build_tree(values, ns):
    if not values or values[0] is None:
        return None
    cls = ns["TreeNode"]
    root = cls(values[0])
    queue = deque([root])
    i = 1
    while queue and i < len(values):
        node = queue.popleft()
        if i < len(values) and values[i] is not None:
            node.left = cls(values[i])
            queue.append(node.left)
        i += 1
        if i < len(values) and values[i] is not None:
            node.right = cls(values[i])
            queue.append(node.right)
        i += 1
    return root


def _to_arg(value, t, ns):
    t = _base_type(t)
    if not t:
        return value
    if t == "ListNode":
        return _build_list(value, ns)
    if t == "TreeNode":
        return _build_tree(value, ns)
    if t in ("Node", "Node[]", "NestedInteger", "NestedInteger[]", "list<NestedInteger>"):
        raise _Unsupported(f"Parameter type '{t}' is not supported by Quick Run yet")
    if t.endswith("[]"):
        return None if value is None else [_to_arg(v, t[:-2], ns) for v in value]
    if t.startswith("list<") and t.endswith(">"):
        return None if value is None else [_to_arg(v, t[5:-1], ns) for v in value]
    if t in ("double", "float") and isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    return value


def _is_list_node(v):
    return hasattr(v, "val") and hasattr(v, "next") and not hasattr(v, "left")


def _is_tree_node(v):
    return hasattr(v, "val") and hasattr(v, "left") and hasattr(v, "right")


def _to_json(v, depth=0):
    if depth > 200:
        raise ValueError("Result is nested too deeply to display")
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return str(v)
        return v
    if isinstance(v, (list, tuple, deque)):
        return [_to_json(x, depth + 1) for x in v]
    if isinstance(v, (set, frozenset)):
        return sorted((_to_json(x, depth + 1) for x in v), key=repr)
    if isinstance(v, dict):
        return {str(k): _to_json(x, depth + 1) for k, x in v.items()}
    if _is_tree_node(v):
        out = []
        queue = deque([v])
        while queue:
            node = queue.popleft()
            if node is None:
                out.append(None)
                continue
            out.append(_to_json(node.val, depth + 1))
            queue.append(node.left)
            queue.append(node.right)
        while out and out[-1] is None:
            out.pop()
        return out
    if _is_list_node(v):
        out = []
        seen = set()
        node = v
        while node is not None:
            if id(node) in seen:
                raise ValueError("Returned linked list contains a cycle")
            seen.add(id(node))
            out.append(_to_json(node.val, depth + 1))
            node = node.next
        return out
    if hasattr(v, "tolist"):
        return v.tolist()
    if hasattr(v, "item"):
        return v.item()
    raise TypeError(f"Cannot serialize result of type {type(v).__name__}")


def _format_error(exc):
    if isinstance(exc, SyntaxError) and exc.filename == _FILENAME:
        detail = f"{type(exc).__name__}: {exc.msg} (line {exc.lineno})"
        if exc.text:
            detail += f"\n    {exc.text.rstrip()}"
        return detail
    frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename == _FILENAME]
    lines = [f"Line {f.lineno} in {f.name}" + (f"\n    {f.line}" if f.line else "") for f in frames]
    lines.append("".join(traceback.format_exception_only(type(exc), exc)).strip())
    return "\n".join(lines)


def _pick_method(solution_cls, preferred, arg_counts):
    if preferred and hasattr(solution_cls, preferred):
        return preferred
    candidates = [name for name, value in vars(solution_cls).items() if not name.startswith("_") and callable(value)]
    if not candidates:
        raise ValueError("Could not find a public method on class Solution")
    # Without metadata, prefer a method whose arity fits the example input (skipping helpers).
    for name in candidates:
        count = _positional_count(getattr(solution_cls(), name))
        if count in arg_counts:
            return name
    return candidates[0]


def _positional_count(fn):
    import inspect
    try:
        params = inspect.signature(fn).parameters.values()
    except (TypeError, ValueError):
        return None
    if any(p.kind == p.VAR_POSITIONAL for p in params):
        return None
    return sum(1 for p in params if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD))


def _run_function(ns, spec):
    solution_cls = ns.get("Solution")
    if solution_cls is None:
        raise ValueError("Could not find class Solution")
    if "args" in spec:
        arg_counts = {len(spec["args"])}
    else:
        raw = spec.get("rawInput")
        arg_counts = {1, len(raw)} if isinstance(raw, list) else {1}
    name = _pick_method(solution_cls, spec.get("method"), arg_counts)
    method = getattr(solution_cls(), name)

    types = spec.get("paramTypes") or []
    names = spec.get("paramNames") or []
    if "args" in spec:
        raw_args = list(spec["args"])
    else:
        # No metadata: decide between one argument and several using the signature.
        raw = spec.get("rawInput")
        count = _positional_count(method)
        if count == 1 or not isinstance(raw, list):
            raw_args = [raw]
        elif count is None or count == len(raw):
            raw_args = raw
        else:
            raise ValueError(f"Method '{name}' takes {count} arguments but the example input has {len(raw)}")

    args = [_to_arg(a, types[i] if i < len(types) else None, ns) for i, a in enumerate(raw_args)]

    # Linked-list cycle problems pass `pos` in the example but not to the method.
    if "pos" in names and len(args) == len(names):
        pos_index = names.index("pos")
        count = _positional_count(method)
        if count is not None and count < len(args):
            pos = args.pop(pos_index)
            head = args[0] if args and _is_list_node(args[0]) else None
            if head is not None and isinstance(pos, int) and pos >= 0:
                tail, target, i = head, None, 0
                node = head
                while node is not None:
                    if i == pos:
                        target = node
                    tail = node
                    node = node.next
                    i += 1
                tail.next = target

    start = time.perf_counter()
    result = method(*args)
    elapsed = (time.perf_counter() - start) * 1000

    if result is None and spec.get("returnType") in ("ListNode", "TreeNode"):
        return [], elapsed, None

    returned = None
    output_index = spec.get("outputIndex")
    if spec.get("returnType") == "void" or output_index is not None:
        returned = result
        result = args[output_index or 0] if args else None
        # e.g. "Remove Duplicates": LeetCode judges only the first `k` elements, where k is returned.
        if spec.get("outputSize") == "ret" and isinstance(returned, int) and isinstance(result, list):
            result = result[:returned]
    elif result is None and not spec.get("returnType") and args:
        # Without metadata, assume LeetCode's in-place convention.
        result = args[0]
    return _to_json(result), elapsed, returned if spec.get("outputSize") == "ret" else None


def _run_design(ns, spec):
    ops = spec.get("ops") or []
    op_args = spec.get("opArgs") or []
    if not ops or len(ops) != len(op_args):
        raise ValueError("Malformed design-problem example")
    cls = ns.get(ops[0])
    if cls is None:
        raise ValueError(f"Could not find class {ops[0]}")
    ctor_types = spec.get("ctorTypes") or []
    method_types = spec.get("methodTypes") or {}

    def convert(values, types):
        return [_to_arg(v, types[i] if i < len(types) else None, ns) for i, v in enumerate(values or [])]

    start = time.perf_counter()
    obj = cls(*convert(op_args[0], ctor_types))
    out = [None]
    for op, values in zip(ops[1:], op_args[1:]):
        out.append(_to_json(getattr(obj, op)(*convert(values, method_types.get(op, [])))))
    elapsed = (time.perf_counter() - start) * 1000
    return out, elapsed


class _BoundedOutput(io.StringIO):
    """Keep captured user output bounded while preserving write() semantics."""
    def __init__(self):
        super().__init__()
        self.truncated = False

    def write(self, text):
        remaining = max(0, _MAX_STDOUT - self.tell())
        if len(text) > remaining:
            self.truncated = True
        super().write(text[:remaining])
        return len(text)


def zw_run(user_code, spec_json):
    return _run_case(user_code, spec_json, _BoundedOutput())


def _run_case(user_code, spec_json, stdout, prepare=None):
    spec = json.loads(spec_json)
    old_stdout, old_stderr = sys.stdout, sys.stderr
    response = {"actual": None, "stdout": "", "error": None, "timeMs": 0}
    try:
        linecache.cache[_FILENAME] = (len(user_code), None, user_code.splitlines(True), _FILENAME)
        ns = {"__name__": "__main__", "__builtins__": __builtins__}
        exec(_prelude_code, ns)
        sys.stdout = sys.stderr = stdout
        code = compile(user_code, _FILENAME, "exec")
        exec(prepare(code, ns) if prepare else code, ns)
        if spec.get("mode") == "design":
            actual, elapsed = _run_design(ns, spec)
        else:
            actual, elapsed, return_count = _run_function(ns, spec)
        response["actual"] = actual
        response["timeMs"] = elapsed
        if spec.get("outputSize") == "ret":
            response["returnCount"] = return_count
    except _Unsupported as exc:
        response["error"] = str(exc)
    except RecursionError:
        response["error"] = "RecursionError: maximum recursion depth exceeded"
    except BaseException as exc:  # noqa: BLE001 - user code may raise anything, including SystemExit
        response["error"] = _format_error(exc)
    finally:
        sys.stdout, sys.stderr = old_stdout, old_stderr
    text = stdout.getvalue()
    if stdout.truncated:
        text += "\n... (output truncated)"
    response["stdout"] = text
    return json.dumps(response)


def _preview(value, depth=0, ancestors=()):
    """Preview builtins without invoking user-defined formatting or iteration."""
    from itertools import islice
    kind = type(value)
    if value is None or kind is bool or kind is float:
        return repr(value)
    if kind is int:
        return str(value) if value.bit_length() < 256 else "<large integer>"
    if kind is str:
        return repr(value[:64]) + ("…" if len(value) > 64 else "")
    if not any(kind is t for t in (list, tuple, dict, set, frozenset)):
        return "<object>"
    if id(value) in ancestors:
        return "<cycle>"
    if depth >= 2:
        return "…"
    path = ancestors + (id(value),)
    def child(item):
        return _preview(item, depth + 1, path)
    if kind is dict:
        parts = [child(k) + ": " + child(v) for k, v in islice(value.items(), 5)]
    else:
        parts = [child(item) for item in islice(value, 5)]
    if len(value) > 5:
        parts.append("…")
    left, right = ("[", "]") if kind is list else ("(", ")") if kind is tuple else ("{", "}")
    return left + ", ".join(parts)[:256] + right


class _ReplayExpressions(ast.NodeTransformer):
    """Capture values from the executing expression, including Python's own truth test."""

    _COMPUTED = (ast.Attribute, ast.Subscript, ast.BinOp, ast.UnaryOp, ast.BoolOp,
                 ast.Compare, ast.Call, ast.IfExp, ast.NamedExpr, ast.ListComp,
                 ast.SetComp, ast.DictComp, ast.JoinedStr)
    _LITERAL_OR_NAME = (ast.Name, ast.Constant, ast.List, ast.Tuple, ast.Dict, ast.Set)

    def __init__(self, source, probe_name):
        self.probe_name = probe_name
        self.source = source.encode("utf-8")
        self.line_starts = [0]
        for line in source.split("\n"):
            self.line_starts.append(self.line_starts[-1] + len(line.encode("utf-8")) + 1)
        self.labels = []

    def _label(self, node):
        start = self.line_starts[node.lineno - 1] + node.col_offset
        end = self.line_starts[node.end_lineno - 1] + node.end_col_offset
        label = self.source[start:min(end, start + 120)].decode("utf-8", "ignore")
        self.labels.append(label + ("…" if end - start > 120 else ""))
        return len(self.labels) - 1

    def _probe(self, node, label, value, condition=False):
        return ast.copy_location(ast.Call(
            func=ast.Name(id=self.probe_name, ctx=ast.Load()),
            args=[ast.Constant(label), value, ast.Constant(condition)], keywords=[]
        ), node)

    @staticmethod
    def _constant_expression(node):
        if isinstance(node, ast.Constant):
            return True
        if isinstance(node, ast.Tuple):
            return all(_ReplayExpressions._constant_expression(item) for item in node.elts)
        if isinstance(node, ast.BinOp):
            return (_ReplayExpressions._constant_expression(node.left) and
                    _ReplayExpressions._constant_expression(node.right))
        if isinstance(node, ast.UnaryOp):
            return _ReplayExpressions._constant_expression(node.operand)
        return False

    def visit(self, node):
        # Keep constant subtrees together so Python can fold them before the probe.
        result = node if self._constant_expression(node) else super().visit(node)
        if isinstance(node, self._COMPUTED) and isinstance(getattr(node, "ctx", ast.Load()), ast.Load):
            return self._probe(node, self._label(node), result)
        return result

    def _value(self, node):
        result = self.visit(node)
        if isinstance(node, self._LITERAL_OR_NAME):
            return self._probe(node, self._label(node), result)
        return result

    def _condition(self, node):
        label = self._label(node)
        if isinstance(node, ast.BoolOp):
            node.values = [self._condition(value) for value in node.values]
            test = node
        else:
            test = super().visit(node)
        return ast.copy_location(ast.IfExp(
            test=test,
            body=self._probe(node, label, ast.Constant(True), condition=True),
            orelse=self._probe(node, label, ast.Constant(False), condition=True),
        ), node)

    def visit_If(self, node):
        node.test = self._condition(node.test)
        node.body = [self.visit(stmt) for stmt in node.body]
        node.orelse = [self.visit(stmt) for stmt in node.orelse]
        return node

    visit_While = visit_If

    def visit_IfExp(self, node):
        node.test = self._condition(node.test)
        node.body = super().visit(node.body)
        node.orelse = super().visit(node.orelse)
        return node

    def visit_Assert(self, node):
        node.test = self._condition(node.test)
        if node.msg is not None:
            node.msg = self._value(node.msg)
        return node

    def visit_BoolOp(self, node):
        # Preserve the compiler's short-circuit jumps across nested Boolean expressions.
        node.values = [self._truth_operand(value) for value in node.values]
        return node

    def _truth_operand(self, node):
        if isinstance(node, (ast.BoolOp, ast.Compare, ast.IfExp, ast.UnaryOp)):
            return super().visit(node)
        return self._value(node)

    def visit_UnaryOp(self, node):
        node.operand = self._truth_operand(node.operand) if isinstance(node.op, ast.Not) else self.visit(node.operand)
        return node

    def visit_Expr(self, node):
        if not isinstance(node.value, ast.Constant):
            node.value = self._value(node.value)
        return node

    def visit_Assign(self, node):
        node.value = self._value(node.value)
        node.targets = [self.visit(target) for target in node.targets]
        return node

    def visit_AnnAssign(self, node):
        node.target = self.visit(node.target)
        if node.value is not None:
            node.value = self._value(node.value)
        return node

    def visit_AugAssign(self, node):
        node.target = self.visit(node.target)
        node.value = self._value(node.value)
        return node

    def visit_Return(self, node):
        if node.value is not None:
            node.value = self._value(node.value)
        return node

    def visit_For(self, node):
        node.iter = self._value(node.iter)
        node.target = self.visit(node.target)
        node.body = [self.visit(stmt) for stmt in node.body]
        node.orelse = [self.visit(stmt) for stmt in node.orelse]
        return node

    visit_AsyncFor = visit_For

    def visit_comprehension(self, node):
        node.iter = self._value(node.iter)
        node.target = self.visit(node.target)
        node.ifs = [self._condition(test) for test in node.ifs]
        return node

    def visit_match_case(self, node):
        if node.guard is not None:
            node.guard = self._condition(node.guard)
        node.body = [self.visit(stmt) for stmt in node.body]
        return node

    def visit_FunctionDef(self, node):
        node.body = [self.visit(stmt) for stmt in node.body]
        return node

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_Lambda(self, node):
        node.body = self._value(node.body)
        return node

    def visit_FormattedValue(self, node):
        # A format specification must remain a JoinedStr in the AST.
        node.value = self.visit(node.value)
        return node


def zw_replay(source, spec, emit):
    from dis import opname
    from inspect import CO_NEWLOCALS
    from itertools import islice
    count = size = 0
    stdout = _BoundedOutput()
    output_position = 0
    truncated = False
    frames = {}
    pending = {}
    serial = 0

    def prepare(original_code, ns):
        probe_name = "_zerowait_capture"
        while probe_name in source:
            probe_name += "_"
        instrumenter = _ReplayExpressions(source, probe_name)
        try:
            tree = instrumenter.visit(ast.parse(source, filename=_FILENAME))
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", SyntaxWarning)
                code = compile(ast.fix_missing_locations(tree), _FILENAME, "exec")
        except (SyntaxError, TypeError, ValueError, RecursionError):
            return original_code

        def capture(label, value, condition):
            recording = pending.get(sys._getframe(1)) if not truncated else None
            if recording is not None:
                entries = recording["entries"]
                if len(entries) == 12:
                    entries.pop(0)
                entries.append(dict(expression=instrumenter.labels[label], value=_preview(value)[:128],
                                    condition=condition))
            return value

        ns[probe_name] = capture
        return code

    def trace(frame, event, arg):
        nonlocal count, size, truncated, serial, output_position
        if truncated or frame.f_code.co_filename != _FILENAME:
            return None
        if not (frame.f_code.co_flags & CO_NEWLOCALS):
            return None
        if event == "call" and frame not in frames:
            serial += 1
            frames[frame] = serial
        if event in ("line", "return", "exception") and frame.f_code.co_name != "<module>":
            locals_now = frame.f_locals
            snapshot = list(islice(locals_now.items(), 12))
            values = {k[:80]: _preview(v) for k, v in snapshot
                      if not k.startswith("__")}
            sequences = {}
            indices = {}
            for name, value in snapshot:
                if name not in values:
                    continue
                if type(value) is int and abs(value) < 2**53:
                    indices[name] = value
                elif type(value) is str or type(value) is list:
                    sequences[name] = {"length": len(value), "cells": [
                        _preview(item)[:32] for item in value[:24]
                    ]}
            step = dict(frame=frames.get(frame), sequences=sequences,
                        indices=indices, line=frame.f_lineno, function=frame.f_code.co_name[:100],
                        event=event, values=values)
            if len(locals_now) > len(snapshot):
                step["localsTruncated"] = True
            recording = pending.pop(frame, None)
            if recording and recording["entries"]:
                step["evaluated"] = recording
            if event == "return" and opname[frame.f_code.co_code[frame.f_lasti]] in (
                "RETURN_VALUE", "RETURN_CONST"
            ):
                step["returned"] = _preview(arg)
            if stdout.tell() > output_position:
                step["printed"] = stdout.getvalue()[output_position:stdout.tell()]
                output_position = stdout.tell()
            encoded = json.dumps(step)
            if count >= 500 or size + len(encoded) > 262144:
                truncated = True
                sys.settrace(None)
                return None
            if event == "return" and opname[frame.f_code.co_code[frame.f_lasti]] != "YIELD_VALUE":
                frames.pop(frame, None)
            elif event == "line":
                pending[frame] = dict(step=count, entries=[])
            emit(encoded)
            count += 1
            size += len(encoded)
        return trace

    previous = sys.gettrace()
    try:
        sys.settrace(trace)
        result = json.loads(_run_case(source, spec, stdout, prepare))
    finally:
        sys.settrace(previous)
    summary = {"error": result["error"], "truncated": truncated}
    if not result["error"]:
        summary["actual"] = result["actual"]
        if "returnCount" in result:
            summary["returnCount"] = result["returnCount"]
    return json.dumps(summary)
