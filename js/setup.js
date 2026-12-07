/* ==========================================================================
   GreenRoom Simulator - setup.js
   The LEFT half of the setup screen: season settings (format, premiere,
   finale, ...). Built from SETUP_OPTIONS in js/data/options.js, so adding a
   setting never needs a change here.

   Sections:
     1. Elements and state
     2. Building the panel
     3. Reading and updating settings
     4. Start-up

   Handy in the browser console (F12):
     Setup.get()    the current settings, e.g.
                    { format: 'regular', premiere: 'regular', finale: 'top3' }
   ========================================================================== */

'use strict';

const Setup = (function () {

  /* ---------- 1. Elements and state ---------- */
  const container = document.getElementById('settings');
  const state = {};
  let castSize = 0;     // how many queens are in the cast (set by Cast via Setup.setCastSize)     // group id -> chosen id (single) or array of ids (multi)


  /* ---------- 2. Building the panel ---------- */
  // Small helper: make an element with a class and optional text
  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // A locked choice (locked: true in options.js): blurred, with a lock icon.
  // It is a plain button, so clicking it (or Enter/Space) opens the popup.
  const LOCK_ICON =
    '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false">' +
    '<path fill="currentColor" d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4V7z"/>' +
    '</svg>';

  function makeLockedChoice(choice) {
    const button = make('button', 'opt opt--locked');
    button.type = 'button';
    button.setAttribute('aria-label', choice.label + ' (locked, coming soon)');

    const box = make('span', 'opt-box');
    const text = make('span', 'opt-text');
    text.appendChild(make('span', 'opt-label', choice.label));
    box.appendChild(text);

    const lock = make('span', 'opt-lock');
    lock.innerHTML = LOCK_ICON;

    button.appendChild(box);
    button.appendChild(lock);
    button.addEventListener('click', function () { showComingSoon(choice.label); });
    return button;
  }

  // The "coming soon" popup: made once, the first time it is needed
  let dialog = null;
  let dialogTitle = null;
  let dialogText = null;

  function showComingSoon(label) {
    showNotice('Coming soon', label + ': this feature is still in development and is coming soon.');
  }

  // A small popup with a title and a message (coming soon, or "you need N queens")
  function showNotice(title, message) {
    if (typeof HTMLDialogElement === 'undefined') {            // very old browsers
      window.alert(message);
      return;
    }
    if (!dialog) {
      dialog = make('dialog', 'modal');
      dialog.setAttribute('aria-labelledby', 'modal-title');

      const icon = make('span', 'modal-icon');
      icon.innerHTML = LOCK_ICON;
      const heading = make('h3', 'modal-title', title);
      heading.id = 'modal-title';
      dialogTitle = heading;
      dialogText = make('p', 'modal-text');
      const dismiss = make('button', 'btn small modal-dismiss', 'Dismiss');
      dismiss.type = 'button';
      dismiss.addEventListener('click', function () { dialog.close(); });

      // Escape closes the popup only (it must not also send you back to Home)
      dialog.addEventListener('keydown', function (event) { event.stopPropagation(); });
      // Clicking the dark area outside the box closes it too
      dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });

      dialog.appendChild(icon);
      dialog.appendChild(heading);
      dialog.appendChild(dialogText);
      dialog.appendChild(dismiss);
      document.body.appendChild(dialog);
    }
    dialogTitle.textContent = title;
    dialogText.textContent = message;
    dialog.showModal();
  }

  function makeChoice(group, choice) {
    if (choice.locked) return makeLockedChoice(choice);

    const isMulti = group.type === 'multi';

    const label = make('label', isMulti ? 'opt opt--multi' : 'opt');

    const input = document.createElement('input');
    input.type = isMulti ? 'checkbox' : 'radio';
    input.name = group.id;
    input.value = choice.id;
    input.checked = isMulti
      ? state[group.id].indexOf(choice.id) !== -1
      : state[group.id] === choice.id;

    const box = make('span', 'opt-box');
    const text = make('span', 'opt-text');
    text.appendChild(make('span', 'opt-label', choice.label));
    if (choice.note) text.appendChild(make('span', 'opt-note', choice.note));
    box.appendChild(text);

    label.appendChild(input);
    label.appendChild(box);
    return label;
  }

  // A menu button + its popup (menus: [...] in options.js). The popup lives
  // INSIDE #settings so the existing input lookups and change listener still work.
  function makeMenu(group, menu) {
    const fragment = document.createDocumentFragment();

    const button = make('button', 'btn small menu-btn');
    button.type = 'button';
    button.dataset.group = group.id;
    button.dataset.menu = menu.id;
    button.appendChild(make('span', 'menu-label', menu.label));
    const badge = make('span', 'menu-badge');
    badge.hidden = true;
    button.appendChild(badge);

    const dlg = make('dialog', 'modal modal--menu');
    dlg.appendChild(make('h3', 'modal-title', menu.label));
    if (menu.help) dlg.appendChild(make('p', 'modal-text', menu.help));

    const options = make('div', 'options');
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', menu.label);
    group.choices.forEach(function (choice) {
      if (choice.menu === menu.id) options.appendChild(makeChoice(group, choice));
    });
    dlg.appendChild(options);
    if (menu.emptyNote) {                       // shown while every choice here is unavailable
      const note = make('p', 'modal-text menu-empty', menu.emptyNote);
      note.hidden = true;
      dlg.appendChild(note);
    }

    const done = make('button', 'btn small modal-dismiss', 'Done');
    done.type = 'button';
    done.addEventListener('click', function () { dlg.close(); });
    dlg.appendChild(done);

    // Escape closes only the popup (not back to Home); clicking outside closes it too
    dlg.addEventListener('keydown', function (event) { event.stopPropagation(); });
    dlg.addEventListener('click', function (event) { if (event.target === dlg) dlg.close(); });
    button.addEventListener('click', function () { dlg.showModal(); });

    fragment.appendChild(button);
    fragment.appendChild(dlg);
    return fragment;
  }

  function makeGroup(group) {
    const section = make('section', 'group');
    section.dataset.group = group.id;

    section.appendChild(make('h4', 'group-title', group.label));
    if (group.help) section.appendChild(make('p', 'group-help', group.help));

    const options = make('div', 'options');
    options.setAttribute('role', group.type === 'multi' ? 'group' : 'radiogroup');
    options.setAttribute('aria-label', group.label);
    group.choices.forEach(function (choice) {
      if (!choice.menu) options.appendChild(makeChoice(group, choice));   // menu choices go in popups
    });
    section.appendChild(options);

    if (group.menus && group.menus.length) {
      const row = make('div', 'menu-row');
      group.menus.forEach(function (menu) { row.appendChild(makeMenu(group, menu)); });
      section.appendChild(row);
    }

    return section;
  }

  // Is this choice available with the current format and finale?
  function isAvailable(c) {
    return !c.formats || c.formats.indexOf(state.format) !== -1;
  }

  // Finale-limited choices stay visible but are greyed out with a note
  function finaleOk(c) {
    return !c.finales || c.finales.indexOf(state.finale) !== -1;
  }

  function castOk(c) { return !c.minCast || castSize >= c.minCast; }

  // Greys out choices whose finale or cast-size requirement isn't met
  function applyFinaleLocks() {
    SETUP_OPTIONS.forEach(function (group) {
      group.choices.forEach(function (c) {
        if (!c.finales && !c.minCast) return;
        const input = container.querySelector('input[name="' + group.id + '"][value="' + c.id + '"]');
        const opt = input && input.closest('.opt');
        if (!opt) return;
        const blocked = !finaleOk(c) || !castOk(c);
        if (blocked) {
          if (group.type === 'multi') state[group.id] = state[group.id].filter(function (id) { return id !== c.id; });
          else if (state[group.id] === c.id) state[group.id] = group.default;      // back to the default pick
          input.checked = false;
          input.disabled = true;
          input.dataset.finaleLock = '1';
        } else if (input.dataset.finaleLock) {
          input.disabled = false;
          delete input.dataset.finaleLock;
        }
        opt.classList.toggle('opt--disabled', blocked);
        const text = !blocked ? (c.note || '') : ((!finaleOk(c) ? c.blockedNote : c.castNote) || c.note || '');
        // Clicking a greyed-out choice explains why (a disabled input can't be clicked, but its label can)
        opt.dataset.blockMsg = blocked ? (c.popupNote || text) : '';
        opt.style.cursor = blocked ? 'pointer' : '';
        if (!opt.dataset.noticeBound) {
          opt.dataset.noticeBound = '1';
          opt.addEventListener('click', function () {
            if (opt.dataset.blockMsg) showNotice('Not available', opt.dataset.blockMsg);
          });
        }
        let note = opt.querySelector('.opt-note');
        // Menu choices show the reason underneath; Format/Premiere buttons stay clean (popup only)
        if (!note && blocked && text && c.menu) {
          note = make('span', 'opt-note');
          note.dataset.added = '1';
          opt.querySelector('.opt-text').appendChild(note);
        }
        if (note) {
          if (note.dataset.added && !blocked) note.remove();
          else note.textContent = text;
        }
      });
    });
  }

  function menuAlways(btn) {
    const group = findGroup(btn.dataset.group);
    const menu = (group.menus || []).find(function (m) { return m.id === btn.dataset.menu; });
    return !!(menu && menu.alwaysShow);
  }

  function refreshMenus() {
    container.querySelectorAll('.menu-btn').forEach(function (btn) {
      const group = findGroup(btn.dataset.group);
      const inMenu = group.choices.filter(function (c) { return c.menu === btn.dataset.menu; });
      const available = inMenu.filter(isAvailable);
      const formatOk = inMenu.some(function (c) { return !c.formats || c.formats.indexOf(state.format) !== -1; });
      const empty = btn.nextElementSibling && btn.nextElementSibling.querySelector('.menu-empty');
      if (empty) empty.hidden = available.length !== 0;
      const on = available.filter(function (c) { return state[group.id].indexOf(c.id) !== -1; }).length;
      const badge = btn.querySelector('.menu-badge');
      btn.hidden = !formatOk && !menuAlways(btn);
      badge.textContent = on + ' on';
      badge.hidden = on === 0;
    });
  }

  let forceNote = null;     // the "this format locks other settings" message

  function build() {
    const fragment = document.createDocumentFragment();
    SETUP_OPTIONS.forEach(function (group) {
      fragment.appendChild(makeGroup(group));
      if (group.id === 'format') {                 // the message sits under the Format group
        forceNote = make('p', 'settings-note');
        forceNote.hidden = true;
        fragment.appendChild(forceNote);
      }
    });
    container.appendChild(fragment);
  }


  /* ---------- 3. Reading and updating settings ---------- */
  function findGroup(id) {
    return SETUP_OPTIONS.find(function (group) { return group.id === id; });
  }

  // Make every radio button / checkbox show what is in state
  function syncInputs() {
    container.querySelectorAll('input').forEach(function (input) {
      const group = findGroup(input.name);
      if (!group) return;
      input.checked = group.type === 'multi'
        ? state[group.id].indexOf(input.value) !== -1
        : state[group.id] === input.value;
    });
  }

  // A format can force other settings (forces: {...} in options.js, e.g. Lip Sync
  // Legacy needs a Regular premiere). Forced groups are locked; the player's own
  // picks are remembered and put back when another format is chosen.
  let savedState = null;

  function applyForces() {
    const formatGroup = findGroup('format');
    const chosen = formatGroup && formatGroup.choices.find(function (c) { return c.id === state.format; });
    const forces = (chosen && chosen.forces) || null;

    if (forces && !savedState) savedState = JSON.parse(JSON.stringify(state));
    if (!forces && savedState) {
      Object.keys(savedState).forEach(function (id) { if (id !== 'format') state[id] = savedState[id]; });
      savedState = null;
    }
    if (forces) {
      Object.keys(forces).forEach(function (id) {
        state[id] = Array.isArray(forces[id]) ? forces[id].slice() : forces[id];
      });
    }
    syncInputs();

    container.querySelectorAll('input').forEach(function (input) {
      if (input.name === 'format') return;
      const forced = forces ? forces[input.name] : undefined;
      const locked = forced !== undefined && (Array.isArray(forced) || input.value !== forced);
      input.disabled = locked;
      input.closest('.opt').classList.toggle('opt--disabled', locked);
    });

    if (forceNote) {
      forceNote.textContent = (chosen && chosen.forcesNote) || '';
      forceNote.hidden = !(forces && chosen.forcesNote);
    }
  }

  // Hide choices that don't belong to the current format (formats: [...] in options.js).
  // A hidden choice that was picked is dropped: the group goes back to its default.
  function applyAvailability() {
    SETUP_OPTIONS.forEach(function (group) {
      if (group.id === 'format') return;
      const allowed = group.choices.filter(isAvailable);
      group.choices.forEach(function (c) {
        const input = container.querySelector('input[name="' + group.id + '"][value="' + c.id + '"]');
        const opt = input && input.closest('.opt');
        if (opt) opt.hidden = allowed.indexOf(c) === -1;
      });
      const allowedIds = allowed.map(function (c) { return c.id; });
      if (group.type === 'multi') {
        state[group.id] = state[group.id].filter(function (id) { return allowedIds.indexOf(id) !== -1; });
      } else if (allowedIds.indexOf(state[group.id]) === -1) {
        state[group.id] = allowedIds.indexOf(group.default) !== -1 ? group.default : allowedIds[0];
      }
    });
    syncInputs();
    applyFinaleLocks();
    refreshMenus();
  }

  // Runs whenever any radio button or checkbox changes
  function onChange(event) {
    const input = event.target;
    if (!input.matches('input')) return;

    const group = findGroup(input.name);
    if (!group) return;

    if (group.type === 'multi') {
      const others = state[group.id].filter(function (id) { return id !== input.value; });
      state[group.id] = input.checked ? others.concat(input.value) : others;
    } else {
      state[group.id] = input.value;
    }
    if (group.id === 'format') { applyForces(); applyAvailability(); }
    else if (group.id === 'finale') applyAvailability();
    else refreshMenus();
  }

  // A copy of the current settings (changing the copy changes nothing)
  function get() {
    return JSON.parse(JSON.stringify(state));
  }


  /* ---------- 4. Start-up ---------- */
  function init() {
    SETUP_OPTIONS.forEach(function (group) {
      state[group.id] = group.type === 'multi'
        ? (group.defaults || []).slice()
        : group.default;
    });
    build();
    applyForces();
    applyAvailability();
    container.addEventListener('change', onChange);
  }

  // Called by the cast screen whenever the cast changes
  function setCastSize(n) {
    castSize = n;
    applyFinaleLocks();       // grey out what the cast is too small for (a picked one goes back to its default)
    applyForces();            // a format dropped back to Regular puts the player's other picks back
    applyAvailability();
  }

  return { init: init, get: get, setCastSize: setCastSize };

})();
