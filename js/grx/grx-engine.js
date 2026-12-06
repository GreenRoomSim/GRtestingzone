/* ==========================================================================
   GreenRoom Simulator - js/grx/grx-engine.js
   GRX: simulates a regular season. No DOM, no text: returns plain data
   (an event log per episode) that any UI can play back.
   Needs js/grx/grx-config.js first.

   Console (F12):
     const s = GRX.newSeason(Cast.getQueens(), Setup.get());
     GRX.runEpisode(s);   GRX.runSeason(s);
     GRX.simulate(500, Cast.getQueens());   // table of results
   ========================================================================== */

'use strict';

const GRX = (function () {

  const C = GRX_CONFIG;

  /* ---------- Random numbers ---------- */
  // Every random roll uses Math.random (no seeds, so seasons can't be replayed)

  // Bell-curve random number: mostly near 0, sometimes far away
  function gauss(rng) {
    return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  }

  function round(n) { return Math.round(n * 100) / 100; }


  /* ---------- Season state ---------- */
  function btm2CapFor(castSize) {
    const row = C.btm2Cap.find(function (r) { return castSize >= r.minCast; });
    return row ? row.cap : 3;
  }

  // How many queens are left when the regular episodes stop (the finalists)
  function finaleSizeFor(settings) {
    const size = settings && C.finaleSizes ? C.finaleSizes[settings.finale] : null;
    return size || C.finaleAt;
  }

  // Which premiere format this season uses: { id, episodes, tops }.
  // 'regular' = no special premiere (episodes: 0). A split premiere needs a
  // big enough cast, otherwise it falls back to a normal top 2 premiere.
  function premiereFor(castSize, settings) {
    const table = C.premieres || {};
    let id = settings ? settings.premiere : null;
    if (!table[id]) return { id: 'regular', episodes: 0, tops: 0 };
    if (table[id].minCast && castSize < table[id].minCast) id = 'top2';
    return { id: id, episodes: table[id].episodes, tops: table[id].tops };
  }

  // Talent Show extra: null (off), 'premiere' (episodes 1-2) or 'mid' (around 10-9 left)
  function talentModeFor(castSize, settings) {
    const X = C.talentShowExtra;
    const on = settings && X && (settings.extras || []).indexOf(X.id) !== -1;
    if (!on || castSize < X.minCast) return null;
    if (castSize <= X.premiereMaxCast) return 'premiere';
    return Math.random() < X.premiereChance ? 'premiere' : 'mid';
  }

  function newSeason(queens, settings) {
    settings = settings || {};
    // Lip Sync Legacy: Regular or Non Elimination premiere, any finale, Riggory only
    const legacy = settings.format === 'lipsync-legacy';
    if (legacy) settings = Object.assign({}, settings, {
      premiere: settings.premiere === 'nonelim' ? 'nonelim' : 'regular',
      extras: (settings.extras || []).filter(function (id) { return id === 'riggory'; })
    });
    const season = seasonState(queens, settings);
    season.legacy = legacy;
    season.nonElim = legacy && settings.premiere === 'nonelim';   // episode 1: the elimination is blocked
    // A Talent Show premiere replaces the Premiere setting (no special premiere)
    season.premiere = season.talentMode === 'premiere'
      ? { id: 'regular', episodes: 0, tops: 0 }
      : premiereFor(queens.length, settings);
    return season;
  }

  function seasonState(queens, settings) {
    return {
      rng: Math.random,
      settings: settings || {},
      episode: 1,
      queens: queens.map(function (q) {
        return { id: q.id, name: q.name, stats: q.stats, status: 'active',
                 placements: [], lipSyncs: 0, wins: 0, eliminatedEp: null, finalRank: null, finaleCut: false, lostRound1: false };
      }),
      challengeHistory: [],
      talentMode: talentModeFor(queens.length, settings), // null / 'premiere' / 'mid' (Talent Show extra)
      premiere: null,                       // set just below (a Talent Show premiere replaces it)
      splitGroups: null,                    // split premiere: [[ids ep 1], [ids ep 2]]
      btm2Cap: btm2CapFor(queens.length),   // BTM2 appearances that get a queen sent home
      balut: null,
      balutEp: null,                        // the episode the Balut was awarded in
                               // id of the Golden Balut holder (guaranteed a finale spot)
      lastWinner: null,                     // id of last episode's winner
      runwayHistory: [],      // theme ids used so far
      songHistory: [],        // lip sync song ids used so far
      eliminated: [],
      rigged: false,                        // true once the user has locked in an altered result (Riggory)
      episodes: [],
      finaleAt: finaleSizeFor(settings),    // queens left when the finale begins
      finale: null,                         // the finale log, once it has been run
      winner: null,                         // id of the winner, once the finale has been run
      done: false
    };
  }

  function activeQueens(state) {
    return state.queens.filter(function (q) { return q.status === 'active'; });
  }

  function getEpisodeShape(n) {
    const row = C.episodeShapes.find(function (r) { return n >= r.minQueens; });
    if (!row) return null;
    return {
      safe: row.safe === 'rest' ? n - row.top - row.bottom : row.safe,
      top: row.top,
      bottom: row.bottom
    };
  }


  /* ---------- Scoring ---------- */
  function statMix(queen, weights) {
    let total = 0;
    Object.keys(weights).forEach(function (key) { total += queen.stats[key] * weights[key]; });
    return total;
  }

  function roll(state, queen, weights, sd) {
    return statMix(queen, weights) + gauss(state.rng) * sd;
  }

  // How far through the regular season we are: 0 = first episode, 1 = last
  // episode before the finale.
  function seasonProgress(state) {
    const total = state.premiere.episodes + (state.nonElim ? 1 : 0) + Math.max(0, state.queens.length - state.finaleAt);
    return total > 1 ? Math.min(1, state.episodes.length / (total - 1)) : 0;
  }

  function stageWindow(challenge) {
    if (!challenge.stages || !challenge.stages.length || !C.stages) return [0, 1];
    let lo = 1, hi = 0;
    challenge.stages.forEach(function (name) {
      const s = C.stages[name];
      if (!s) return;
      lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]);
    });
    return lo > hi ? [0, 1] : [lo, hi];
  }

  function pickChallenge(state, allowGroups) {
    const hist = state.challengeHistory;
    const first = state.episode === 1;
    const p = seasonProgress(state);
    const last = activeQueens(state).length === state.finaleAt + 1;      // the last episode before the finale
    // slots: { first: w, last: w } = only in the first and/or last episode, w = how likely (1 = normal)
    const slotW = function (c) { return c.slots ? (first ? c.slots.first : last ? c.slots.last : 0) || 0 : 1; };
    // 'once' challenges (staples) that have already happened are out for good
    const available = C.challenges.filter(function (c) { return !c.special && !(c.once && hist.indexOf(c.id) !== -1) && (!c.groups || allowGroups) && slotW(c) > 0; });
    const byId = function (id) { return C.challenges.find(function (c) { return c.id === id; }); };

    // Episode 1: a 'first episode only' challenge (Talent Show) is picked
    if (first) {
      const openers = available.filter(function (c) { return c.firstEpisode === 'only' || (C.openers || []).indexOf(c.id) !== -1 || (c.slots && c.slots.first); });
      if (openers.length) {
        const ow = openers.map(function (c) { return c.slots ? slotW(c) : 1; });
        let r = state.rng() * ow.reduce(function (a, b) { return a + b; }, 0);
        for (let i = 0; i < openers.length; i++) { r -= ow[i]; if (r < 0) return openers[i]; }
        return openers[openers.length - 1];
      }
    }

    const firstOk = function (c) {
      if (c.firstEpisode === 'only') return first;
      if (c.firstEpisode === 'never') return !first;
      return true;
    };
    const stageOk = function (c) { const w = stageWindow(c); return p >= w[0] && p <= w[1]; };
    const coolOk  = function (c) { return hist.slice(-C.challengeCooldown).indexOf(c.id) === -1; };

    // Strictest first; relax the stage window, then the cooldown, if nothing is left
    let pool = available.filter(function (c) { return firstOk(c) && stageOk(c) && coolOk(c); });
    if (!pool.length) pool = available.filter(function (c) { return firstOk(c) && coolOk(c); });
    if (!pool.length) pool = available.filter(firstOk);
    if (!pool.length) pool = available.length ? available.slice() : C.challenges.slice();

    // Variety: same category as last episode (or the one before) is much less likely
    const lastCat = hist.length > 0 && byId(hist[hist.length - 1]) ? byId(hist[hist.length - 1]).category : null;
    const gapCat  = hist.length > 1 && byId(hist[hist.length - 2]) ? byId(hist[hist.length - 2]).category : null;
    const weights = pool.map(function (c) {
      const slot = c.slots ? slotW(c) : 1;
      if (!c.category) return slot;
      if (c.category === lastCat) return C.categoryRepeatWeight * slot;
      if (c.category === gapCat) return C.categoryGapWeight * slot;
      return slot;
    });
    let roll = state.rng() * weights.reduce(function (a, b) { return a + b; }, 0);
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll < 0) return pool[i];
    }
    return pool[pool.length - 1];
  }


  // Pick from a library (RUNWAY_THEMES, LIPSYNC_SONGS), not repeating until
  // every entry has been used. Returns null if the library is empty.
  function pickFresh(state, list, used) {
    if (!list || list.length === 0) return null;
    let pool = list.filter(function (item) { return used.indexOf(item.id) === -1; });
    if (pool.length === 0) {
      const last = used[used.length - 1];
      used.length = 0;
      pool = list.length > 1 ? list.filter(function (item) { return item.id !== last; }) : list.slice();
    }
    const pick = pool[Math.floor(state.rng() * pool.length)];
    used.push(pick.id);
    return pick;
  }


  /* ---------- Premieres ---------- */
  // Split the cast in two for a split premiere (random; the first half is
  // the bigger one if the cast is odd). Returns [[ids], [ids]].
  function makeSplitGroups(state, everyone) {
    const shuffled = everyone.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(state.rng() * (i + 1));
      const tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp;
    }
    const half = Math.ceil(shuffled.length / 2);
    const idsOf = function (list) { return list.map(function (q) { return q.id; }); };
    return [idsOf(shuffled.slice(0, half)), idsOf(shuffled.slice(half))];
  }

  // The rest of a premiere episode, after challenge + runway have been scored.
  // No bottoms and no elimination: the top of the week is SAFE/HIGH, and the
  // best two lip sync for the win (winner: WIN, loser: TOP2).
  // Returns a DRAFT (nothing is recorded until commitEpisode).
  function preparePremiere(state, everyone, active, ranked, events) {
    const topCount = Math.max(2, Math.min(state.premiere.tops, active.length));
    const tops = ranked.slice(0, topCount);
    const safe = ranked.slice(topCount);
    const pair = tops.slice(0, 2);

    const ls = pair.map(function (q) {
      return { q: q, s: roll(state, q, { lipSync: 1 }, C.lipSyncChaos) };
    }).sort(function (a, b) { return b.s - a.s; });
    const winner = ls[0].q, loser = ls[1].q;
    const song = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);

    return { kind: 'premiere', events: events, everyone: everyone, active: active,
             tops: tops,           // everyone in the top of the week (includes the top 2)
             safe: safe, pair: pair, winner: winner, loser: loser, song: song };
  }


  /* ---------- Talent Show (two-part challenge) ---------- */
  // 0 = not a talent show episode, 1 = part 1 (starts now), 2 = part 2 (due now)
  function talentShowPhase(state, everyone, isPremiere) {
    const T = C.talentShow;
    if (!T || isPremiere || !state.talentMode) return 0;     // only with the Talent Show extra
    if (state.talentShow) return state.talentShow.done ? 0 : 2;
    if (state.talentMode === 'premiere') return state.episode === 1 ? 1 : 0;
    if (state.queens.length < T.minCast) return 0;
    if (everyone.length <= T.maxLeft && everyone.length >= T.minLeft) return 1;
    return 0;
  }

  // The BTM2 lip sync (shared logic: BTM2 cap, double shantay / sashay)
  function decideBtm2(state, btm2, n, shantayChance, sashayChance) {
    const ls = btm2.map(function (q) {
      return { q: q, s: roll(state, q, { lipSync: 1 }, C.lipSyncChaos) };
    }).sort(function (a, b) { return b.s - a.s; });
    let stay = ls[0].q, out = ls[1].q;
    const capped = btm2.filter(function (q) { return q.lipSyncs + 1 >= state.btm2Cap; });
    let target = null;
    if (capped.length === 1) target = capped[0];
    else if (capped.length === 2 && btm2[0].lipSyncs !== btm2[1].lipSyncs) {
      target = btm2[0].lipSyncs > btm2[1].lipSyncs ? btm2[0] : btm2[1];
    }
    let forcedByCap = false;
    if (target && target !== out) {
      out = target;
      stay = btm2.find(function (q) { return q !== out; });
      forcedByCap = true;
    }
    const canDoubleSashay = n - 2 >= state.finaleAt;
    let double = null;
    const dr = state.rng();
    if (dr < shantayChance && !forcedByCap && capped.length === 0) double = 'shantay';
    else if (dr >= 1 - sashayChance && canDoubleSashay) double = 'sashay';
    return { stay: stay, out: out, forcedByCap: forcedByCap, double: double, canDoubleSashay: canDoubleSashay };
  }

  // `active` = the queens performing this week, `ranked` = them best to worst.
  function prepareTalentShow(state, part, groups, everyone, active, ranked, events) {
    const T = C.talentShow;
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    const rest = everyone.filter(function (q) { return active.indexOf(q) === -1; });
    const pair = ranked.slice(0, 2);
    const btm = ranked[ranked.length - 1];
    const safe = ranked.slice(2, ranked.length - 1);

    const ls = pair.map(function (q) {
      return { q: q, s: roll(state, q, { lipSync: 1 }, C.lipSyncChaos) };
    }).sort(function (a, b) { return b.s - a.s; });
    const winSong = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);

    const d = { kind: part === 1 ? 'talent1' : 'talent2', groups: groups, events: events,
                everyone: everyone, active: active, n: everyone.length, rest: rest,
                pair: pair, winner: ls[0].q, loser: ls[1].q, safe: safe, btm: btm, winSong: winSong,
                prev: null, run: rest, btm2: null, double: null };
    if (part === 2) {
      const prev = everyone.find(function (q) { return q.id === state.talentShow.btm1; });
      d.prev = prev;
      d.run = rest.filter(function (q) { return q !== prev; });
      d.btm2 = [prev, btm];
      Object.assign(d, decideBtm2(state, d.btm2, everyone.length, T.doubleShantayChance, T.doubleSashayChance));
      d.song = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);
    }
    d.talent = { part: part, performing: ids(active), raters: ids(rest) };
    return d;
  }

  function commitTalentShow(state, d) {
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    const part = d.talent.part;
    if (d.rigged) state.rigged = true;
    const placement = {};
    d.rest.forEach(function (q) { placement[q.id] = 'RUN'; });
    d.safe.forEach(function (q) { placement[q.id] = 'SAFE-C'; });     // safe, but critiqued
    placement[d.winner.id] = 'WIN';
    placement[d.loser.id] = 'TOP2';
    if (part === 1) placement[d.btm.id] = 'BTM1';
    else { placement[d.btm.id] = 'BTM2'; placement[d.prev.id] = 'BTM2'; }
    const events = d.events.concat(resultEvents(d));

    d.everyone.forEach(function (q) { q.placements.push(placement[q.id]); });
    d.winner.wins++;
    state.lastWinner = d.winner.id;

    if (part === 1) {
      state.talentShow = { groups: d.groups, btm1: d.btm.id, done: false };
    } else {
      state.talentShow.done = true;
      d.btm2.forEach(function (q) { q.lipSyncs++; });
      const goingHome = d.double === 'shantay' ? [] : d.double === 'sashay' ? [d.out, d.stay] : [d.out];
      goingHome.forEach(function (q) {
        q.status = 'eliminated';
        q.eliminatedEp = state.episode;
        state.eliminated.push({ id: q.id, episode: state.episode });
      });
    }

    const log = { episode: state.episode, queensLeft: d.n, double: part === 2 ? (d.double || null) : null,
                  talentShow: d.talent, appearing: ids(d.active), events: events };
    state.episodes.push(log);
    state.episode++;
    if (activeQueens(state).length <= state.finaleAt) state.done = true;
    return log;
  }


  /* ---------- Lip Sync Legacy ----------
     The top 2 lip sync for the win, the winner chops one bottom queen.
     `ranked` = this week's queens best to worst. Returns a DRAFT. */
  function prepareLegacy(state, active, ranked, n, events) {
    const L = C.legacy;
    const row = L.shapes.find(function (r) { return n >= r.minQueens; }) || L.shapes[L.shapes.length - 1];
    let bottom = row.bottom;
    if (row.bottom3Chance && state.rng() < row.bottom3Chance) bottom = 3;
    bottom = Math.min(bottom, n - 2);

    // Order, best to worst: top 2, HIGHs, SAFE, LOW, bottom. A LOW only comes with a BTM2.
    const hasLow = bottom === 2 && row.lowChance && n - 2 - bottom >= 1 && (L.maxInTopAndBottom || 6) >= 5 && state.rng() < row.lowChance;
    const room = n - 2 - bottom - (hasLow ? 1 : 0);
    // Never more than maxInTopAndBottom queens in the top 2 + HIGHs + LOW + bottom
    const cap = (L.maxInTopAndBottom || 6) - 2 - bottom - (hasLow ? 1 : 0);
    const maxHighs = L.maxHighs || 1;      // top 2 + this many HIGHs = never more than 3 up top, whatever the shapes say
    const highCount = row.high ? Math.max(0, Math.min(room, cap, maxHighs, 1 + Math.floor(state.rng() * row.high))) : 0;

    const pair = ranked.slice(0, 2);
    const highs = ranked.slice(2, 2 + highCount);
    const bottoms = ranked.slice(n - bottom);          // best to worst: the weakest is last
    const low = hasLow ? ranked[n - bottom - 1] : null;
    const safe = ranked.slice(2 + highCount, n - bottom - (hasLow ? 1 : 0));

    const ls = pair.map(function (q) {
      return { q: q, s: roll(state, q, { lipSync: 1 }, C.lipSyncChaos) };
    }).sort(function (a, b) { return b.s - a.s; });

    // The chop: usually the weakest bottom queen, sometimes a surprise pick
    const weakest = bottoms[bottoms.length - 1];
    let chopped = weakest;
    if (bottoms.length > 1 && state.rng() < L.surpriseChance) {
      const others = bottoms.filter(function (q) { return q !== weakest; });
      chopped = others[Math.floor(state.rng() * others.length)];
    }

    const song = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);
    return { kind: 'legacy', events: events, active: active, n: n, pair: pair,
             ranked: ranked, winner: ls[0].q, loser: ls[1].q, highs: highs, low: low, safe: safe, bottoms: bottoms, chopped: chopped, song: song,
             blocked: !!state.nonElim && state.episode === 1 };   // Non Elimination Premiere: the chop is blocked
  }


  /* ---------- One episode ----------
     Two stages, so the Riggory update can step in between them:
       prepareEpisode(state)        simulates the episode and returns a DRAFT
                                    (nothing is recorded yet, except the
                                    challenge/runway/song histories)
       commitEpisode(state, draft)  records the draft as the real result
     runEpisode() does both in one go, exactly as before. */
  function prepareEpisode(state) {
    const everyone = activeQueens(state);
    const isPremiere = state.episode <= state.premiere.episodes;
    const ts = talentShowPhase(state, everyone, isPremiere);   // 0 / 1 / 2
    let talentGroups = null;

    // Who is in this episode. Only a split premiere has part of the cast.
    let active = everyone;
    if (isPremiere && state.premiere.id === 'split') {
      if (!state.splitGroups) state.splitGroups = makeSplitGroups(state, everyone);
      const group = state.splitGroups[state.episode - 1];
      active = everyone.filter(function (q) { return group.indexOf(q.id) !== -1; });
    }

    // Talent show: half the cast performs each week
    if (ts) {
      talentGroups = ts === 1 ? makeSplitGroups(state, everyone) : state.talentShow.groups;
      const grp = talentGroups[ts - 1];
      active = everyone.filter(function (q) { return grp.indexOf(q.id) !== -1; });
    }

    const n = active.length;
    const shape = (isPremiere || ts) ? null : getEpisodeShape(n);
    if (state.done || (!isPremiere && !ts && !shape)) { state.done = true; return null; }

    const events = [];
    const ids = function (list) { return list.map(function (q) { return q.id; }); };

    // Queens' entrance: episode 1 (everyone, or the first half in a split),
    // and episode 2 of a split premiere (the second half)
    if (state.episode === 1 || (isPremiere && state.premiere.id === 'split')) {
      // (a Talent Show premiere: everyone enters, even though half perform)
      events.push({ type: 'entrance', queens: ids(ts && state.episode === 1 ? everyone : active) });
    }

    // Challenge + runway
    const GG = C.girlGroupsEpisode || { minCast: 8, maxCast: 12 };
    const ggOK = state.episode > 1 && !isPremiere && !ts && !state.legacy && n >= GG.minCast && n <= GG.maxCast;
    const challenge = ts ? C.challenges.find(function (c) { return c.special === 'talentShow'; }) : pickChallenge(state, ggOK);
    state.challengeHistory.push(challenge.id);
    const chal = {}, runway = {}, total = {};
    active.forEach(function (q) {
      chal[q.id]   = roll(state, q, challenge.weights, C.chaos);
      runway[q.id] = roll(state, q, C.runwayWeights, C.chaos);
      total[q.id]  = chal[q.id] * C.challengeShare + runway[q.id] * (1 - C.challengeShare);
    });
    const bands = {};
    C.performanceBands.forEach(function (band) { bands[band.id] = []; });
    active.slice().sort(function (a, b) { return chal[b.id] - chal[a.id]; }).forEach(function (q) {
      const band = C.performanceBands.find(function (b) { return chal[q.id] >= b.min; });
      bands[band.id].push(q.id);
    });
    events.push({ type: 'challenge', id: challenge.id, name: challenge.name,
                  scores: scoreMap(chal), bands: bands, part: ts || null });
    const theme = pickFresh(state, typeof RUNWAY_THEMES !== 'undefined' ? RUNWAY_THEMES : [], state.runwayHistory);
    events.push({ type: 'runway', theme: theme ? { id: theme.id, name: theme.name } : null, scores: scoreMap(runway) });

    // Rank best to worst
    const ranked = active.slice().sort(function (a, b) { return total[b.id] - total[a.id]; });

    // Premieres: a draft too (top 2 lip sync for the win)
    if (isPremiere) return preparePremiere(state, everyone, active, ranked, events);
    if (ts) return prepareTalentShow(state, ts, talentGroups, everyone, active, ranked, events);

    // Lip Sync Legacy: top 2 lip sync, the winner chops a bottom queen
    if (state.legacy) return prepareLegacy(state, active, ranked, n, events);

    // Girl Groups: the user picks the groups first (GRX.applyGroups finishes the draft)
    if (challenge.groups) {
      return { kind: 'groups', events: events, active: active, n: n, shape: shape, ranked: ranked, total: total,
               resolved: false, mode: null, groupIds: null };
    }

    return prepareRegular(state, active, ranked, n, shape, events);
  }

  // GOLDEN BALUT: the Drag Council (every eliminated queen) votes at random.
  // Ties are a coin toss. Returns the event, or null if the twist doesn't apply.
  function runBalutVote(state, active, n) {
    const B = C.goldenBalut;
    const on = B && (state.settings.extras || []).indexOf(B.id) !== -1 &&
               B.finales.indexOf(state.settings.finale) !== -1;
    if (!on || state.balut || n !== B.atQueens || state.legacy) return null;
    const voters = state.queens.filter(function (q) { return q.status === 'eliminated'; });
    if (!voters.length) return null;
    const tally = {};
    active.forEach(function (q) { tally[q.id] = 0; });
    const votes = voters.map(function (v) {
      const pick = active[Math.floor(state.rng() * active.length)];
      tally[pick.id]++;
      return { voter: v.id, vote: pick.id };
    });
    const max = Math.max.apply(null, Object.keys(tally).map(function (k) { return tally[k]; }));
    const tied = Object.keys(tally).filter(function (k) { return tally[k] === max; });
    const winner = tied[Math.floor(state.rng() * tied.length)];
    state.balut = winner;
    state.balutEp = state.episode;
    return { type: 'balut', votes: votes, tally: tally, winner: winner, coinToss: tied.length > 1 ? tied : null };
  }

  function prepareRegular(state, active, ranked, n, shape, events) {
    const balutEv = runBalutVote(state, active, n);
    if (balutEv) events.push(balutEv);
    // Regular episode: decide the placements
    const tops = ranked.slice(0, shape.top);
    // Repeat winners: last week's winner is less likely to win again. She is
    // still in the tops, the win just goes to the next best top queen.
    if (state.lastWinner && tops.length > 1 && tops[0].id === state.lastWinner &&
        state.rng() >= C.repeatWinChance) {
      const first = tops[0]; tops[0] = tops[1]; tops[1] = first;
    }
    const bottoms = ranked.slice(n - shape.bottom);
    const safe = ranked.slice(shape.top, n - shape.bottom);
    let low = shape.bottom === 3 ? bottoms[0] : null;      // best of the bottom is called safe
    let btm2 = bottoms.filter(function (q) { return q !== low; });

    // Golden Balut: the holder can't be LOW or BTM. She is SAFE; the other two
    // bottom queens are the BTM2.
    let balutSaved = null;
    const holder = bottoms.find(function (q) { return q.id === state.balut; });
    if (holder) {
      balutSaved = holder.id;
      btm2 = bottoms.filter(function (q) { return q !== holder; });
      low = null;
    }

    // Lip sync for your life
    const ls = btm2.map(function (q) {
      return { q: q, s: roll(state, q, { lipSync: 1 }, C.lipSyncChaos) };
    }).sort(function (a, b) { return b.s - a.s; });
    let stay = ls[0].q, out = ls[1].q;

    // Unspoken rule: on her Nth BTM2 (the cap) a queen goes home even if she
    // wins the lip sync. If both are at the cap, the one with more BTM2s goes
    // home; if they are level, the lip sync decides.
    const capped = btm2.filter(function (q) { return q.lipSyncs + 1 >= state.btm2Cap; });
    let target = null;
    if (capped.length === 1) target = capped[0];
    else if (capped.length === 2 && btm2[0].lipSyncs !== btm2[1].lipSyncs) {
      target = btm2[0].lipSyncs > btm2[1].lipSyncs ? btm2[0] : btm2[1];
    }
    let forcedByCap = false;
    if (target && target !== out) {
      out = target;
      stay = btm2.find(function (q) { return q !== out; });
      forcedByCap = true;
    }
    // Double shantay / double sashay (regular lip syncs only)
    const canDoubleSashay = n - 2 >= state.finaleAt;
    let double = null;
    const dr = state.rng();
    if (dr < C.doubleShantayChance && !forcedByCap && capped.length === 0) double = 'shantay';
    else if (dr >= 1 - C.doubleSashayChance && canDoubleSashay) double = 'sashay';

    const song = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);

    return { kind: 'regular', double: double, canDoubleSashay: canDoubleSashay, events: events, active: active, n: n,
             tops: tops,           // [0] = winner, the rest HIGH
             safe: safe, low: low, btm2: btm2, bottoms: bottoms, balutSaved: balutSaved,
             stay: stay, out: out, forcedByCap: forcedByCap, song: song };
  }

  // The events that come after the runway (safe, critiques, results, lip sync,
  // elimination), built from a draft. Pure: records nothing. The episode screen
  // uses it to show a PREVIEW before the draft is committed (Riggory).
  function resultEvents(d) {
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    if (d.kind === 'groups') {
      if (!d.resolved) return [];
      const head = { type: 'girl-groups', mode: d.mode, names: d.groupNames, teams: d.groupIds.map(function (g) { return g.slice(); }),
                     winTeam: d.mode === 'teams' ? d.winIdx : null };
      if (d.mode === 'individual') return [head].concat(resultEvents(Object.assign({}, d, { kind: 'regular' })));
      const sg = d.song ? { id: d.song.id, title: d.song.title, artist: d.song.artist } : null;
      return [head,
        { type: 'results', teams: true, win: d.winner.id, high: ids(d.highs), safe: ids(d.safes || []), low: ids(d.lows), btm2: ids(d.btm2) },
        { type: 'lipsync', queens: ids(d.btm2), stay: d.stay.id, double: d.double || null,
          forcedByCap: d.double ? false : d.forcedByCap, song: sg },
        { type: 'elimination', double: d.double || null,
          queen: d.double === 'shantay' ? null : d.out.id,
          queens: d.double === 'shantay' ? [] : d.double === 'sashay' ? [d.out.id, d.stay.id] : [d.out.id] }];
    }
    if (d.kind === 'talent1' || d.kind === 'talent2') {
      const song = function (s) { return s ? { id: s.id, title: s.title, artist: s.artist } : null; };
      const evs = [
        { type: 'talent-results', part: d.talent.part, performing: d.talent.performing, raters: d.talent.raters,
          top2: ids(d.pair), critiqued: ids(d.safe), btm: d.btm.id, prevBtm: d.prev ? d.prev.id : null, run: ids(d.run) },
        { type: 'lipsync', kind: 'top2', queens: ids(d.pair), winner: d.winner.id, loser: d.loser.id,
          stay: d.winner.id, forcedByCap: false, song: song(d.winSong) }
      ];
      if (d.kind === 'talent2') {
        evs.push({ type: 'btm-lipsync', queens: ids(d.btm2), stay: d.stay.id, double: d.double || null,
                   forcedByCap: d.double ? false : d.forcedByCap, song: song(d.song) });
        evs.push({ type: 'elimination', double: d.double || null,
                   queen: d.double === 'shantay' ? null : d.out.id,
                   queens: d.double === 'shantay' ? [] : d.double === 'sashay' ? [d.out.id, d.stay.id] : [d.out.id] });
      }
      return evs;
    }
    if (d.kind === 'legacy') {
      return [
        { type: 'safe', queens: ids(d.safe) },
        { type: 'critiques', tops: ids(d.pair.concat(d.highs)), bottoms: ids((d.low ? [d.low] : []).concat(d.bottoms)) },
        { type: 'results', legacy: true, win: d.winner.id, high: ids(d.highs), low: d.low ? d.low.id : null, btm2: ids(d.bottoms), top2: ids(d.pair) },
        { type: 'lipsync', kind: 'top2', queens: ids(d.pair), winner: d.winner.id, loser: d.loser.id,
          stay: d.winner.id, forcedByCap: false,
          song: d.song ? { id: d.song.id, title: d.song.title, artist: d.song.artist } : null },
        { type: 'chop', winner: d.winner.id, bottoms: ids(d.bottoms), chopped: d.blocked ? null : d.chopped.id, blocked: !!d.blocked }
      ].concat(d.blocked ? [] : [
        { type: 'elimination', double: null, queen: d.chopped.id, queens: [d.chopped.id] }
      ]);
    }
    if (d.kind === 'premiere') {
      const others = d.tops.filter(function (q) { return q !== d.winner && q !== d.loser; });
      return [
        { type: 'safe', queens: ids(d.safe) },
        { type: 'critiques', tops: ids(d.tops), bottoms: [] },
        { type: 'results', win: null, high: ids(others), low: null, btm2: [],
          top2: ids(d.pair), premiere: true },
        // kind 'top2' = lip sync for the win (no one goes home). stay/winner = the winner.
        { type: 'lipsync', kind: 'top2', queens: ids(d.pair), winner: d.winner.id,
          loser: d.loser.id, stay: d.winner.id, forcedByCap: false,
          song: d.song ? { id: d.song.id, title: d.song.title, artist: d.song.artist } : null }
      ];
    }
    return [
      { type: 'safe', queens: ids(d.safe) },
      { type: 'critiques', tops: ids(d.tops), bottoms: ids(d.bottoms) },
      { type: 'results', win: d.tops[0].id, high: ids(d.tops.slice(1)),
        low: d.low ? d.low.id : null, btm2: ids(d.btm2), balutSaved: d.balutSaved || null },
      { type: 'lipsync', queens: ids(d.btm2), stay: d.stay.id, double: d.double || null,
        forcedByCap: d.double ? false : d.forcedByCap,
        song: d.song ? { id: d.song.id, title: d.song.title, artist: d.song.artist } : null },
      // queens = everyone sent home (none on a double shantay, two on a double sashay)
      { type: 'elimination', double: d.double || null,
        queen: d.double === 'shantay' ? null : d.out.id,
        queens: d.double === 'shantay' ? [] : d.double === 'sashay' ? [d.out.id, d.stay.id] : [d.out.id] }
    ];
  }

  function commitEpisode(state, d) {
    if (d.kind === 'talent1' || d.kind === 'talent2') return commitTalentShow(state, d);
    if (d.kind === 'groups' && d.mode === 'teams') {
      const idsG = function (list) { return list.map(function (q) { return q.id; }); };
      const placement = {};
      d.highs.forEach(function (q) { placement[q.id] = 'HIGH'; });
      (d.safes || []).forEach(function (q) { placement[q.id] = 'SAFE'; });
      d.lows.forEach(function (q) { placement[q.id] = 'LOW'; });
      d.btm2.forEach(function (q) { placement[q.id] = 'BTM2'; });
      placement[d.winner.id] = 'WIN';
      const events = d.events.concat(resultEvents(d));
      d.active.forEach(function (q) { q.placements.push(placement[q.id]); });
      d.winner.wins++;
      state.lastWinner = d.winner.id;
      d.btm2.forEach(function (q) { q.lipSyncs++; });
      const goingHome = d.double === 'shantay' ? [] : d.double === 'sashay' ? [d.out, d.stay] : [d.out];
      goingHome.forEach(function (q) {
        q.status = 'eliminated';
        q.eliminatedEp = state.episode;
        state.eliminated.push({ id: q.id, episode: state.episode });
      });
      const log = { episode: state.episode, queensLeft: d.n, double: d.double || null, appearing: idsG(d.active),
                    girlGroups: { mode: 'teams', teams: d.groupIds, names: d.groupNames, winTeam: d.winIdx }, events: events };
      state.episodes.push(log);
      state.episode++;
      if (activeQueens(state).length <= state.finaleAt) state.done = true;
      return log;
    }
    if (d.kind === 'legacy') {
      const idsL = function (list) { return list.map(function (q) { return q.id; }); };
      const placement = {};
      d.safe.forEach(function (q) { placement[q.id] = 'SAFE'; });
      d.highs.forEach(function (q) { placement[q.id] = 'HIGH'; });
      if (d.low) placement[d.low.id] = 'LOW';
      d.bottoms.forEach(function (q) { placement[q.id] = (d.bottoms.length === 3 && !d.blocked) ? 'BTM3' : 'BTM2'; });
      placement[d.winner.id] = 'WIN';
      placement[d.loser.id] = 'TOP2';
      const events = d.events.concat(resultEvents(d));

      d.active.forEach(function (q) { q.placements.push(placement[q.id]); });
      if (d.rigged) state.rigged = true;
      d.winner.wins++;
      state.lastWinner = d.winner.id;
      d.bottoms.forEach(function (q) { q.lipSyncs++; });      // a bottom appearance counts against her record
      if (!d.blocked) {
        d.chopped.status = 'eliminated';
        d.chopped.eliminatedEp = state.episode;
        state.eliminated.push({ id: d.chopped.id, episode: state.episode });
      }

      // Blocked elimination: both bottom queens are saved (shown as the pink double BTM2)
      const log = { episode: state.episode, queensLeft: d.n, double: d.blocked ? 'shantay' : null, legacy: true, blocked: !!d.blocked,
                    appearing: idsL(d.active), events: events };
      state.episodes.push(log);
      state.episode++;
      if (activeQueens(state).length <= state.finaleAt) state.done = true;
      return log;
    }
    if (d.kind === 'premiere') {
      const ids0 = function (list) { return list.map(function (q) { return q.id; }); };
      if (d.rigged) state.rigged = true;
      const placement = {};
      d.safe.forEach(function (q) { placement[q.id] = 'SAFE'; });
      d.tops.forEach(function (q) { placement[q.id] = 'HIGH'; });
      placement[d.winner.id] = 'WIN';
      placement[d.loser.id] = 'TOP2';
      const events = d.events.concat(resultEvents(d));

      // Records. Queens who weren't in this episode (the other half of a split
      // premiere) get null = a blank tile on the track record.
      d.everyone.forEach(function (q) { q.placements.push(placement[q.id] || null); });
      d.winner.wins++;
      state.lastWinner = d.winner.id;

      const log = { episode: state.episode, queensLeft: d.everyone.length, premiere: true,
                    appearing: ids0(d.active), events: events };
      state.episodes.push(log);
      state.episode++;
      if (activeQueens(state).length <= state.finaleAt) state.done = true;
      return log;
    }

    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    if (d.rigged) state.rigged = true;
    const placement = {};
    d.safe.forEach(function (q) { placement[q.id] = 'SAFE'; });
    d.tops.forEach(function (q, i) { placement[q.id] = i === 0 ? 'WIN' : 'HIGH'; });
    d.bottoms.forEach(function (q) { placement[q.id] = q === d.low ? 'LOW' : 'BTM2'; });
    if (d.balutSaved) placement[d.balutSaved] = 'SAFE-B';     // Golden Balut: SAFE with a gold ring
    const events = d.events.concat(resultEvents(d));

    // Update records
    d.active.forEach(function (q) { q.placements.push(placement[q.id]); });
    d.tops[0].wins++;
    state.lastWinner = d.tops[0].id;
    d.btm2.forEach(function (q) { q.lipSyncs++; });
    const goingHome = d.double === 'shantay' ? [] : d.double === 'sashay' ? [d.out, d.stay] : [d.out];
    goingHome.forEach(function (q) {
      q.status = 'eliminated';
      q.eliminatedEp = state.episode;
      state.eliminated.push({ id: q.id, episode: state.episode });
    });

    const log = { episode: state.episode, queensLeft: d.n, double: d.double || null,
                  appearing: ids(d.active), events: events };
    if (d.kind === 'groups') log.girlGroups = { mode: 'individual', teams: d.groupIds, names: d.groupNames, winTeam: null };
    state.episodes.push(log);
    state.episode++;
    if (activeQueens(state).length <= state.finaleAt) state.done = true;   // finale: see runFinale
    return log;
  }

  /* ---------- Riggory (user-altered results) ----------
     rigOptions(draft) -> who the user may pick in each slot:
       { win: [tops], low: [bottoms] (empty if no LOW this episode), out: [BTM2 queens],
         doubles: ['shantay', 'sashay'] (what 'double' may be set to) }
     applyRig(draft, edits) -> a NEW draft with the edits applied (the original
       is untouched, so Cancel = just keep using the original).
       edits (all optional):
         win: id of a top queen. She becomes WIN, the old winner drops to HIGH.
         low: id of a bottom queen. She is the one saved (LOW); the old LOW
              takes her place in the BTM2 (and her role in the lip sync).
         out: id of a BTM2 queen. She goes home, the other one stays.
     Rigged results ignore the hidden rules (BTM2 cap, repeat winners). Once
     committed they count like any other result. Regular and premiere episodes (finales come later). */
  function rigOptions(d) {
    if (!d) return null;
    if (d.kind === 'talent1' || d.kind === 'talent2') return null;     // Riggory for the talent show: not built yet
    if (d.kind === 'groups') return null;                              // Riggory for Girl Groups: not built yet
    if (d.kind === 'legacy') {
      const ids0 = function (list) { return list.map(function (q) { return q.id; }); };
      return { legacy: true, blocked: !!d.blocked,
               top2: ids0(d.pair.concat(d.highs)),         // pick 2 of these to lip sync (the rest are HIGH)
               win: ids0(d.pair),                          // who wins the lip sync
               pool: ids0(legacyPool(d)),                  // the queens the bottom is chosen from (3, or fewer = nothing to change)
               chop: ids0(d.bottoms) };                    // the lipsticks
    }
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    if (d.kind === 'premiere') return { top2: ids(d.tops), win: ids(d.pair) };
    return { win: ids(d.tops), low: d.low ? ids(d.bottoms) : [], out: ids(d.btm2),
             doubles: d.canDoubleSashay ? ['shantay', 'sashay'] : ['shantay'] };
  }

  // Premiere: top2 = [id, id] from the tops (they lip sync for the win);
  // win = id of one of the two (she gets WIN, the other TOP2).
  function applyPremiereRig(d, edits) {
    const r = Object.assign({}, d);
    const pick = function (list, id, slot) {
      const q = list.find(function (x) { return x.id === id; });
      if (!q) throw new Error('applyRig: "' + id + '" can\'t be chosen for ' + slot + ' here.');
      return q;
    };
    if (edits.top2) {
      if (!Array.isArray(edits.top2) || edits.top2.length !== 2 || edits.top2[0] === edits.top2[1]) {
        throw new Error('applyRig: top2 needs two different queens.');
      }
      const a = pick(d.tops, edits.top2[0], 'top2'), b = pick(d.tops, edits.top2[1], 'top2');
      r.pair = [a, b];
      // Keep the old winner if she is still in the pair, otherwise the first pick wins
      r.winner = r.pair.indexOf(d.winner) !== -1 ? d.winner : a;
      r.loser = r.pair.find(function (q) { return q !== r.winner; });
    }
    if (edits.win) {
      r.winner = pick(r.pair, edits.win, 'win');
      r.loser = r.pair.find(function (q) { return q !== r.winner; });
    }
    r.rigged = !!d.rigged || r.winner !== d.winner || r.loser !== d.loser;
    return r;
  }

  // Lip Sync Legacy: the 3 queens the bottom can be built from (low + bottoms, or
  // the bottoms plus the weakest safe queen when there is no LOW).
  function legacyPool(d) {
    const pool = (d.low ? [d.low] : []).concat(d.bottoms);
    if (!d.low && d.bottoms.length === 2 && d.safe.length) pool.push(d.safe[d.safe.length - 1]);
    return pool;
  }

  /* Lip Sync Legacy riggory. edits (all optional):
       top2: [id, id]       the two lip sync queens (from top2 options)
       win: id              winner of the lip sync (one of the pair)
       bottomMode: 'low' | 'nolow' | 'btm3'   with  low: id
            low   = id is the LOW (safe), the other two are BTM2
            nolow = id is SAFE (no LOW), the other two are BTM2
            btm3  = all three are BTM3, no LOW
       chop: id             the queen the winner chops (one of the bottoms) */
  function applyLegacyRig(d, edits) {
    const rankOf = function (q) { return d.ranked.indexOf(q); };
    const byRank = function (list) { return list.slice().sort(function (a, b) { return rankOf(a) - rankOf(b); }); };
    const find = function (list, id, what) {
      const q = list.find(function (x) { return x.id === id; });
      if (!q) throw new Error('applyRig: "' + id + '" can\'t be chosen for ' + what + ' here.');
      return q;
    };
    let pair = d.pair.slice(), highs = d.highs.slice(), low = d.low, bottoms = d.bottoms.slice(), safe = d.safe.slice();
    let winner = d.winner, loser = d.loser, chopped = d.chopped;

    if (edits.top2) {
      const poolTop = d.pair.concat(d.highs);
      if (edits.top2.length !== 2 || edits.top2[0] === edits.top2[1]) throw new Error('applyRig: pick two different queens.');
      const chosen = edits.top2.map(function (id) { return find(poolTop, id, 'top 2'); });
      pair = byRank(chosen);
      highs = byRank(poolTop.filter(function (q) { return chosen.indexOf(q) === -1; }));
    }
    if (pair.indexOf(winner) === -1 || pair.indexOf(loser) === -1) {
      winner = pair.indexOf(d.winner) !== -1 ? d.winner : (pair.indexOf(d.loser) !== -1 ? d.loser : pair[0]);
      loser = pair.find(function (q) { return q !== winner; });
    }
    if (edits.win) {
      winner = find(pair, edits.win, 'win');
      loser = pair.find(function (q) { return q !== winner; });
    }

    if (edits.bottomMode) {
      const pool = legacyPool(d);
      if (pool.length !== 3) throw new Error('applyRig: the bottom can\'t be changed here.');
      const rest = d.safe.filter(function (q) { return pool.indexOf(q) === -1; });
      if (edits.bottomMode === 'btm3') {
        bottoms = byRank(pool); low = null; safe = rest;
      } else {
        const picked = find(pool, edits.low, edits.bottomMode);
        bottoms = byRank(pool.filter(function (q) { return q !== picked; }));
        if (edits.bottomMode === 'low') { low = picked; safe = rest; }
        else { low = null; safe = byRank(rest.concat(picked)); }
      }
    }
    if (edits.chop) chopped = find(bottoms, edits.chop, 'the chop');
    else if (bottoms.indexOf(chopped) === -1) chopped = bottoms[bottoms.length - 1];     // the weakest

    const r = Object.assign({}, d, { pair: pair, highs: highs, low: low, bottoms: bottoms, safe: safe,
                                      winner: winner, loser: loser, chopped: chopped });
    const same = function (a, b) { return a.length === b.length && a.every(function (q, i) { return q === b[i]; }); };
    r.rigged = !!d.rigged || !same(pair, d.pair) || winner !== d.winner || low !== d.low ||
               !same(bottoms, d.bottoms) || chopped !== d.chopped;
    return r;
  }

  function applyRig(d, edits) {
    if (!d) throw new Error('applyRig: no draft.');
    edits = edits || {};
    if (d.kind === 'legacy') return applyLegacyRig(d, edits);
    if (d.kind === 'premiere') return applyPremiereRig(d, edits);
    const r = Object.assign({}, d, { tops: d.tops.slice(), btm2: d.btm2.slice() });
    const pick = function (list, id, slot) {
      const q = list.find(function (x) { return x.id === id; });
      if (!q) throw new Error('applyRig: "' + id + '" can\'t be chosen for ' + slot + ' here.');
      return q;
    };

    if (edits.win) {
      const q = pick(r.tops, edits.win, 'win');
      const i = r.tops.indexOf(q), old = r.tops[0];
      r.tops[0] = q; r.tops[i] = old;                       // old winner drops to HIGH
    }
    if (edits.low) {
      if (!r.low) throw new Error('applyRig: this episode has no LOW to change.');
      const q = pick(d.bottoms, edits.low, 'low'), old = r.low;
      if (q !== old) {
        r.btm2[r.btm2.indexOf(q)] = old;                    // old LOW joins the BTM2
        if (r.out === q) r.out = old; else if (r.stay === q) r.stay = old;   // and takes her lip sync role
        r.low = q;
        r.forcedByCap = false;
      }
    }
    if (edits.out) {
      const q = pick(r.btm2, edits.out, 'out');
      r.out = q;
      r.stay = r.btm2.find(function (x) { return x !== q; });
      r.forcedByCap = false;
    }

    // edits.double: 'shantay' (save both), 'sashay' (eliminate both) or null (normal)
    if ('double' in edits) {
      if (edits.double === 'sashay' && !d.canDoubleSashay) throw new Error('applyRig: a double sashay would leave too few queens.');
      r.double = edits.double || null;
      if (r.double) r.forcedByCap = false;
    }

    r.rigged = !!d.rigged || r.tops[0] !== d.tops[0] || r.low !== d.low || r.out !== d.out ||
               (r.double || null) !== (d.double || null);
    return r;
  }

  /* ---------- Girl Groups ----------
     applyGroups(state, draft, groupIds, mode) -> a NEW draft with the result.
       groupIds: [[ids], [ids]]   the two groups the user picked
       mode: 'teams' | 'individual' | null (null = keep the earlier pick, else random)
     Individual: the normal regular-episode result.
     Teams: each team scores the AVERAGE of its members' episode scores. The higher
     team wins: its best queen is WIN, the rest HIGH. On the losing team the two
     weakest are BTM2 and everyone else is LOW. */
  function applyGroups(state, d, groupIds, mode, names) {
    if (d.resolved && d.song) {            // re-applying: give the old song back
      const i = state.songHistory.lastIndexOf(d.song.id);
      if (i !== -1) state.songHistory.splice(i, 1);
    }
    const m = mode || d.mode || (state.rng() < 0.5 ? 'teams' : 'individual');
    const base = Object.assign({}, d, { groupIds: groupIds.map(function (g) { return g.slice(); }), mode: m, resolved: true, groupNames: names || d.groupNames || null });
    if (m === 'individual') {
      const reg = prepareRegular(state, d.active, d.ranked, d.n, d.shape, d.events);
      return Object.assign(base, reg, { kind: 'groups', mode: 'individual' });
    }
    const byId = function (id) { return d.active.find(function (q) { return q.id === id; }); };
    const teams = groupIds.map(function (g) {
      return g.map(byId).sort(function (a, b) { return d.total[b.id] - d.total[a.id]; });
    });
    const avg = function (t) { return t.reduce(function (sum, q) { return sum + d.total[q.id]; }, 0) / t.length; };
    const winIdx = avg(teams[0]) >= avg(teams[1]) ? 0 : 1;
    const win = teams[winIdx].slice(), lose = teams[1 - winIdx];
    if (state.lastWinner && win.length > 1 && win[0].id === state.lastWinner && state.rng() >= C.repeatWinChance) {
      const t = win[0]; win[0] = win[1]; win[1] = t;
    }
    const btm2 = lose.slice(-2);
    // Losing team of 5+: one LOW and the BTM2, everyone better is SAFE (declared first).
    // A team of 4 or fewer: everyone not in the BTM2 is LOW.
    const nSafe = lose.length >= 5 ? lose.length - 3 : 0;
    const safes = lose.slice(0, nSafe);
    const lows = lose.slice(nSafe, lose.length - 2);
    const dec = decideBtm2(state, btm2, d.n, C.doubleShantayChance, C.doubleSashayChance);
    const song = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);
    return Object.assign(base, { mode: 'teams', winIdx: winIdx, winTeam: win, loseTeam: lose, safes: safes, winner: win[0],
      highs: win.slice(1), lows: lows, btm2: btm2, stay: dec.stay, out: dec.out, forcedByCap: dec.forcedByCap,
      double: dec.double, canDoubleSashay: dec.canDoubleSashay, song: song });
  }

  function runEpisode(state) {
    const draft = prepareEpisode(state);
    return draft ? commitEpisode(state, draft) : null;
  }

  function scoreMap(obj) {
    const out = {};
    Object.keys(obj).forEach(function (id) { out[id] = round(obj[id]); });
    return out;
  }

  function runSeason(state) {
    while (!state.done) runEpisode(state);
    return state;
  }


  /* ---------- Lip Sync For The Crown ---------- */
  // 4 queens, 3 lip syncs: two random pairs, then the two winners for the
  // crown. Judged mostly on track record (see GRX_CONFIG.crownFinale).
  function runCrownFinale(state, entrants, guests) {
    const K = C.crownFinale;
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    const byId = function (id) { return entrants.find(function (q) { return q.id === id; }); };
    const songOf = function () {
      const s = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);
      return s ? { id: s.id, title: s.title, artist: s.artist } : null;
    };

    // A queen's season record (stats, wins and bottom 2s)
    const record = function (q) {
      const keys = Object.keys(q.stats);
      const avg = keys.reduce(function (s, k) { return s + q.stats[k]; }, 0) / keys.length;
      return avg + q.wins * K.winBonus - q.lipSyncs * K.btm2Penalty;
    };
    const score = function (q) {
      const sync = roll(state, q, { lipSync: 1 }, C.lipSyncChaos);
      return sync * K.lipSyncShare + (record(q) + gauss(state.rng) * K.recordChaos) * (1 - K.lipSyncShare);
    };
    const duel = function (a, b) {
      const winner = score(a) >= score(b) ? a : b;
      const loser = winner === a ? b : a;
      return { queens: [a.id, b.id], winner: winner.id, loser: loser.id, song: songOf() };
    };

    // Random pairs
    const order = entrants.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(state.rng() * (i + 1));
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    const m1 = duel(order[0], order[1]);
    const m2 = duel(order[2], order[3]);
    const final = duel(byId(m1.winner), byId(m2.winner));

    // Placings: winner 1st, loser of the final 2nd, the two first-round losers 3rd
    const semiLosers = [byId(m1.loser), byId(m2.loser)].sort(function (a, b) { return record(b) - record(a); });
    byId(final.winner).finalRank = 1;
    byId(final.loser).finalRank = 2;
    semiLosers.forEach(function (q) { q.finalRank = 3; q.lostRound1 = true; });
    entrants.forEach(function (q) { q.placements.push(q.finalRank === 1 ? 'WINNER' : 'RUNNER UP'); });

    const log = {
      finale: true,
      format: 'crown',
      entrants: ids(entrants),
      finalists: ids(entrants),
      cut: null,
      guests: guests,
      matches: [m1, m2, final],
      song: final.song,
      winner: final.winner,
      runnersUp: [final.loser].concat(ids(semiLosers))
    };
    state.winner = log.winner;
    state.finale = log;
    return log;
  }


  /* ---------- Finale awards (Miss Congeniality, Golden Boot) ----------
     Stores state.awards = { congeniality: id, goldenBoot: id } (only for the
     extras that are switched on). Eligible: everyone not in the finale. */
  function pickAwards(state) {
    const A = C.awards;
    const extras = (state.settings && state.settings.extras) || [];
    state.awards = {};
    if (!A) return;
    let pool = state.queens.filter(function (q) { return q.status !== 'active' && !q.finaleCut; });
    const pickRandom = function (list) { return list[Math.floor(state.rng() * list.length)]; };

    if (extras.indexOf(A.congeniality.id) !== -1 && pool.length) {
      const pts = A.congeniality.points;
      const record = function (q) { return q.placements.reduce(function (s, p) { return s + (pts[p] || 0); }, 0); };
      const winner = state.rng() < A.congeniality.randomChance
        ? pickRandom(pool)
        : pool.slice().sort(function (a, b) { return record(b) - record(a); })[0];
      state.awards.congeniality = winner.id;
      pool = pool.filter(function (q) { return q !== winner; });
    }

    if (extras.indexOf(A.goldenBoot.id) !== -1 && pool.length) {
      const look = function (q) { return q.stats.design + state.rng() * A.goldenBoot.lookRoll; };
      const scored = pool.map(function (q) { return { q: q, s: look(q) }; });
      state.awards.goldenBoot = scored.sort(function (a, b) { return a.s - b.s; })[0].q.id;
    }
  }


  /* ---------- The finale ---------- */
  // Runs once the regular episodes are done (state.done). Every finalist lip
  // syncs; the best total (see GRX_CONFIG.finale) is crowned, the rest are
  // runners-up. In a Top 4 finale one queen is cut first (weakest resume).
  // Returns a log (and stores it in state.finale):
  //   { finale: true, entrants: [ids of everyone left at the start],
  //     finalists: [ids who lip sync], cut: id or null,
  //     guests: [ids, in elimination order],
  //     song, winner: id, runnersUp: [ids, best first] }
  function runFinale(state) {
    if (state.finale) return state.finale;
    const log = runFinaleCore(state);
    if (log) pickAwards(state);
    return log;
  }

  function runFinaleCore(state) {
    if (state.finale) return state.finale;
    if (!state.done) return null;

    const F = C.finale;
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    const entrants = activeQueens(state);
    const guests = state.eliminated.map(function (e) { return e.id; });

    if (state.settings.finale === 'crown' && entrants.length === 4) {
      return runCrownFinale(state, entrants, guests);
    }

    const entries = entrants.map(function (q) {
      const statAvg = Object.keys(q.stats).reduce(function (s, k) { return s + q.stats[k]; }, 0) /
                      Object.keys(q.stats).length;
      const resume = statAvg + q.wins * F.winBonus - q.lipSyncs * F.btm2Penalty + gauss(state.rng) * C.chaos;
      return { q: q, resume: resume };
    });

    // Top 4 finale: the weakest resume is cut before the final lip sync
    const cuts = (C.finaleCuts && C.finaleCuts[state.settings.finale]) || 0;
    let cut = null;
    let contenders = entries;
    if (cuts > 0 && entries.length > 3) {
      cut = entries.filter(function (e) { return e.q.id !== state.balut; })
                   .sort(function (a, b) { return a.resume - b.resume; })[0].q;
      contenders = entries.filter(function (e) { return e.q !== cut; });
    }
    const finalists = contenders.map(function (e) { return e.q; });

    // Winner: the best track record wins with F.bestRecordChance, the rest of
    // the chance is shared by the others (better records first).
    const avgStat = function (q) {
      const k = Object.keys(q.stats);
      return k.reduce(function (s, key) { return s + q.stats[key]; }, 0) / k.length;
    };
    const trackScore = function (q) {
      return q.wins * F.trackWinWeight - q.lipSyncs * F.trackBtm2Penalty + avgStat(q) * 0.01;
    };
    const byRecord = contenders.map(function (e) { return e.q; })
      .sort(function (a, b) { return trackScore(b) - trackScore(a); });
    const kN = byRecord.length;
    const share = (1 - F.bestRecordChance) / ((kN * (kN - 1)) / 2 || 1);
    let pickRoll = state.rng();
    let winIdx = kN - 1;
    for (let i = 0; i < kN; i++) {
      pickRoll -= i === 0 ? F.bestRecordChance : share * (kN - i);
      if (pickRoll < 0) { winIdx = i; break; }
    }
    const order = [byRecord[winIdx]].concat(byRecord.filter(function (q, i) { return i !== winIdx; }));
    const scored = order.map(function (q) { return { q: q }; });

    const song = pickFresh(state, typeof LIPSYNC_SONGS !== 'undefined' ? LIPSYNC_SONGS : [], state.songHistory);

    scored.forEach(function (item, i) {
      item.q.finalRank = i + 1;
      item.q.placements.push(i === 0 ? 'WINNER' : 'RUNNER UP');
    });

    // The cut queen is out, with a finale-only ELIM (not added to the guests)
    if (cut) {
      cut.status = 'eliminated';
      cut.eliminatedEp = state.episodes.length + 1;
      cut.finaleCut = true;
      cut.finalRank = entrants.length;
    }

    const log = {
      finale: true,
      entrants: ids(entrants),
      finalists: ids(finalists),
      cut: cut ? cut.id : null,
      guests: guests,
      song: song ? { id: song.id, title: song.title, artist: song.artist } : null,
      winner: scored[0].q.id,
      runnersUp: ids(scored.slice(1).map(function (s) { return s.q; }))
    };
    state.winner = log.winner;
    state.finale = log;
    return log;
  }



  /* ---------- Riggory for finales (Top 3, Top 4 and Lip Sync For The Crown) ----------
     finaleRigOptions(state) -> { cut: [ids] (empty if no cut), win: [ids] } or null
     applyFinaleRig(state, { cut: id, win: id })
       cut: (Top 4 only) the queen sent home before the final lip sync. The old
            cut queen re-enters as a finalist.
       win: the winner. Everyone else keeps their order as runners-up.
     The finale is already recorded when this runs, so it undoes the old
     result and records the new one. */
  function finaleRigOptions(state) {
    const f = state.finale;
    if (!f) return null;
    if (f.format === 'crown') {
      return { cut: [], ls1: f.matches[0].queens.slice(), ls2: f.matches[1].queens.slice(),
               win: f.matches[2].queens.slice() };
    }
    return { cut: f.cut ? f.entrants.filter(function (id) { return id !== state.balut; }) : [], win: f.finalists.slice() };
  }

  // Lip Sync For The Crown: edits = { ls1: id, ls2: id, win: id }
  //   ls1 / ls2: who wins the first / second lip sync (goes through)
  //   win: who wins the final lip sync (one of the two who went through)
  function applyCrownRig(state, edits) {
    const f = state.finale;
    const K = C.crownFinale;
    const byId = function (id) { return state.queens.find(function (q) { return q.id === id; }); };
    const ids = function (list) { return list.map(function (q) { return q.id; }); };
    const record = function (q) {
      const keys = Object.keys(q.stats);
      const avg = keys.reduce(function (s, k) { return s + q.stats[k]; }, 0) / keys.length;
      return avg + q.wins * K.winBonus - q.lipSyncs * K.btm2Penalty;
    };
    const m1 = f.matches[0], m2 = f.matches[1], fin = f.matches[2];
    const before = [m1.winner, m2.winner, fin.winner].join();
    const finalWonFrom = fin.winner === m1.winner ? m1 : m2;     // the match the old champion came through

    function setWinner(m, id, slot) {
      if (m.queens.indexOf(id) === -1) throw new Error('applyFinaleRig: "' + id + '" isn\'t in ' + slot + '.');
      m.winner = id;
      m.loser = m.queens.find(function (x) { return x !== id; });
    }
    if (edits.ls1) setWinner(m1, edits.ls1, 'lip sync one');
    if (edits.ls2) setWinner(m2, edits.ls2, 'lip sync two');

    // The final is between the two who went through. Keep the old champion if
    // she is still in it, otherwise whoever replaced her.
    const oldChamp = fin.winner;
    fin.queens = [m1.winner, m2.winner];
    fin.winner = fin.queens.indexOf(oldChamp) !== -1 ? oldChamp : finalWonFrom.winner;
    if (edits.win) {
      if (fin.queens.indexOf(edits.win) === -1) throw new Error('applyFinaleRig: "' + edits.win + '" isn\'t in the final.');
      fin.winner = edits.win;
    }
    fin.loser = fin.queens.find(function (x) { return x !== fin.winner; });

    // Undo the old result, record the new one
    f.entrants.forEach(function (id) {
      const q = byId(id);
      q.placements.pop();
      q.finalRank = null;
      q.lostRound1 = false;
    });
    const semiLosers = [byId(m1.loser), byId(m2.loser)].sort(function (a, b) { return record(b) - record(a); });
    byId(fin.winner).finalRank = 1;
    byId(fin.loser).finalRank = 2;
    semiLosers.forEach(function (q) { q.finalRank = 3; q.lostRound1 = true; });
    f.entrants.forEach(function (id) {
      const q = byId(id);
      q.placements.push(q.finalRank === 1 ? 'WINNER' : 'RUNNER UP');
    });

    f.winner = fin.winner;
    f.runnersUp = [fin.loser].concat(ids(semiLosers));
    state.winner = fin.winner;
    if ([m1.winner, m2.winner, fin.winner].join() !== before) { state.rigged = true; f.rigged = true; }
    return f;
  }

  function applyFinaleRig(state, edits) {
    const f = state.finale;
    if (!f) throw new Error('applyFinaleRig: nothing to rig here.');
    if (f.format === 'crown') return applyCrownRig(state, edits || {});
    edits = edits || {};
    const byId = function (id) { return state.queens.find(function (q) { return q.id === id; }); };
    const oldCut = f.cut, oldWinner = f.winner;

    let cut = oldCut;
    if (edits.cut) {
      if (!oldCut || f.entrants.indexOf(edits.cut) === -1) throw new Error('applyFinaleRig: "' + edits.cut + '" can\'t be cut here.');
      cut = edits.cut;
    }
    const finalists = f.entrants.filter(function (id) { return id !== cut; });

    // Finishing order: the old order, anyone new (the re-entering queen) at the end
    let order = [f.winner].concat(f.runnersUp).filter(function (id) { return finalists.indexOf(id) !== -1; });
    finalists.forEach(function (id) { if (order.indexOf(id) === -1) order.push(id); });
    if (edits.win) {
      if (order.indexOf(edits.win) === -1) throw new Error('applyFinaleRig: "' + edits.win + '" isn\'t a finalist.');
      order = [edits.win].concat(order.filter(function (id) { return id !== edits.win; }));
    }

    // Undo the old result
    f.finalists.forEach(function (id) { byId(id).placements.pop(); });
    if (oldCut) {
      const q = byId(oldCut);
      q.status = 'active'; q.eliminatedEp = null; q.finaleCut = false;
    }
    f.entrants.forEach(function (id) { byId(id).finalRank = null; });

    // Record the new one
    order.forEach(function (id, i) {
      const q = byId(id);
      q.finalRank = i + 1;
      q.placements.push(i === 0 ? 'WINNER' : 'RUNNER UP');
    });
    if (cut) {
      const q = byId(cut);
      q.status = 'eliminated'; q.eliminatedEp = state.episodes.length + 1;
      q.finaleCut = true; q.finalRank = f.entrants.length;
    }

    f.cut = cut;
    f.finalists = finalists;
    f.winner = order[0];
    f.runnersUp = order.slice(1);
    state.winner = order[0];
    if (cut !== oldCut || order[0] !== oldWinner) { state.rigged = true; f.rigged = true; }
    return f;
  }

  /* ---------- Testing: run many seasons ---------- */
  // Returns one row per queen, best "final 3" rate first.
  function simulate(count, queens, settings) {
    const rows = {};
    queens.forEach(function (q) {
      const avg = Object.keys(q.stats).reduce(function (s, k) { return s + q.stats[k]; }, 0) / 5;
      rows[q.id] = { name: q.name, avgStat: round(avg), final3: 0, wins: 0, lipSyncs: 0, avgOutEp: 0, outCount: 0 };
    });

    for (let i = 0; i < count; i++) {
      const s = runSeason(newSeason(queens, settings));
      s.queens.forEach(function (q) {
        const r = rows[q.id];
        if (q.status === 'active') r.final3++;
        r.wins += q.wins;
        r.lipSyncs += q.lipSyncs;
        if (q.eliminatedEp) { r.avgOutEp += q.eliminatedEp; r.outCount++; }
      });
    }

    const table = Object.keys(rows).map(function (id) {
      const r = rows[id];
      return { name: r.name, avgStat: r.avgStat,
               final3Pct: round(r.final3 / count * 100),
               winsPerSeason: round(r.wins / count),
               lipSyncsPerSeason: round(r.lipSyncs / count),
               avgOutEp: r.outCount ? round(r.avgOutEp / r.outCount) : null };
    });
    return table.sort(function (a, b) { return b.final3Pct - a.final3Pct; });
  }

  return { applyGroups: applyGroups, newSeason: newSeason, prepareEpisode: prepareEpisode, commitEpisode: commitEpisode, applyRig: applyRig, resultEvents: resultEvents, rigOptions: rigOptions, runEpisode: runEpisode, runSeason: runSeason, runFinale: runFinale, applyFinaleRig: applyFinaleRig, finaleRigOptions: finaleRigOptions,
           simulate: simulate, getEpisodeShape: getEpisodeShape };

})();
