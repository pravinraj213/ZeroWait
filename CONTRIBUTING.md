# Contributing to ZeroWait

Thank you for your interest in contributing to ZeroWait! This document provides guidelines for contributing to the project.

## Ways to Contribute

1. **Report Bugs**: Found a bug? Open an issue with details
2. **Suggest Features**: Have an idea? Share it in an issue
3. **Improve Documentation**: Fix typos, clarify instructions
4. **Write Code**: Implement features or fix bugs
5. **Test**: Try the extension on different problems and report results

## Reporting Bugs

When reporting bugs, please include:

1. **Problem URL**: Which LeetCode problem
2. **Browser & Version**: Chrome 120.0.0 / Edge 119.0.0
3. **Extension Version**: Found in `manifest.json`
4. **Steps to Reproduce**:
   - Step 1: ...
   - Step 2: ...
   - Step 3: ...
5. **Expected Behavior**: What should happen
6. **Actual Behavior**: What actually happened
7. **Code Sample**: The Python code that caused the issue
8. **Console Logs**: Open DevTools (F12) → Console → copy errors
9. **Screenshots**: If UI-related

### Bug Report Template

```markdown
**Problem URL**: https://leetcode.com/problems/...

**Browser**: Chrome 120.0.0

**Steps to Reproduce**:
1. Go to problem page
2. Write code: `class Solution: ...`
3. Click Quick Run

**Expected**: All tests pass

**Actual**: Error message "..."

**Console Logs**:
```
[Paste console output here]
```

**Screenshots**: [Attach if relevant]
```

## Suggesting Features

When suggesting features, please:

1. **Check existing issues** first to avoid duplicates
2. **Explain the problem** the feature would solve
3. **Describe the solution** you envision
4. **Consider alternatives** you've thought of
5. **Note any drawbacks** or trade-offs

### Feature Request Template

```markdown
**Problem**: Currently, users cannot...

**Proposed Solution**: Add a feature that...

**How it works**:
1. User does X
2. Extension does Y
3. Result is Z

**Alternatives Considered**:
- Option A: ...
- Option B: ...

**Drawbacks**:
- Might complicate...
- Could increase load time...

**Priority**: Low / Medium / High
```

## Development Setup

1. **Fork and Clone**:
   ```bash
   git clone https://github.com/YOUR_USERNAME/ZeroWait.git
   cd ZeroWait
   ```

2. **Create Icons**:
   ```bash
   ./create-icons.sh
   ```

3. **Load Extension**:
   - Chrome: `chrome://extensions/` → Developer mode → Load unpacked
   - Edge: `edge://extensions/` → Developer mode → Load unpacked

4. **Make Changes**:
   - Edit code
   - Reload extension (click refresh icon in extensions page)
   - Test on LeetCode

## 📝 Code Style

### JavaScript
- Use ES6+ features (async/await, arrow functions, classes)
- Use `const` and `let`, not `var`
- 2-space indentation
- Semicolons required
- Descriptive variable names

**Good**:
```javascript
async function extractTestCases() {
  const examples = document.querySelectorAll('pre');
  const testCases = [];
  
  for (const example of examples) {
    const parsed = this.parseExample(example);
    if (parsed) testCases.push(parsed);
  }
  
  return testCases;
}
```

**Bad**:
```javascript
function extractTestCases() {
  var e = document.querySelectorAll('pre')
  var t = []
  for(var i=0;i<e.length;i++){
    var p=this.parseExample(e[i])
    if(p)t.push(p)
  }
  return t
}
```

### CSS
- Use classes, not IDs
- Prefix all classes with `zerowait-`
- Mobile-first responsive design
- Include dark mode support

### Comments
- Explain **why**, not **what**
- Document complex algorithms
- Use JSDoc for functions

```javascript
/**
 * Parse a value string into appropriate JS type.
 * Handles JSON, arrays, numbers, strings, booleans, and null.
 * 
 * @param {string} str - The value string to parse
 * @returns {any} Parsed value
 */
parseValue(str) {
  // Implementation...
}
```

## 🧪 Testing

Before submitting:

1. **Manual Testing**: Follow TESTING.md checklist
2. **Multiple Problems**: Test on at least 5 different problems
3. **Error Cases**: Test syntax errors, timeouts, wrong answers
4. **Browser Compatibility**: Test on Chrome AND Edge
5. **No Regressions**: Verify existing features still work

## 📤 Submitting Changes

### Pull Request Process

1. **Create a Branch**:
   ```bash
   git checkout -b feature/your-feature-name
   # or
   git checkout -b fix/bug-description
   ```

2. **Make Changes**:
   - Write code
   - Test thoroughly
   - Update documentation if needed

3. **Commit**:
   ```bash
   git add .
   git commit -m "feat: add custom test case support"
   # or
   git commit -m "fix: handle empty test cases gracefully"
   ```

4. **Push**:
   ```bash
   git push origin feature/your-feature-name
   ```

5. **Open PR**:
   - Go to GitHub
   - Click "New Pull Request"
   - Fill out the PR template

### PR Template

```markdown
## Description
[Describe what this PR does]

## Type of Change
- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] New feature (non-breaking change that adds functionality)
- [ ] Breaking change (fix or feature that breaks existing functionality)
- [ ] Documentation update

## Testing Done
- [ ] Tested on Chrome
- [ ] Tested on Edge
- [ ] Tested on multiple problems
- [ ] Error cases tested
- [ ] No regressions found

## Problems Tested
1. https://leetcode.com/problems/two-sum/ - ✅ Pass
2. https://leetcode.com/problems/... - ✅ Pass
3. ...

## Screenshots
[If UI changes, include before/after screenshots]

## Checklist
- [ ] Code follows project style guidelines
- [ ] Comments added for complex logic
- [ ] Documentation updated (README, INSTALL, etc.)
- [ ] TESTING.md updated with new test cases
- [ ] No console errors or warnings
```

## 🎯 Good First Issues

Looking for where to start? Try these:

1. **Improve error messages**: Make them more user-friendly
2. **Add more selectors**: Handle LeetCode DOM variations
3. **Better test parsing**: Support more input formats
4. **UI improvements**: Better animations, tooltips
5. **Documentation**: Fix typos, add examples

## 🚀 Priority Areas

High-priority contributions:

1. **TreeNode/ListNode Support**: Parse complex data structures
2. **Better DOM Extraction**: More robust selectors
3. **Test Case Editor**: Let users add custom tests
4. **Performance**: Optimize cold start time
5. **Multi-language**: Add Java/C++ support

## 📋 Code Review Process

1. Maintainer reviews within 1 week
2. Feedback provided if changes needed
3. Once approved, PR is merged
4. Your contribution is credited

## ⚖️ License

By contributing, you agree that your contributions will be licensed under the same license as the project (see LICENSE file).

## 🤝 Code of Conduct

- Be respectful and constructive
- Welcome newcomers
- Focus on the problem, not the person
- Assume good intentions

## 📞 Questions?

- Open an issue with the `question` label
- Check existing issues for answers
- See PROJECT.md for architecture details

---

Thank you for contributing to ZeroWait! 🎉
