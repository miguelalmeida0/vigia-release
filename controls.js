// The select stores form state. Vigia renders the trigger and the entire menu.
(() => {
  let active,
    sequence = 0;
  const controls = new WeakMap();
  function close(restore = false) {
    if (!active) return;
    const { menu, trigger } = active;
    active = null;
    menu.remove();
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    trigger.removeAttribute('aria-controls');
    if (restore) trigger.focus({ preventScroll: true });
  }
  function open(select, trigger) {
    close();
    const menu = document.createElement('div'),
      id = 'choices-' + ++sequence;
    menu.id = id;
    menu.className = 'vOptions';
    menu.role = 'listbox';
    menu.setAttribute('aria-label', trigger.getAttribute('aria-label'));
    (trigger.closest('dialog') || document.body).append(menu);
    const items = Array.from(select.options, (o, i) => {
      const el = document.createElement('div');
      el.role = 'option';
      el.id = id + '-' + i;
      el.textContent = o.label;
      el.setAttribute('aria-selected', o.selected);
      el.setAttribute('aria-disabled', o.disabled);
      el.onclick = () => choose(i);
      menu.append(el);
      return el;
    });
    function position(rect) {
      menu.style.minWidth = Math.min(innerWidth - 16, Math.max(164, rect.width)) + 'px';
      const up =
        innerHeight - rect.bottom < Math.min(286, menu.scrollHeight + 14) &&
        rect.top > innerHeight - rect.bottom;
      menu.style.maxHeight = Math.min(300, (up ? rect.top : innerHeight - rect.bottom) - 14) + 'px';
      menu.style.top = (up ? rect.top - menu.offsetHeight - 5 : rect.bottom + 5) + 'px';
      menu.style.left = Math.max(8, Math.min(innerWidth - 8 - menu.offsetWidth, rect.left)) + 'px';
    }
    position(trigger.getBoundingClientRect());
    trigger.setAttribute('aria-controls', id);
    trigger.setAttribute('aria-expanded', 'true');
    let index = select.selectedIndex,
      typed = '',
      last = 0;
    function highlight(i) {
      if (!items[i]) return;
      index = i;
      items.forEach((v, j) => v.classList.toggle('highlight', i === j));
      trigger.setAttribute('aria-activedescendant', items[i].id);
      const row=items[i],top=row.offsetTop,bottom=top+row.offsetHeight;
      if(top<menu.scrollTop)menu.scrollTop=top;
      else if(bottom>menu.scrollTop+menu.clientHeight)menu.scrollTop=bottom-menu.clientHeight;
    }
    function choose(i) {
      if (!select.options[i] || select.options[i].disabled) return;
      close(true);
      select.selectedIndex = i;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    trigger.focus({ preventScroll: true });
    active = {
      menu,
      position,
      trigger,
      key(k) {
        if (k === 'Enter' || k === ' ') return choose(index);
        if (k === 'Escape') return close(true);
        if (k === 'Home' || k === 'End') return highlight(k === 'Home' ? 0 : items.length - 1);
        if (k === 'ArrowDown' || k === 'ArrowUp')
          return highlight((index + (k === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        if (k.length === 1) {
          typed = (Date.now() - last < 650 ? typed : '') + k.toLowerCase();
          last = Date.now();
          highlight(items.findIndex((v) => v.textContent.toLowerCase().startsWith(typed)));
        }
      },
    };
    highlight(index);
  }
  function bind(s) {
    if (controls.has(s)) {
      controls.get(s)();
      return;
    }
    const b = document.createElement('div'),
      label = s.getAttribute('aria-label') || 'Choose';
    s.tabIndex = -1;
    s.setAttribute('aria-hidden', 'true');
    s.classList.add('vModel');
    b.tabIndex = 0;
    b.className = 'vSelect';
    b.role = 'combobox';
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-haspopup', 'listbox');
    b.dataset.field = s.id;
    const span = document.createElement('span');
    b.append(span);
    s.after(b);
    function sync() {
      const value = s.selectedOptions[0]?.label || label;
      if (span.textContent !== value) span.textContent = value;
      b.disabled = s.disabled;
    }
    controls.set(s, sync);
    sync();
    s.addEventListener('change', sync);
    for (const name of ['value', 'selectedIndex']) {
      const { get, set } = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, name);
      Object.defineProperty(s, name, {
        get,
        set(v) {
          set.call(this, v);
          sync();
        },
        configurable: true,
      });
    }
    b.onclick = () => (active?.trigger === b ? close() : open(s, b));
    b.onkeydown = (e) => {
      if (e.key === 'Tab') {
        close();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (!active && e.key === 'Escape') return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', 'Escape'].includes(e.key) && e.key.length !== 1)
        return;
      e.preventDefault();
      e.stopPropagation();
      if (active?.trigger !== b) {
        open(s, b);
        if (['Enter', ' '].includes(e.key)) return;
      }
      active.key(e.key);
    };
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (active && !active.menu.contains(e.target) && !active.trigger.contains(e.target)) close();
    },
    true,
  );
  document.addEventListener(
    'scroll',
    (e) => {
      if (active && e.target !== active.menu && e.target.contains?.(active.trigger)) {
        const pos = active.trigger.getBoundingClientRect();
        // Keep anchored during focus scrolling. Close once the trigger leaves its pane.
        const clip = e.target.getBoundingClientRect?.() || {top:0,bottom:innerHeight};
        if(pos.bottom<=Math.max(0,clip.top)||pos.top>=Math.min(innerHeight,clip.bottom))close();
        else active.position(pos);
      }
    },
    true,
  );
  window.addEventListener('resize', () => close());
  document.addEventListener('close', () => close(), true);
  new MutationObserver((records) => {
    if (active && !active.trigger.isConnected) close();
    for (const rec of records) {
      const model = rec.target.closest?.('select');
      if (model) bind(model);
      for (const node of rec.addedNodes)
        if (node.nodeType === 1) {
          if (node.matches('select')) bind(node);
          else node.querySelectorAll('select').forEach(bind);
        }
    }
  }).observe(document.body, { subtree: true, childList: true });
  document.querySelectorAll('select').forEach(bind);
})();
