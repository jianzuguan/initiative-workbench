// Runs inside a plugin's frame, before the plugin's own code (bridge.ts puts it there as text, so
// it can import nothing) and calls this. It adds `window.workbench`, documented in docs/plugins.md.
function __startWorkbench(theme) {
  const waiting = new Map();
  const listeners = new Set();
  let lastId = 0;

  const paint = (values) => {
    for (const [name, value] of Object.entries(values)) document.documentElement.style.setProperty(name, value);
  };
  paint(theme);
  const base = document.createElement('style');
  base.textContent =
    'body { margin: 0; background: var(--background); color: var(--foreground); font: 14px/1.5 system-ui, sans-serif; }';
  document.head.append(base);

  const ask = (method, args) =>
    new Promise((resolve, reject) => {
      const requestId = ++lastId;
      waiting.set(requestId, { resolve, reject });
      window.parent.postMessage({ requestId, method, ...args }, '*');
    });

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (message.type === 'theme') paint(message.theme);
    if (message.type === 'change') for (const listener of listeners) listener();
    if (message.type === 'reply') {
      const request = waiting.get(message.requestId);
      waiting.delete(message.requestId);
      if (message.error !== undefined) request?.reject(new Error(message.error));
      else request?.resolve(message.result);
    }
  });

  window.workbench = Object.freeze({
    nodes: () => ask('nodes'),
    inbox: () => ask('inbox'),
    open: (nodeId) => ask('open', { nodeId }),
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
}
