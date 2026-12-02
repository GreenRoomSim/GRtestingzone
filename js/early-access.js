'use strict';

const EARLY_ACCESS = {
  enabled: true,                              // <-- false = no lock screen, site open to everyone
  salt: 'greenroom-ea-ea61740b2415',            // <-- mixed into every code before hashing (changing it invalidates all hashes)
  codeHashes: [                               // <-- the hashed early access codes
    '8448d3dac9f620b8aa3f2dff948b692a8f722d1c7c5bef3932b34b25dfd0dab9',
    '59ec8bec78fbac703bd01f3645c5cfdd1fe6c1112700d4d4b19af0f123a0bbbe'
  ],
  rememberUnlock: false,                      // <-- false = locks again on every refresh. true = remember this browser
  storageKey: 'greenroom-early-access'
};

const EarlyAccess = (function () {

  /* ---------- Hashing ----------
     Uses the browser's built-in SHA-256 when it is available (https / localhost),
     and a small copy of SHA-256 otherwise (so it also works opened from a folder). */
  function sha256Fallback(text) {
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const bytes = Array.from(new TextEncoder().encode(text));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const rotr = function (x, n) { return (x >>> n) | (x << (32 - n)); };
    for (let off = 0; off < bytes.length; off += 64) {
      const w = new Array(64);
      for (let i = 0; i < 16; i++) w[i] = (bytes[off + i*4] << 24) | (bytes[off + i*4 + 1] << 16) | (bytes[off + i*4 + 2] << 8) | bytes[off + i*4 + 3];
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i-15], 7) ^ rotr(w[i-15], 18) ^ (w[i-15] >>> 3);
        const s1 = rotr(w[i-2], 17) ^ rotr(w[i-2], 19) ^ (w[i-2] >>> 10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(function (x) { return ('00000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }

  // Promise of the hash for a code: sha256(salt + ':' + CODE)
  function hashCode(code) {
    const text = EARLY_ACCESS.salt + ':' + String(code).trim().toUpperCase();
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.from(new Uint8Array(buf)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      }).catch(function () { return sha256Fallback(text); });
    }
    return Promise.resolve(sha256Fallback(text));
  }

  function isUnlocked() {
    if (!EARLY_ACCESS.rememberUnlock) {                  // not remembering: forget any earlier unlock too
      try { localStorage.removeItem(EARLY_ACCESS.storageKey); } catch (e) { /* ignore */ }
      return false;
    }
    try { return localStorage.getItem(EARLY_ACCESS.storageKey) === '1'; } catch (e) { return false; }
  }
  function remember() {
    if (!EARLY_ACCESS.rememberUnlock) return;
    try { localStorage.setItem(EARLY_ACCESS.storageKey, '1'); } catch (e) { /* private mode: ask again next visit */ }
  }

  if (!EARLY_ACCESS.enabled || isUnlocked()) return { locked: false, hash: hashCode };

  // Hide the app straight away (css/early-access.css) so nothing flashes before the lock screen
  document.documentElement.classList.add('ea-locked');

  const LOCK_SVG =
    '<svg class="ea-lock" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<path class="ea-shackle" d="M8 11V7.5a4 4 0 0 1 8 0V11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
      '<rect x="5" y="11" width="14" height="10.5" rx="2.4" fill="currentColor"/>' +
      '<circle cx="12" cy="15.4" r="1.5" class="ea-keyhole"/>' +
      '<rect x="11.2" y="15.8" width="1.6" height="3" rx="0.8" class="ea-keyhole"/>' +
    '</svg>';

  const RING_R = 112;
  const RING_LEN = 2 * Math.PI * RING_R;

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function build() {
    const root = make('div', 'ea');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'ea-title');

    // The lock: green circle, ring around it
    const stage = make('div', 'ea-stage');
    stage.innerHTML =
      '<svg class="ea-ring" viewBox="0 0 240 240" aria-hidden="true" focusable="false">' +
        '<circle class="ea-ring-track" cx="120" cy="120" r="' + RING_R + '"/>' +
        '<circle class="ea-ring-glow" cx="120" cy="120" r="' + RING_R + '" style="stroke-dasharray:' + RING_LEN.toFixed(1) + ';stroke-dashoffset:' + RING_LEN.toFixed(1) + '"/>' +
      '</svg>' +
      '<div class="ea-disc">' + LOCK_SVG + '</div>';
    root.appendChild(stage);

    const title = make('h2', 'ea-title', 'Early Access');
    title.id = 'ea-title';
    const sub = make('p', 'ea-sub', 'GreenRoom Simulator is locked for now. It is open to early access members only.');
    const welcome = make('p', 'ea-welcome', 'Welcome to GreenRoom \u2013 Early Access');
    welcome.setAttribute('aria-live', 'polite');

    // Step 1: the button. Step 2: the code box (shown when the button is clicked)
    const open = make('button', 'btn ea-btn', 'Enter Early Access Code');
    open.type = 'button';

    const form = make('form', 'ea-form');
    form.hidden = true;
    form.noValidate = true;
    const input = make('input', 'ea-input');
    input.type = 'text';
    input.placeholder = 'Early access code';
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Early access code');
    const go = make('button', 'btn ea-btn ea-go', 'Unlock');
    go.type = 'submit';
    const message = make('p', 'ea-message');
    message.setAttribute('role', 'status');
    form.appendChild(input);
    form.appendChild(go);
    form.appendChild(message);

    root.appendChild(title);
    root.appendChild(sub);
    root.appendChild(open);
    root.appendChild(form);
    root.appendChild(welcome);
    // Back to the coming soon page (small link at the bottom of the lock page)
    const back = make('button', 'ea-corner ea-back', 'Back');
    back.type = 'button';
    root.appendChild(back);
    document.body.appendChild(root);

    // The coming soon page everyone sees first, with a small early access link at the bottom
    const landing = make('div', 'ea-landing');
    landing.innerHTML =
      '<main class="ea-announcement">' +
        '<h1 class="ea-wordmark">GreenRoom<span>.</span></h1>' +
        '<p class="ea-launch">LAUNCHING DECEMBER 2ND</p>' +
      '</main>';
    const have = make('button', 'ea-corner ea-have', 'I have early access');
    have.type = 'button';
    landing.appendChild(have);
    document.body.appendChild(landing);
    root.inert = true;                              // the lock page waits behind the landing page

    have.addEventListener('click', function () {
      landing.classList.add('is-hidden');
      root.inert = false;
      open.focus();
    });
    back.addEventListener('click', function () {
      form.hidden = true;
      open.hidden = false;
      input.value = '';
      message.textContent = '';
      root.inert = true;
      landing.classList.remove('is-hidden');
      have.focus();
    });

    // ---- behaviour ----
    let wrong = 0, lockedUntil = 0, busy = false;

    open.addEventListener('click', function () {
      open.hidden = true;
      form.hidden = false;
      input.focus();
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (busy) return;
      const now = Date.now();
      if (now < lockedUntil) {
        message.textContent = 'Too many tries. Wait ' + Math.ceil((lockedUntil - now) / 1000) + ' seconds.';
        return;
      }
      const code = input.value.trim();
      busy = true;
      (code === '' ? Promise.resolve(null) : hashCode(code)).then(function (hash) {
        busy = false;
        if (hash && EARLY_ACCESS.codeHashes.indexOf(hash) !== -1) { busy = true; unlock(); return; }

        wrong++;
        if (wrong % 5 === 0) lockedUntil = Date.now() + 15000;
        message.textContent = code === '' ? 'Enter your early access code.' : 'That code isn\u2019t valid. Please try again.';
        form.classList.remove('is-shaking');
        void form.offsetWidth;                    // restart the shake
        form.classList.add('is-shaking');
        input.select();
      });
    });

    // Closing ring -> lock opens -> welcome text -> fade to the home screen
    function unlock() {
      remember();
      input.disabled = true;
      go.disabled = true;
      message.textContent = '';
      root.classList.add('is-unlocking');                       // the ring draws and closes (about 1.8s)
      window.setTimeout(function () { root.classList.add('is-open'); }, 1900);       // the lock opens
      window.setTimeout(function () { root.classList.add('is-welcome'); }, 2700);    // text appears
      window.setTimeout(function () {                                                // fade to home
        root.classList.add('is-leaving');
        document.documentElement.classList.remove('ea-locked');
        window.setTimeout(function () { root.remove(); landing.remove(); }, 900);
      }, 4400);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();

  return { locked: true, hash: hashCode };

})();
