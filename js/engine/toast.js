// toast.js — UI toast queue (achievement unlocks, rewards, save notices).
// Max 3 visible, auto-dismiss, types: info | reward | achievement | error.
export function createToasts(root) {
  const el = document.createElement('div');
  el.className = 'toast-stack';
  el.setAttribute('aria-live', 'polite');
  root.appendChild(el);
  const queue = [];

  function render() {
    el.innerHTML = '';
    for (const t of queue.slice(0, 3)) {
      const d = document.createElement('div');
      d.className = `toast toast-${t.type}`;
      d.innerHTML = `<span class="toast-icon">${t.icon || '✦'}</span>
        <span class="toast-body"><strong>${t.title}</strong>${t.text ? `<small>${t.text}</small>` : ''}</span>`;
      el.appendChild(d);
    }
  }

  return {
    show({ title, text = '', type = 'info', icon, ms = 4200 }) {
      queue.unshift({ title, text, type, icon });
      render();
      setTimeout(() => {
        const i = queue.findIndex((t) => t.title === title && t.text === text);
        if (i >= 0) { queue.splice(i, 1); render(); }
      }, ms);
    },
    clear() { queue.length = 0; render(); },
    destroy() { el.remove(); },
  };
}
