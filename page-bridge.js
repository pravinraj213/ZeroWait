/**
 * ZeroWait page bridge (runs in the page's MAIN world).
 * Content scripts cannot see `window.monaco`, so this script reads the full editor contents
 * from Monaco's model (not the virtualized DOM) and answers requests via window.postMessage.
 */
(() => {
  if (window.__zerowaitBridge) return;
  window.__zerowaitBridge = true;

  function pickModel(monaco) {
    const editors = typeof monaco.editor.getEditors === 'function' ? monaco.editor.getEditors() : [];
    const editorModels = editors
      .map((editor) => ({ model: editor.getModel(), focused: editor.hasTextFocus?.() }))
      .filter((entry) => entry.model);
    const candidates = editorModels.length
      ? editorModels
      : monaco.editor.getModels().map((model) => ({ model, focused: false }));

    const score = ({ model, focused }) => {
      const language = model.getLanguageId?.() || '';
      const text = model.getValue();
      return (/python/.test(language) ? 4 : 0) + (/^\s*class\s+\w+/m.test(text) ? 2 : 0) + (focused ? 1 : 0);
    };
    candidates.sort((a, b) => score(b) - score(a) || b.model.getValueLength() - a.model.getValueLength());
    return candidates[0]?.model || null;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'zerowait-content' || event.data.type !== 'get-code') return;

    const reply = { source: 'zerowait-bridge', type: 'code', id: event.data.id, code: null, language: null };
    try {
      const monaco = window.monaco;
      const model = monaco?.editor ? pickModel(monaco) : null;
      if (model) {
        reply.code = model.getValue();
        reply.language = model.getLanguageId?.() || null;
      }
    } catch (error) {
      reply.error = String(error);
    }
    window.postMessage(reply, window.location.origin);
  });
})();
