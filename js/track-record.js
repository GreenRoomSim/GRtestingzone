/* ==========================================================================
   GreenRoom Simulator - js/track-record.js
   Builds the track record table from a season. Nothing is typed in by hand:
   everything comes from what GRX has already recorded.

   Where the information comes from (season = GRX.newSeason(...)):
     season.episodes[i]        the log of episode i+1 (queensLeft, events)
       -> challenge name       the 'challenge' event in that log
       -> queens left          used for the rank of whoever went home
     season.queens[n].placements   one placement per episode she was in
     season.queens[n].status / eliminatedEp   who is out, and when
   So the table gains one column every time an episode finishes.

   Plain script: TrackRecord is global. Needs css/track-record.css.
   Use: container.appendChild(TrackRecord.build(season, lookup))
        lookup(id) returns the queen data (for her photo), e.g. queenData().
   ========================================================================== */

'use strict';

const TrackRecord = (function () {

  const PLACEMENT_CLASS = {
    WIN: 'p-win', TOP2: 'p-top2', HIGH: 'p-high', SAFE: 'p-safe',
    LOW: 'p-low', BTM2: 'p-btm', BTM3: 'p-btm', ELIM: 'p-elim',
    BTM1: 'p-btm', RUN: 'p-run', 'SAFE-C': 'p-safe-crit', 'SAFE-B': 'p-safe',
    WINNER: 'p-winner', 'RUNNER UP': 'p-runner', GUEST: 'p-guest',
    'MISS CON': 'p-miss-con', 'GOLDEN BOOT': 'p-golden-boot'
  };

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // 1 -> "1st", 2 -> "2nd", 11 -> "11th" ...
  function ordinal(n) {
    const rest = n % 100;
    if (rest >= 11 && rest <= 13) return n + 'th';
    return n + (['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  }

  function challengeName(log) {
    const e = log.events.find(function (ev) { return ev.type === 'challenge'; });
    return e ? e.name : '';
  }

  // The placement shown for a queen in episode number `ep` (1-based).
  // Her last episode shows ELIM instead of BTM2. Returns null once she's gone.
  function placementFor(queen, ep) {
    if (queen.eliminatedEp && ep > queen.eliminatedEp) return null;
    if (queen.eliminatedEp === ep) return 'ELIM';
    return queen.placements[ep - 1] || null;
  }

  // Best to worst, used to order the rows
  const PLACEMENT_ORDER = ['WIN', 'TOP2', 'HIGH', 'SAFE', 'SAFE-B', 'SAFE-C', 'BTM1', 'RUN', 'LOW', 'BTM3', 'BTM2', 'ELIM'];
  function placementRank(p) {
    const i = PLACEMENT_ORDER.indexOf(p);
    return i === -1 ? PLACEMENT_ORDER.length : i;
  }

  // Row order:
  //  1. Queens still in, by their MOST RECENT placement:
  //     WIN, HIGH, SAFE, LOW, BTM2. Queens with the same placement are
  //     split by the episode before that, then the one before, and so on.
  //  2. Eliminated queens underneath, in elimination order: the first queen
  //     out is the very bottom row, the second out is the row above her...
  function orderQueens(season) {
    const inComp = season.queens.filter(function (q) { return q.status === 'active'; });
    const out = season.queens.filter(function (q) { return q.status !== 'active'; });

    inComp.sort(function (a, b) {
      if (season.finale) return a.finalRank - b.finalRank;     // after the finale: winner first
      // Split premiere: queens who were in the LATEST episode go on top,
      // and queens who weren't (blank tile) go underneath them.
      const last = season.episodes.length - 1;
      const aIn = a.placements[last] ? 0 : 1;
      const bIn = b.placements[last] ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;

      // Compare most recent placements first. Blank episodes (null: a split
      // premiere episode she wasn't in) are skipped, so both halves of a
      // split cast sort together.
      const pa = a.placements.filter(Boolean).reverse();
      const pb = b.placements.filter(Boolean).reverse();
      for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
        const diff = placementRank(pa[i]) - placementRank(pb[i]);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name);
    });
    // Same episode (double sashay): the one who went out first sits lower
    const outIndex = function (q) { return season.eliminated.findIndex(function (e) { return e.id === q.id; }); };
    out.sort(function (a, b) { return (b.eliminatedEp - a.eliminatedEp) || (outIndex(b) - outIndex(a)); });
    return inComp.concat(out);
  }

  // Rank shown for a finalist, always as numbers. Tied queens share their places:
  //   winner 1st; two runners-up 2nd/3rd; Lip Sync For The Crown: final loser 2nd,
  //   the two first-round losers 3rd/4th.
  function finalistRank(season, queen) {
    if (queen.finalRank === 1) return ordinal(1);
    const crown = season.finale && season.finale.format === 'crown';
    const tier = function (q) { return crown ? q.finalRank : 2; };       // who ties with who
    const group = season.queens.filter(function (q) {
      return q.status === 'active' && q.finalRank && q.finalRank !== 1 && tier(q) === tier(queen);
    });
    const places = [];
    for (let i = 0; i < group.length; i++) places.push(ordinal(tier(queen) + i));
    return places.join('/');
  }

  function rankLabel(season, queen) {
    if (queen.status === 'active') {
      if (!season.finale) return 'TBA';
      return finalistRank(season, queen);
    }
    if (queen.finaleCut) return ordinal(queen.finalRank);      // cut in a Top 4 finale: 4th
    const log = season.episodes[queen.eliminatedEp - 1];
    if (log && log.double === 'sashay') return ordinal(log.queensLeft - 1) + '/' + ordinal(log.queensLeft);   // double sashay: shared places
    return log ? ordinal(log.queensLeft) : '';
  }

  function build(season, lookup) {
    const episodes = season.episodes;
    const table = make('table', 'track');
    table.setAttribute('aria-label', 'Track record');

    // Column widths
    const cols = make('colgroup');
    ['col-rank', 'col-name', 'col-photo'].forEach(function (c) { cols.appendChild(make('col', c)); });
    episodes.forEach(function () { cols.appendChild(make('col', 'col-ep')); });
    if (season.finale) cols.appendChild(make('col', 'col-finale'));
    table.appendChild(cols);

    // Header: row 1 = Rank / Contestant / Ep. N, row 2 = challenge names
    const thead = make('thead');
    const main = make('tr', 'head-main');
    const sub  = make('tr', 'head-sub');

    const rankTh = make('th', 'col-title', 'Rank');
    rankTh.rowSpan = 2;
    const nameTh = make('th', 'col-title', 'Contestant');
    nameTh.colSpan = 2;
    nameTh.rowSpan = 2;
    main.appendChild(rankTh);
    main.appendChild(nameTh);

    for (let i = 0; i < episodes.length; i++) {
      const log = episodes[i], nextLog = episodes[i + 1];
      main.appendChild(make('th', null, 'Ep. ' + log.episode));
      // Two-part challenge (Talent Show): one wide cell over both episodes
      if (log.talentShow && log.talentShow.part === 1 && nextLog && nextLog.talentShow && nextLog.talentShow.part === 2) {
        const wide = make('th', null, challengeName(log));
        wide.colSpan = 2;
        sub.appendChild(wide);
        main.appendChild(make('th', null, 'Ep. ' + nextLog.episode));
        i++;
      } else {
        sub.appendChild(make('th', null, challengeName(log)));
      }
    }
    if (season.finale) {
      main.appendChild(make('th', null, 'Finale'));
      sub.appendChild(make('th', null, 'Lip Sync'));
    }
    thead.appendChild(main);
    thead.appendChild(sub);
    table.appendChild(thead);

    // One row per queen
    const tbody = make('tbody');
    orderQueens(season).forEach(function (queen) {
      const row = make('tr');
      row.appendChild(make('td', 'cell-rank', rankLabel(season, queen)));
      row.appendChild(make('td', 'cell-name', queen.name));

      const photo = make('td', 'cell-photo');
      const data = lookup ? lookup(queen.id) : null;
      if (data && data.image) {
        const img = document.createElement('img');
        img.src = data.image;
        img.alt = '';
        img.addEventListener('error', function () { img.remove(); });
        photo.appendChild(img);
      }
      row.appendChild(photo);

      episodes.forEach(function (log) {
        const placement = placementFor(queen, log.episode);
        // Double sashay: both ELIMs get their own colour. Double shantay: both BTM2s do.
        let cls = placement ? (PLACEMENT_CLASS[placement] || '') : '';
        if (placement === 'ELIM' && log.double === 'sashay') cls += ' p-double-elim';
        if (placement === 'BTM2' && log.double === 'shantay') cls += ' p-double-btm';
        // Golden Balut: a yellow ring on the cell of the episode she was given it
        if (placement && season.balut === queen.id && season.balutEp === log.episode) cls += ' p-balut';
        let text = (placement === 'SAFE-C' || placement === 'SAFE-B') ? 'SAFE' : placement;
        // Lip Sync Legacy: the top 2 queen who lost the lip sync still gets a WIN, in the TOP2 colour
        if (season.legacy && placement === 'TOP2') text = 'WIN';
        row.appendChild(placement
          ? make('td', cls.trim(), text)
          : make('td', 'p-gone'));
      });

      // Finale column: finalists WINNER / RUNNER UP, everyone else GUEST
      if (season.finale) {
        if (queen.finaleCut) {
          row.appendChild(make('td', 'p-finale-elim', 'ELIM'));     // cut before the final lip sync
        } else {
          if (queen.lostRound1) {
            row.appendChild(make('td', 'p-lost-r1', 'LOST\n1ST\nROUND'));   // Lip Sync For The Crown
          } else {
            const aw = season.awards || {};
            let fin = queen.status === 'active'
              ? (queen.finalRank === 1 ? 'WINNER' : 'RUNNER UP')
              : 'GUEST';
            if (fin === 'GUEST') {
              if (aw.congeniality === queen.id) fin = 'MISS CON';
              else if (aw.goldenBoot === queen.id) fin = 'GOLDEN BOOT';
            }
            row.appendChild(make('td', PLACEMENT_CLASS[fin], fin));
          }
        }
      }
      tbody.appendChild(row);
    });
    table.appendChild(tbody);

    const wrap = make('div', 'track-wrap');
    wrap.appendChild(table);

    // Riggory: a small note underneath if the user altered any result
    if (season.rigged) {
      const block = make('div', 'track-block');
      block.appendChild(wrap);
      block.appendChild(make('p', 'track-note', '* Some placements this season were altered by the user.'));
      return block;
    }
    return wrap;
  }

  /* ---------- Download as an image ----------
     The table is built again OFF-SCREEN at the desktop layout (the phone
     styles skip it, see track-record.css), the browser lays it out, and every
     cell is then painted onto a canvas from its measured size and computed
     colours. So the picture is the same on every device. */
  function wrapLines(ctx, text, maxWidth) {
    const lines = [];
    String(text).split('\n').forEach(function (part) {
      const words = part.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); return; }
      let line = words[0];
      for (let i = 1; i < words.length; i++) {
        if (ctx.measureText(line + ' ' + words[i]).width <= maxWidth) line += ' ' + words[i];
        else { lines.push(line); line = words[i]; }
      }
      lines.push(line);
    });
    return lines;
  }

  function fontOf(st) { return st.fontStyle + ' ' + st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily; }

  function drawText(ctx, text, st, x, y, w, h, align) {
    ctx.font = fontOf(st);
    ctx.fillStyle = st.color;
    ctx.textBaseline = 'middle';
    const padL = parseFloat(st.paddingLeft) || 0, padR = parseFloat(st.paddingRight) || 0;
    const lines = wrapLines(ctx, text, w - padL - padR - 2);
    const size = parseFloat(st.fontSize);
    const lh = parseFloat(st.lineHeight) || size * 1.15;
    let cy = y + h / 2 - (lines.length * lh) / 2 + lh / 2;
    ctx.textAlign = align || 'center';
    const tx = align === 'left' ? x + padL : x + w / 2;
    lines.forEach(function (line) { ctx.fillText(line, tx, cy); cy += lh; });
  }

  // Photo cell: gradient + silhouette, then the photo covering it (like object-fit: cover, 50% 20%)
  function drawPhotoCell(ctx, x, y, w, h, img, withPhoto) {
    const g = ctx.createLinearGradient(x, y, x + w * 0.35, y + h);
    g.addColorStop(0, '#d3e9dc'); g.addColorStop(1, '#8fc3a8');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    if (withPhoto && img && img.complete && img.naturalWidth) {
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.drawImage(img, x + (w - dw) * 0.5, y + (h - dh) * 0.2, dw, dh);
      ctx.restore();
      return;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.2 + w * 0.17, w * 0.17, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + w * 0.5, y + h * 1.0, w * 0.36, h * 0.34, 0, Math.PI, 0); ctx.fill();
  }

  function paint(root, withPhotos, scale) {
    const rootRect = root.getBoundingClientRect();
    const pad = 8;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((rootRect.width + pad * 2) * scale);
    canvas.height = Math.ceil((rootRect.height + pad * 2) * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(pad - rootRect.left, pad - rootRect.top);

    const cells = Array.from(root.querySelectorAll('th, td'));
    cells.forEach(function (cell) {
      const r = cell.getBoundingClientRect(), st = getComputedStyle(cell);
      if (cell.classList.contains('cell-photo')) {
        drawPhotoCell(ctx, r.left, r.top, r.width, r.height, cell.querySelector('img'), withPhotos);
      } else {
        ctx.fillStyle = st.backgroundColor; ctx.fillRect(r.left, r.top, r.width, r.height);
      }
      const text = cell.textContent;
      if (text && text.trim()) drawText(ctx, text.trim(), st, r.left, r.top, r.width, r.height, 'center');
    });
    // Grid lines, then the thick line under the header, then the Golden Balut ring
    cells.forEach(function (cell) {
      const r = cell.getBoundingClientRect(), st = getComputedStyle(cell);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
      ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
      const bw = parseFloat(st.borderBottomWidth) || 0;
      if (bw > 1.5) { ctx.fillStyle = st.borderBottomColor; ctx.fillRect(r.left, r.bottom - bw, r.width, bw); }
    });
    cells.forEach(function (cell) {
      if (!cell.classList.contains('p-balut')) return;
      const r = cell.getBoundingClientRect();
      ctx.strokeStyle = '#ffed00'; ctx.lineWidth = 4;
      ctx.strokeRect(r.left + 2, r.top + 2, r.width - 4, r.height - 4);
    });
    // "Altered by the user" note
    const note = root.querySelector('.track-note');
    if (note) {
      const r = note.getBoundingClientRect();
      drawText(ctx, note.textContent, getComputedStyle(note), r.left, r.top, r.width, r.height, 'left');
    }
    return canvas;
  }

  function toBlob(canvas) {
    return new Promise(function (resolve, reject) {
      try { canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('no image')); }, 'image/png'); }
      catch (e) { reject(e); }
    });
  }

  function exportPng(season, lookup) {
    const holder = make('div', 'track-export-holder');
    const built = build(season, lookup);
    const wrap = built.classList.contains('track-wrap') ? built : built.querySelector('.track-wrap');
    wrap.classList.add('track-export');
    holder.appendChild(built);
    document.body.appendChild(holder);

    const imgs = Array.from(holder.querySelectorAll('img'));
    const loaded = Promise.all(imgs.map(function (img) {
      return img.complete ? null : new Promise(function (done) {
        img.addEventListener('load', done); img.addEventListener('error', done); setTimeout(done, 6000);
      });
    }));
    const fonts = document.fonts && document.fonts.load
      ? Promise.all(['400 13px Rubik', '500 13px Rubik', '700 13px Rubik', '900 13px Rubik'].map(function (f) { return document.fonts.load(f).catch(function () {}); }))
      : Promise.resolve();

    return Promise.all([loaded, fonts]).then(function () {
      const scale = 2;
      // Photos from another origin / a local file would block saving: then save without photos
      return toBlob(paint(built, true, scale)).catch(function () { return toBlob(paint(built, false, scale)); });
    }).then(function (blob) {
      holder.remove();
      return blob;
    }, function (err) { holder.remove(); throw err; });
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  // The "Download image" button (put it under the table)
  function downloadButton(season, lookup) {
    const row = make('div', 'track-actions');
    const btn = make('button', 'btn small', 'Download image');
    btn.type = 'button';
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = 'Saving...';
      exportPng(season, lookup).then(function (blob) {
        saveBlob(blob, 'greenroom-track-record.png');
        btn.textContent = 'Download image';
      }).catch(function (err) {
        console.error('Track record image failed:', err);
        btn.textContent = 'Could not save. Try again';
      }).then(function () { btn.disabled = false; });
    });
    row.appendChild(btn);
    return row;
  }

  return { build: build, exportPng: exportPng, downloadButton: downloadButton };

})();
