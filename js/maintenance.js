/* ==========================================================================
   GreenRoom Simulator - js/maintenance.js
   Maintenance mode. Set enabled to true to cover EVERY page of the site with
   the "down for maintenance" screen. Set it back to false to reopen the site.
   Edit the text below to change what the report at the bottom says.
   Plain script: MAINTENANCE is global. Load in <head>, NOT deferred, so the
   site never flashes before the screen appears.
   ========================================================================== */

'use strict';

const MAINTENANCE = {
  enabled: false,                                   // <-- true = site is down, false = site is open

  title: 'Down for maintenance',
  message: 'GreenRoom is getting a little touch-up. We\u2019ll be back before the next runway.',

  report: {
    status: 'Maintenance in progress',              // small badge, e.g. "Investigating", "Fix in progress"
    reason: 'We\u2019re fixing a bug that stopped seasons from loading correctly.',   // short reason
    estimatedBack: 'About 2 hours',                 // e.g. "About 2 hours", "Tonight, 9 PM GMT", "Soon"
    updated: ''                                     // optional, e.g. "Updated 3:40 PM". Leave '' to hide
  }
};

(function () {
  if (!MAINTENANCE.enabled) return;

  document.documentElement.classList.add('maint-on');     // hides the app straight away (css/maintenance.css)

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function row(label, value) {
    const r = make('div', 'maint-row');
    r.appendChild(make('dt', 'maint-label', label));
    r.appendChild(make('dd', 'maint-value', value));
    return r;
  }

  function build() {
    const root = make('div', 'maint');
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'maint-title');

    const main = make('main', 'maint-main');
    const brand = make('div', 'maint-brand');
    const word = make('h1', 'maint-wordmark', 'GreenRoom');
    word.appendChild(make('i', 'maint-dot'));
    brand.appendChild(word);
    brand.appendChild(make('p', 'maint-tag', 'simulator'));
    main.appendChild(brand);

    const title = make('h2', 'maint-title', MAINTENANCE.title);
    title.id = 'maint-title';
    main.appendChild(title);
    if (MAINTENANCE.message) main.appendChild(make('p', 'maint-message', MAINTENANCE.message));
    main.appendChild(make('div', 'maint-bar'));
    root.appendChild(main);

    const r = MAINTENANCE.report || {};
    const card = make('section', 'maint-report');
    const head = make('div', 'maint-report-head');
    const badge = make('span', 'maint-badge');
    badge.appendChild(make('i', 'maint-badge-dot'));
    badge.appendChild(document.createTextNode(r.status || 'Maintenance'));
    head.appendChild(badge);
    if (r.updated) head.appendChild(make('span', 'maint-updated', r.updated));
    card.appendChild(head);

    const list = make('dl', 'maint-list');
    if (r.reason) list.appendChild(row('What happened', r.reason));
    if (r.estimatedBack) list.appendChild(row('Estimated back', r.estimatedBack));
    card.appendChild(list);
    root.appendChild(card);

    document.body.appendChild(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
