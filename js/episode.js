/* ==========================================================================
   GreenRoom Simulator - js/episode.js
   The Episode screen. GRX simulates a whole episode instantly and returns an
   event list; this file turns that list into numbered SCENES and plays one
   scene per screen (press Continue). Animations are in css/episode.css.

   Sections:
     1. Elements and state
     2. Building scenes from an episode log
     3. Drawing a scene
     4. Developer panel (switch off in js/dev.js)
     5. Buttons and start-up
   Needs grx-config.js, grx-engine.js, queens.js, dev.js, track-record.js, setup.js, cast.js.

   A scene looks like:
     { id, kicker, title, text, big, together, cats, track,  all optional
       groups: [ { label, big, vs, text, items: [ { id, tag, tone, fx } ] } ] }
     group.text appears after that group's queens have been revealed.
     tone: 'safe' | 'high' | 'win' | 'low' | 'btm' | 'elim'  (tag colour)
     fx:   'winner' | 'glow' | 'out' | 'crown' | 'cut'                         (card effect)
   ========================================================================== */

'use strict';

const Episode = (function () {

  /* ---------- 1. Elements and state ---------- */
  const stageBox   = document.getElementById('episode-stage');
  const nextBtn    = document.getElementById('ep-next');
  const episodeTag = document.getElementById('episode-label');

  const STEP = 0.35;        // seconds between queens appearing one by one

  // What the judges say about each performance band (ids from grx-config.js)
  const BAND_TEXT = {
    slayed: 'Slayed the challenge!',
    good:   'Had a good performance!',
    okay:   'Had an okay performance.',
    bad:    'Had a bad performance.',
    flop:   'Flopped The Challenge...'
  };
  function C_BANDS() { return GRX_CONFIG.performanceBands.map(function (b) { return b.id; }); }

  let season = null;
  let scenes = [];          // scenes of the episode being shown
  let sceneIndex = 0;       // how many scenes of this episode have been shown
  let currentLog = null;    // the episode log being played (for the dev panel)
  let devPanel = null;
  let curBalut = null;      // id of the Golden Balut holder to badge on cards in the scene being drawn

  // Riggory (only when the "User Riggory" extra is switched on in Setup)
  let rigOn = false;        // is riggory on for this season?
  let draft = null;         // the episode being shown, simulated but NOT recorded yet
  let shownId = null;       // id of the scene on screen
  let rigBtn = null;        // the small "Choose Outcome" button

  function queenData(id) { return QUEENS.find(function (q) { return q.id === id; }); }
  function name(id) { return queenData(id).name; }
  function names(ids) { return ids.map(name).join(', '); }
  function item(id, tag, tone, fx) { return { id: id, tag: tag, tone: tone, fx: fx }; }
  // Shuffle a list of queen ids for display (critiques, runway) so the order never
  // gives away who won or who is in the bottom. The shuffle is remembered on the
  // log, so going back to a screen shows the same order.
  function mix(log, key, list) {
    const sig = list.slice().sort().join('|');
    const slot = '_mix_' + key;
    if (!log[slot] || log[slot].sig !== sig) {
      const copy = list.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = copy[i]; copy[i] = copy[j]; copy[j] = t;
      }
      log[slot] = { sig: sig, order: copy };
    }
    return log[slot].order;
  }

  function plain(ids) { return ids.map(function (id) { return item(id); }); }


  /* ---------- 2. Building scenes ---------- */
  // Premiere episodes (top 2 / split): nobody is eliminated. The top 2 queens
  // lip sync for the win instead. GRX marks these logs with log.premiere.
  function buildPremiereScenes(log, ev) {
    const out = [];
    const appearing = log.appearing;
    const isSplit = season.premiere.id === 'split';
    const r = ev.results;
    const winner = ev.lipsync.winner;
    const loser = ev.lipsync.loser;

    if (ev.entrance) {
      const second = isSplit && log.episode === 2;
      out.push({ id: 'entrance', title: 'Welcome to the Werk Room',
                 text: !isSplit ? 'The queens enter one by one.'
                                : (second ? 'The second group of queens enters.'
                                          : 'The first group of queens enters.'),
                 groups: [{ items: plain(ev.entrance.queens) }] });
    }

    out.push({ id: 'challenge', title: 'This week\u2019s maxi challenge', big: ev.challenge.name });
    const cats = [];
    C_BANDS().forEach(function (id) {
      if (ev.challenge.bands[id].length) cats.push({ ids: ev.challenge.bands[id], text: BAND_TEXT[id] });
    });
    out.push({ id: 'challenge-perform', kicker: 'The main challenge', title: ev.challenge.name, cats: cats });

    out.push({ id: 'runway', kicker: 'The runway',
               title: ev.runway.theme ? ev.runway.theme.name : 'The runway',
               text: 'The queens walk the runway.',
               groups: [{ items: plain(appearing) }] });

    if (ev.safe.queens.length) {
      out.push({ id: 'safe', title: 'Safe',
                 text: 'These queens are safe and head to Untucked.',
                 groups: [{ items: ev.safe.queens.map(function (id) { return item(id, 'SAFE', 'safe'); }) }] });
    }

    // The tops (no bottoms in a premiere)
    out.push({ id: 'critiques', title: 'The critiques',
               text: 'The judges give their critiques.',
               groups: [{ label: 'Tops', items: plain(mix(log, 'tops', ev.critiques.tops)) }] });

    // The other tops are safe; the top 2 are named
    const topGroups = [];
    if (r.high.length) {
      topGroups.push({ size: 'compact',
                       items: r.high.map(function (id) { return item(id, 'HIGH', 'high'); }),
                       text: 'Excellent work this week, you are safe.' });
    }
    topGroups.push({ size: 'mid',
                     items: r.top2.map(function (id) { return item(id, 'TOP 2', 'top2'); }),
                     text: names(r.top2) + ', you are the top two of the week.' });
    out.push({ id: 'top2', kicker: 'The top queens', together: true, groups: topGroups });

    const song = ev.lipsync.song;
    out.push({ id: 'lipsync', title: 'Lip sync for the win',
               text: song ? '\u266A ' + song.title + ' \u2013 ' + song.artist + ' \u266A' : '',
               groups: [{ big: true, vs: true, items: ev.lipsync.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });

    out.push({ id: 'winner', kicker: 'The winner of the lip sync', together: true,
               groups: [{ size: 'mid', items: [item(winner, 'WIN', 'win', 'winner')],
                          text: name(winner) + ', condragulations, you are the winner of this week\u2019s challenge!!' },
                        { size: 'compact', items: [item(loser, 'TOP 2', 'top2')],
                          text: name(loser) + ', you were fierce tonight. You are safe.' }] });

    out.push({ id: 'no-elimination', title: 'No one goes home tonight',
               text: isSplit && log.episode === 1
                     ? 'The other half of the cast arrives next week.'
                     : 'Everyone stays for another week.' });

    out.push({ id: 'track', title: 'Track record', track: true });
    return out;
  }

  // Talent Show (two parts). Part 1: top 2 lip sync for the win, one BTM1 is
  // safe for now. Part 2: same, then the two BTM queens lip sync for their lives.
  function buildTalentScenes(log, ev) {
    const out = [];
    const t = ev['talent-results'];
    const part = t.part;
    const performing = t.performing, raters = t.raters;
    const winner = ev.lipsync.winner, loser = ev.lipsync.loser;

    // Talent Show premiere: the queens enter first
    if (ev.entrance) {
      out.push({ id: 'entrance', title: 'Welcome to the Werk Room',
                 text: 'The queens enter one by one.',
                 groups: [{ items: plain(ev.entrance.queens) }] });
    }

    out.push({ id: 'challenge', title: 'This week\u2019s maxi challenge', big: 'Talent Show',
               text: part === 1 ? 'This is a two part challenge! Half of the queens perform this week, and the other half perform next week.'
                                : 'Part two of the Talent Show! The second group performs tonight.',
               groups: part === 1
                 ? [{ label: 'Week one', size: 'compact', items: plain(performing) },
                    { label: 'Week two', size: 'compact', items: plain(raters) }]
                 : [{ label: 'Performing tonight', size: 'compact', items: plain(performing) }] });

    const cats = [];
    C_BANDS().forEach(function (id) {
      if (ev.challenge.bands[id].length) cats.push({ ids: ev.challenge.bands[id], text: BAND_TEXT[id] });
    });
    out.push({ id: 'challenge-perform', kicker: part === 1 ? 'Talent Show: week one' : 'Talent Show: week two',
               title: 'Talent Show', cats: cats });

    out.push({ id: 'rate', kicker: 'It\u2019s time for', title: 'Rate A Queen',
               text: 'The queens who are not performing rate tonight\u2019s performers.',
               groups: [{ label: 'Rating', size: 'compact', items: plain(raters) }] });

    out.push({ id: 'runway', kicker: 'The runway',
               title: ev.runway.theme ? ev.runway.theme.name : 'The runway',
               text: 'The performing queens walk the runway.',
               groups: [{ items: plain(performing) }] });

    if (t.critiqued.length) {
      out.push({ id: 'safe', title: 'Safe',
                 text: 'These queens are safe.',
                 groups: [{ items: t.critiqued.map(function (id) { return item(id, 'SAFE', 'safe'); }) }] });
    }

    out.push({ id: 'top2', kicker: 'The top queens', together: true,
               groups: [{ size: 'mid', items: t.top2.map(function (id) { return item(id, 'TOP 2', 'top2'); }),
                          text: names(t.top2) + ', you are the top two of the week.' }] });

    // The bottom queen is named before the top 2 lip sync
    if (part === 1) {
      out.push({ id: 'btm1', kicker: 'The bottom queen', together: true,
                 groups: [{ size: 'mid', items: [item(t.btm, 'BTM1', 'btm')],
                            text: name(t.btm) + ', you are safe this week. But next week, you will lip sync for your life against next week\u2019s bottom queen.' }] });
    } else {
      out.push({ id: 'bottom', kicker: 'The bottom queens', together: true,
                 groups: [{ size: 'mid', items: [t.btm, t.prevBtm].map(function (id) { return item(id, 'BTM2', 'btm'); }),
                            text: name(t.btm) + ', you are this week\u2019s bottom queen, and you will be lip syncing for your life against last week\u2019s bottom queen, ' + name(t.prevBtm) + '.' }] });
    }

    const song = ev.lipsync.song;
    out.push({ id: 'lipsync', title: 'Lip sync for the win',
               text: song ? '\u266A ' + song.title + ' \u2013 ' + song.artist + ' \u266A' : '',
               groups: [{ big: true, vs: true, items: ev.lipsync.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });

    out.push({ id: 'winner', kicker: 'The winner of the lip sync', together: true,
               groups: [{ size: 'mid', items: [item(winner, 'WIN', 'win', 'winner')],
                          text: name(winner) + ', condragulations, you are the winner of this week\u2019s challenge!!' },
                        { size: 'compact', items: [item(loser, 'TOP 2', 'top2')],
                          text: name(loser) + ', you were fierce tonight. You are safe.' }] });

    if (part === 2) {
      const bl = ev['btm-lipsync'];
      const bsong = bl.song;
      out.push({ id: 'lipsync-life', title: 'Lip sync for your life',
                 text: bsong ? '\u266A ' + bsong.title + ' \u2013 ' + bsong.artist + ' \u266A' : '',
                 groups: [{ big: true, vs: true, items: bl.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });
      if (bl.double === 'shantay') {
        out.push({ id: 'shantay', title: 'Double shantay',
                   text: bl.queens.map(name).join(' and ') + ', shantay, you both stay.',
                   groups: [{ big: true, items: bl.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });
      } else if (bl.double === 'sashay') {
        out.push({ id: 'double-sashay', title: 'Double sashay',
                   text: ev.elimination.queens.map(name).join(' and ') + ', sashay away.',
                   groups: [{ big: true, items: ev.elimination.queens.map(function (id) { return item(id, 'ELIMINATED', 'elim', 'out'); }) }] });
      } else {
        out.push({ id: 'shantay', title: 'Shantay, you stay',
                   text: name(bl.stay) + ', shantay, you stay.',
                   groups: [{ big: true, items: [item(bl.stay, null, null, 'glow')] }] });
        out.push({ id: 'sashay', title: 'Sashay away',
                   text: name(ev.elimination.queen) + ', sashay away.',
                   groups: [{ big: true, items: [item(ev.elimination.queen, 'ELIMINATED', 'elim', 'out')] }] });
      }
    }

    out.push({ id: 'track', title: 'Track record', track: true,
               text: part === 1 ? 'No one goes home tonight. The other half of the cast performs next week.' : '' });
    return out;
  }

  // Lip Sync Legacy: the top 2 lip sync for the win, and the winner chops one
  // of the bottom queens (nobody else lip syncs).
  function buildLegacyScenes(log, ev) {
    const out = [];
    const everyone = mix(log, 'runway', ev.safe.queens.concat(ev.critiques.tops, ev.critiques.bottoms));
    const r = ev.results, ch = ev.chop;
    const winner = ev.lipsync.winner, loser = ev.lipsync.loser;

    if (ev.entrance) {
      out.push({ id: 'entrance', title: 'Welcome to the Werk Room',
                 text: 'The queens enter one by one.',
                 groups: [{ items: plain(ev.entrance.queens) }] });
    }

    out.push({ id: 'challenge', title: 'This week\u2019s maxi challenge', big: ev.challenge.name });
    const cats = [];
    C_BANDS().forEach(function (id) {
      if (ev.challenge.bands[id].length) cats.push({ ids: ev.challenge.bands[id], text: BAND_TEXT[id] });
    });
    out.push({ id: 'challenge-perform', kicker: 'The main challenge', title: ev.challenge.name, cats: cats });

    out.push({ id: 'runway', kicker: 'The runway',
               title: ev.runway.theme ? ev.runway.theme.name : 'The runway',
               text: 'The queens walk the runway.',
               groups: [{ items: plain(everyone) }] });

    if (ev.safe.queens.length) {
      out.push({ id: 'safe', title: 'Safe',
                 text: 'These queens are safe and head to Untucked.',
                 groups: [{ items: ev.safe.queens.map(function (id) { return item(id, 'SAFE', 'safe'); }) }] });
    }

    out.push({ id: 'critiques', title: 'The critiques',
               text: 'The judges give their critiques.',
               groups: [{ label: 'Tops', items: plain(mix(log, 'tops', ev.critiques.tops)) },
                        { label: 'Bottoms', items: plain(mix(log, 'bottoms', ev.critiques.bottoms)) }] });

    const legacyTop = [];
    if (r.high.length) {
      legacyTop.push({ size: 'compact',
                       items: r.high.map(function (id) { return item(id, 'HIGH', 'high'); }),
                       text: 'Excellent work this week, you are safe.' });
    }
    legacyTop.push({ size: 'mid', items: r.top2.map(function (id) { return item(id, 'TOP 2', 'top2'); }),
                     text: r.top2.map(name).join(' and ') + ', you are the top two of the week. You will lip sync for your legacy!' });
    out.push({ id: 'top', kicker: 'The top queens', together: true, groups: legacyTop });

    const legacyBtm = [];
    if (r.low) {
      legacyBtm.push({ size: 'mid', items: [item(r.low, 'LOW', 'low')], text: name(r.low) + ', you are... safe.' });
    }
    legacyBtm.push({ size: 'compact',
                     items: r.btm2.map(function (id) { return item(id, 'BTM' + r.btm2.length, 'btm'); }),
                     text: r.btm2.map(name).join(', ') + ', I\u2019m sorry my dear, but you are up for elimination. ' +
                           'The winner of the lip sync will decide who goes home.' });
    out.push({ id: 'bottom', kicker: 'The bottom queens', together: true, groups: legacyBtm });

    const song = ev.lipsync.song;
    out.push({ id: 'lipsync', title: 'Lip sync for your legacy',
               text: song ? '\u266A ' + song.title + ' \u2013 ' + song.artist + ' \u266A' : '',
               groups: [{ big: true, vs: true, items: ev.lipsync.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });

    out.push({ id: 'winner', kicker: 'The winner of the lip sync', together: true,
               groups: [{ size: 'mid', items: [item(winner, 'WIN', 'win', 'winner')],
                          text: name(winner) + ', condragulations, you are the winner of this week\u2019s challenge!! ' +
                                'You have the power to chop one of the bottom queens.' },
                        { size: 'compact', items: [item(loser, 'TOP 2', 'top2')],
                          text: name(loser) + ', you were fierce tonight. You are safe.' }] });

    // The chop: the winner on top, the bottoms below. Continue, and a lipstick
    // with the chopped queen's name slides out from under the winner's card.
    out.push({ id: 'chop', title: 'The chop',
               text: name(winner) + ', who do you want to give the chop?',
               chop: { winner: winner, bottoms: ch.bottoms } });

    if (ch.blocked) {
      // Non Elimination Premiere: the host stops the winner before she names anyone
      // One screen: WAIT..., then after a pause the line and the pink BTM2 tags appear
      out.push({ id: 'block', title: 'WAIT...',
                 pause: 'No one is going home tonight!!',
                 groups: [{ big: true, items: ch.bottoms.map(function (id) { return item(id, 'BTM2', 'dbtm', 'glow'); }) }] });
      out.push({ id: 'track', title: 'Track record', track: true });
      return out;
    }

    out.push({ id: 'chop-reveal', title: 'The chop',
               chop: { winner: winner, bottoms: ch.bottoms, reveal: ch.chopped } });

    out.push({ id: 'sashay', title: 'Sashay away',
               text: name(ch.chopped) + ', sashay away.',
               groups: [{ big: true, items: [item(ch.chopped, 'ELIMINATED', 'elim', 'out')] }] });

    out.push({ id: 'track', title: 'Track record', track: true });
    return out;
  }

  // Golden Balut: twist announcement, the Drag Council votes (a banner on each
  // returning queen says who she voted for), a coin toss if tied, then the reveal.
  function balutScenes(out, ev) {
    const b = ev.balut;
    out.push({ id: 'twist', kicker: 'Ladies, ladies, ladies...', title: 'Now it\u2019s time for a twist',
               big: 'The Golden Balut',
               text: 'One queen is about to be guaranteed a place in the grand finale.' });
    out.push({ id: 'council', title: 'The Drag Council',
               text: 'The eliminated queens return to vote for who earns the Golden Balut.',
               groups: [{ size: 'compact', items: b.votes.map(function (v) {
                 const it = item(v.voter);
                 it.banner = 'VOTED ' + name(v.vote).toUpperCase();
                 return it;
               }) }] });
    if (b.coinToss) {
      out.push({ id: 'cointoss', kicker: 'The votes are tied', title: 'Coin toss',
                 coin: { tied: b.coinToss, winner: b.winner } });
    }
    out.push({ id: 'balut', kicker: 'The Golden Balut',
               text: b.coinToss ? 'The coin has decided.' : 'The Drag Council has spoken.',
               groups: [{ size: 'mid', items: [item(b.winner, 'GOLDEN BALUT', 'win', 'winner')],
                          text: name(b.winner) + ', you hold the Golden Balut. You are guaranteed a place in the grand finale!' }] });
  }

  function regularTopsBottoms(out, log, ev) {
    if (ev.balut) balutScenes(out, ev);
    if (ev.safe.queens.length) {
      out.push({ id: 'safe', title: 'Safe',
                 text: 'These queens are safe and head to Untucked.',
                 groups: [{ items: ev.safe.queens.map(function (id) { return item(id, 'SAFE', 'safe'); }) }] });
    }

    out.push({ id: 'critiques', title: 'The critiques',
               text: 'The judges give their critiques.',
               groups: [{ label: 'Tops', items: plain(mix(log, 'tops', ev.critiques.tops)) },
                        { label: 'Bottoms', items: plain(mix(log, 'bottoms', ev.critiques.bottoms)) }] });

    // Top results: winner on top, highs underneath
    const r = ev.results;
    const topGroups = [{
      size: 'mid',
      items: [item(r.win, 'WIN', 'win', 'winner')],
      text: name(r.win) + ', condragulations you are the winner of this week\u2019s challenge!!'
    }];
    if (r.high.length) {
      topGroups.push({
        size: 'compact',
        items: r.high.map(function (id) { return item(id, 'HIGH', 'high'); }),
        text: 'Excellent work this week, you are safe.'
      });
    }
    out.push({ id: 'top', kicker: 'The top queens', together: true, groups: topGroups });

    // Bottom results: the safe LOW queen on top, the bottom 2 underneath
    const btmGroups = [];
    if (r.balutSaved) {
      btmGroups.push({
        size: 'mid',
        items: [item(r.balutSaved, 'SAFE', 'safe')],
        text: name(r.balutSaved) + ', the Golden Balut keeps you safe.'
      });
    }
    if (r.low) {
      btmGroups.push({
        size: 'mid',
        items: [item(r.low, 'LOW', 'low')],
        text: name(r.low) + ', you are... safe.'
      });
    }
    btmGroups.push({
      size: 'compact',
      items: r.btm2.map(function (id) { return item(id, 'BTM2', 'btm'); }),
      text: r.btm2.map(name).join(', ') + ', I\u2019m sorry my dear, but you are up for elimination.'
    });
    out.push({ id: 'bottom', kicker: 'The bottom queens', together: true, groups: btmGroups });

  }

  function lipsyncTail(out, ev) {
    const song = ev.lipsync.song;
    out.push({ id: 'lipsync', title: 'Lip sync for your life',
               text: song ? '\u266A ' + song.title + ' \u2013 ' + song.artist + ' \u266A' : '',
               groups: [{ big: true, vs: true, items: ev.lipsync.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });

    if (ev.lipsync.double === 'shantay') {
      // Double shantay: both stay, nobody goes home
      out.push({ id: 'shantay', title: 'Double shantay',
                 text: ev.lipsync.queens.map(name).join(' and ') + ', shantay, you both stay.',
                 groups: [{ big: true, items: ev.lipsync.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });
    } else if (ev.lipsync.double === 'sashay') {
      // Double sashay: both go home
      out.push({ id: 'double-sashay', title: 'Double sashay',
                 text: ev.elimination.queens.map(name).join(' and ') + ', sashay away.',
                 groups: [{ big: true, items: ev.elimination.queens.map(function (id) { return item(id, 'ELIMINATED', 'elim', 'out'); }) }] });
    } else {
      out.push({ id: 'shantay', title: 'Shantay, you stay',
                 text: name(ev.lipsync.stay) + ', shantay, you stay.',
                 groups: [{ big: true, items: [item(ev.lipsync.stay, null, null, 'glow')] }] });

      out.push({ id: 'sashay', title: 'Sashay away',
                 text: name(ev.elimination.queen) + ', sashay away.',
                 groups: [{ big: true, items: [item(ev.elimination.queen, 'ELIMINATED', 'elim', 'out')] }] });
    }

    // Recap of every episode so far (gains one column per episode)
    out.push({ id: 'track', title: 'Track record', track: true });

  }

  /* ---------- Girl Groups ---------- */
  const TEAMS = [ { name: 'Gold', color: '#e6b800' }, { name: 'Violet', color: '#8a5be0' } ];
  let ggNames = null;                       // the two team names for this episode
  function teamName(i) { return ggNames && ggNames[i] ? ggNames[i] : TEAMS[i].name + ' Team'; }
  function pickTeamNames() {
    const lib = (typeof GROUP_NAMES !== 'undefined' ? GROUP_NAMES : []).slice();
    if (lib.length < 2) return null;
    const a = lib.splice(Math.floor(Math.random() * lib.length), 1)[0];
    const b = lib[Math.floor(Math.random() * lib.length)];
    return [a, b];
  }

  function buildGroupScenes(log, ev) {
    const out = [];
    const gg = ev['girl-groups'];
    const everyone = log.appearing;
    if (ev.entrance) {
      out.push({ id: 'entrance', title: 'Welcome to the Werk Room', text: 'The queens enter one by one.',
                 groups: [{ items: plain(ev.entrance.queens) }] });
    }
    // 1. Announcement  2. Group selection
    out.push({ id: 'gg-announce', title: 'This week\u2019s maxi challenge', big: 'Girl Groups',
               text: 'The queens will be split into two groups. Each group will perform an original song.' });
    out.push({ id: 'gg-pick', kicker: 'Girl Groups', title: 'Choose the groups',
               text: 'Tap queens to add them to a group. The groups must be as even as possible.',
               groupPick: { queens: everyone, caps: [Math.ceil(everyone.length / 2), Math.floor(everyone.length / 2)] } });
    if (!gg) return out;                      // groups not chosen yet: the rest is built after Continue

    if (gg.names) ggNames = gg.names;
    const teamOf = {};
    gg.teams.forEach(function (g, t) { g.forEach(function (id) { teamOf[id] = t; }); });

    // 3. Performances, with each queen's group on her card
    const cats = [];
    C_BANDS().forEach(function (id) {
      if (ev.challenge.bands[id].length) cats.push({ ids: ev.challenge.bands[id], text: BAND_TEXT[id] });
    });
    out.push({ id: 'gg-perform', kicker: 'The main challenge', title: 'Girl Groups', cats: cats, badges: teamOf });

    // 4. Runway
    out.push({ id: 'runway', kicker: 'The runway',
               title: ev.runway.theme ? ev.runway.theme.name : 'The runway',
               text: 'The queens walk the runway.',
               groups: [{ items: plain(mix(log, 'runway', everyone)) }] });

    // 5. Teams or individually?
    const teams = gg.mode === 'teams';
    out.push({ id: 'gg-mode', kicker: 'The judges have decided', title: teams ? 'Judged as teams' : 'Judged individually',
               text: teams ? 'This week, you are being judged as teams. One team will win, and the other team will face the consequences.'
                           : 'This week, every queen is being judged on her own.' });

    if (!teams) {
      regularTopsBottoms(out, log, ev);       // 6 safe, 7 critiques, 8 top, 9 bottom
      lipsyncTail(out, ev);                   // 10-13
      return out;
    }

    const r = ev.results;
    const winIdx = gg.winTeam;
    const winIds = gg.teams[winIdx];
    const wn = teamName(winIdx);
    // 6. Winning team
    out.push({ id: 'gg-winteam', kicker: 'The winning team', title: wn,
               text: wn + ', you are the winning team of this week\u2019s challenge.',
               groups: [{ items: plain(winIds) }] });
    // 7. Stand-out queen
    out.push({ id: 'gg-standout', kicker: 'The winning team', together: true,
               text: wn + ' may have been the best this week, but one queen stood out in particular.',
               groups: [{ items: plain(winIds) }] });
    // 8. Winner + highs
    const topGroups = [{ size: 'mid', items: [item(r.win, 'WIN', 'win', 'winner')],
                         text: name(r.win) + ', condragulations you are the winner of this week\u2019s challenge!!' }];
    if (r.high.length) topGroups.push({ size: 'compact', items: r.high.map(function (id) { return item(id, 'HIGH', 'high'); }),
                                        text: 'Excellent work this week, you are safe.' });
    out.push({ id: 'gg-winner', kicker: 'The top queens', together: true, groups: topGroups });
    // 9. Losing team: lows + BTM2
    const btmGroups = [];
    if (r.low.length) btmGroups.push({ size: 'compact', items: r.low.map(function (id) { return item(id, 'LOW', 'low'); }),
                                       text: 'You were on the losing team, but you are... safe.' });
    btmGroups.push({ size: 'compact', items: r.btm2.map(function (id) { return item(id, 'BTM2', 'btm'); }),
                     text: r.btm2.map(name).join(', ') + ', I\u2019m sorry my dear, but you are up for elimination.' });
    out.push({ id: 'gg-losing', kicker: 'The losing team: ' + teamName(1 - winIdx), together: true, groups: btmGroups });
    lipsyncTail(out, ev);                     // 10-13
    return out;
  }

  // Group selection screen state (tap-to-assign)
  let gpState = null;
  function gpComplete() { return !!gpState && gpState.teams[0].length === gpState.caps[0] && gpState.teams[1].length === gpState.caps[1]; }

  function gpCard(id, onClick) {
    const b = make('button', 'gp-pick');
    b.type = 'button';
    b.setAttribute('aria-label', name(id));
    b.appendChild(makeQueenCard(id));
    b.addEventListener('click', onClick);
    return b;
  }

  function drawGroupPick(gp) {
    const key = season.episode + ':' + gp.queens.join(',');
    if (!gpState || gpState.key !== key) gpState = { key: key, names: pickTeamNames(), caps: gp.caps, queens: gp.queens, teams: [[], []], active: 0 };
    ggNames = gpState.names;
    const box = make('div', 'gp');
    stageBox.appendChild(box);
    renderGroupPick(box);
  }

  function renderGroupPick(box) {
    const s = gpState;
    box.textContent = '';
    const row = make('div', 'gp-teams');
    [0, 1].forEach(function (t) {
      const panel = make('div', 'gp-team' + (s.active === t ? ' is-active' : ''));
      panel.style.setProperty('--team', TEAMS[t].color);
      const head = make('button', 'gp-team-head', teamName(t) + '  ' + s.teams[t].length + '/' + s.caps[t]);
      head.type = 'button';
      head.addEventListener('click', function () { s.active = t; renderGroupPick(box); });
      const slots = make('div', 'gp-slots');
      s.teams[t].forEach(function (id) {
        slots.appendChild(gpCard(id, function () {
          s.teams[t].splice(s.teams[t].indexOf(id), 1); s.active = t; renderGroupPick(box);
        }));
      });
      panel.appendChild(head); panel.appendChild(slots); row.appendChild(panel);
    });
    box.appendChild(row);

    const pool = s.queens.filter(function (id) { return s.teams[0].indexOf(id) === -1 && s.teams[1].indexOf(id) === -1; });
    if (pool.length) {
      box.appendChild(make('h4', 'scene-group-label', 'Unassigned'));
      const pl = make('div', 'gp-slots');
      pool.forEach(function (id) {
        pl.appendChild(gpCard(id, function () {
          let t = s.active;
          if (s.teams[t].length >= s.caps[t]) t = 1 - t;
          if (s.teams[t].length >= s.caps[t]) return;
          s.teams[t].push(id);
          s.active = (s.teams[t].length >= s.caps[t] && s.teams[1 - t].length < s.caps[1 - t]) ? 1 - t : t;
          renderGroupPick(box);
        }));
      });
      box.appendChild(pl);
    }
    const actions = make('div', 'gp-actions');
    const rnd = make('button', 'btn small', 'Random');
    rnd.type = 'button';
    rnd.addEventListener('click', function () {
      const q = s.queens.slice();
      for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = q[i]; q[i] = q[j]; q[j] = x; }
      s.teams = [q.slice(0, s.caps[0]), q.slice(s.caps[0])];
      renderGroupPick(box);
    });
    const clr = make('button', 'btn small', 'Clear');
    clr.type = 'button';
    clr.addEventListener('click', function () { s.teams = [[], []]; s.active = 0; renderGroupPick(box); });
    actions.appendChild(rnd); actions.appendChild(clr);
    box.appendChild(actions);
    updateButton();
  }

  function buildScenes(log) {
    const ev = {};
    log.events.forEach(function (e) { ev[e.type] = e; });
    if (log.talentShow) return buildTalentScenes(log, ev);
    if (log.girlGroups) return buildGroupScenes(log, ev);
    if (log.legacy) return buildLegacyScenes(log, ev);
    if (log.premiere) return buildPremiereScenes(log, ev);
    const out = [];

    // Everyone still in the competition this week
    const everyone = mix(log, 'runway', ev.safe.queens.concat(ev.critiques.tops, ev.critiques.bottoms));

    if (ev.entrance) {
      out.push({ id: 'entrance', title: 'Welcome to the Werk Room',
                 text: 'The queens enter one by one.',
                 groups: [{ items: plain(ev.entrance.queens) }] });
    }

    out.push({ id: 'challenge', title: 'This week\u2019s maxi challenge', big: ev.challenge.name });
    const cats = [];
    C_BANDS().forEach(function (id) {
      if (ev.challenge.bands[id].length) cats.push({ ids: ev.challenge.bands[id], text: BAND_TEXT[id] });
    });
    out.push({ id: 'challenge-perform', kicker: 'The main challenge', title: ev.challenge.name, cats: cats });

    out.push({ id: 'runway', kicker: 'The runway',
               title: ev.runway.theme ? ev.runway.theme.name : 'The runway',
               text: 'The queens walk the runway.',
               groups: [{ items: plain(everyone) }] });

    regularTopsBottoms(out, log, ev);
    lipsyncTail(out, ev);
    // Golden Balut: the holder's card shows a gold egg from the vote onward
    const holder = ev.balut ? ev.balut.winner : (season && season.balut);
    if (holder) {
      let after = !ev.balut;                       // a later episode: the egg shows all episode
      out.forEach(function (sc) {
        if (sc.id === 'balut') after = true;
        if (after) sc.balutId = holder;
      });
    }
    return out;
  }


  /* ---------- 3. Drawing a scene ---------- */
  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function makeQueenCard(id, fx, team, banner) {
    const queen = queenData(id);
    const card = make('div', 'queen-card scene-card' + (fx === 'winner' ? ' is-winner' : '') +
                             (fx === 'glow' ? ' is-glow' : '') + (fx === 'out' ? ' is-out' : '') +
                             (fx === 'crown' ? ' is-crowned' : '') + (fx === 'cut' ? ' is-cut' : ''));

    const portrait = make('span', 'portrait');
    if (queen.image) {
      const img = document.createElement('img');
      img.src = queen.image;
      img.alt = '';
      img.addEventListener('error', function () { img.remove(); });
      portrait.appendChild(img);
    }
    const label = make('span', 'queen-name', queen.name);
    if (queen.name.length >= 16) label.classList.add('is-xlong');
    else if (queen.name.length >= 11) label.classList.add('is-long');

    card.appendChild(portrait);
    card.appendChild(label);
    if (id === curBalut) card.appendChild(make('span', 'balut-egg'));
    if (banner) {
      const tag = make('span', 'team-badge', banner);
      tag.style.setProperty('--team', '#ffed00');
      card.appendChild(tag);
    }
    if (team !== undefined && team !== null) {
      const badge = make('span', 'team-badge', teamName(team).toUpperCase());
      badge.style.setProperty('--team', TEAMS[team].color);
      card.appendChild(badge);
    }
    return card;
  }

  // The chop screen (Lip Sync Legacy). chop = { winner, bottoms, reveal }.
  // reveal = the chopped queen's id: a lipstick slides out and her name appears.
  function drawChop(chop) {
    const box = make('div', 'chop-stage');
    const reveal = chop.reveal || null;

    const top = make('div', 'scene-item chop-winner');
    top.style.setProperty('--d', '0.1s');
    top.style.setProperty('--tag-gap', '0s');
    top.appendChild(makeQueenCard(chop.winner, 'winner'));
    top.appendChild(make('span', 'scene-tag win', 'WIN'));
    box.appendChild(top);

    // The slot under the winner's card. The lipstick starts hidden above it.
    const slot = make('div', 'chop-slot' + (reveal ? ' has-lipstick' : ''));
    if (reveal) {
      const stick = make('div', 'lipstick');
      stick.appendChild(make('span', 'lipstick-gold'));
      stick.appendChild(lipstickLabel(queenData(reveal).name));
      slot.appendChild(stick);
    }
    box.appendChild(slot);

    const row = make('div', 'chop-bottoms');
    chop.bottoms.forEach(function (id, i) {
      const wrap = make('div', 'scene-item');
      wrap.style.setProperty('--d', (reveal ? 0 : 0.5 + i * STEP).toFixed(2) + 's');
      wrap.appendChild(makeQueenCard(id, 'glow'));
      row.appendChild(wrap);
    });
    box.appendChild(row);

    stageBox.appendChild(box);
  }

  function drawScene(scene) {
    curBalut = scene.balutId || null;
    stageBox.textContent = '';
    if (scene.kicker) stageBox.appendChild(make('p', 'scene-kicker', scene.kicker));
    if (scene.title)  stageBox.appendChild(make('h3', 'scene-title', scene.title));
    if (scene.big)    stageBox.appendChild(make('p', 'scene-big', scene.big));
    if (scene.text)   stageBox.appendChild(make('p', 'scene-text', scene.text));

    if (scene.chop) drawChop(scene.chop);
    if (scene.coin) {                       // coin toss: a spinning coin, then who it lands on
      const wrap = make('div', 'coin-wrap');
      const coin = make('div', 'coin');
      coin.appendChild(make('span', 'coin-face', '\u2605'));
      wrap.appendChild(coin);
      stageBox.appendChild(wrap);
      const tied = make('p', 'scene-text', scene.coin.tied.map(name).join('  vs  '));
      stageBox.appendChild(tied);
      const result = make('p', 'scene-text scene-late coin-result', 'The coin lands on ' + name(scene.coin.winner) + '!');
      result.style.setProperty('--d', '3.2s');
      stageBox.appendChild(result);
    }
    if (scene.groupPick) drawGroupPick(scene.groupPick);

    // Performance categories: one row per category, each row appears as one piece
    if (scene.cats) {
      const box = make('div', 'scene-cats');
      scene.cats.forEach(function (cat, i) {
        const row = make('div', 'scene-cat');
        row.style.setProperty('--d', (0.2 + i * 0.45).toFixed(2) + 's');
        const cards = make('div', 'scene-cat-cards');
        cat.ids.forEach(function (id) { cards.appendChild(makeQueenCard(id, null, scene.badges ? scene.badges[id] : null)); });
        row.appendChild(cards);
        row.appendChild(make('span', 'scene-cat-text', cat.text));
        box.appendChild(row);
      });
      stageBox.appendChild(box);
    }

    // Groups of queens. scene.together = everything (cards, tags, text) at once.
    let t = 0.2;                         // reveal clock (seconds) for this scene
    (scene.groups || []).forEach(function (group) {
      if (group.label) stageBox.appendChild(make('h4', 'scene-group-label', group.label));
      const row = make('div', 'scene-row' + (group.big ? ' is-big' : '') + (group.size ? ' is-' + group.size : ''));

      let lastDelay = t;
      group.items.forEach(function (it, i) {
        if (group.vs && i > 0) row.appendChild(make('span', 'scene-vs', 'VS'));
        const wrap = make('div', 'scene-item');
        wrap.style.setProperty('--d', t.toFixed(2) + 's');           // card AND tag read this
        if (scene.together) wrap.style.setProperty('--tag-gap', '0s');
        if (it.fx === 'crown') wrap.appendChild(make('span', 'scene-crown'));
        wrap.appendChild(makeQueenCard(it.id, it.fx, undefined, it.banner));
        if (it.tag) wrap.appendChild(make('span', 'scene-tag ' + (it.tone || ''), it.tag));
        row.appendChild(wrap);
        lastDelay = t;
        if (!scene.together) t += STEP;
      });
      stageBox.appendChild(row);

      // Text for this group
      if (group.text) {
        const late = make('p', 'scene-text scene-late', group.text);
        const delay = scene.together ? 0.2 : lastDelay + 1.1;
        late.style.setProperty('--d', delay.toFixed(2) + 's');
        stageBox.appendChild(late);
        if (!scene.together) t = delay + 0.8;
      }
    });

    // Season recap boxes: scene.recap = [ [label, value], ... ]
    if (scene.recap) {
      const list = make('dl', 'scene-recap');
      scene.recap.forEach(function (row) {
        const box = make('div');
        box.appendChild(make('dt', null, row[0]));
        box.appendChild(make('dd', null, row[1]));
        list.appendChild(box);
      });
      stageBox.appendChild(list);
    }

    // Track record table (built from the season so far)
    // Appears after a short pause, underneath the cards
    if (scene.pause) stageBox.appendChild(make('p', 'scene-text pause-in', scene.pause));

    if (scene.track) stageBox.appendChild(TrackRecord.build(season, queenData));

    // Confetti for the winner reveal
    if (scene.confetti) stageBox.appendChild(makeConfetti());

    // Restart the entrance animation of the title and text
    stageBox.classList.toggle('is-tight', !!scene.together);
    stageBox.classList.remove('is-new');
    void stageBox.offsetWidth;
    stageBox.classList.add('is-new');

    updateDev(scene);
  }

  /* ---------- Finale scenes ---------- */
  const CONFETTI_COLORS = ['#ffd100', '#fff3a6', '#4cbd88', '#8ce6b9', '#ffffff', '#286a52'];

  function makeConfetti() {
    const box = make('div', 'confetti');
    box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 44; i++) {
      const bit = make('i');
      bit.style.setProperty('--x',  (Math.random() * 100).toFixed(1) + '%');
      bit.style.setProperty('--dx', Math.round(Math.random() * 160 - 80) + 'px');
      bit.style.setProperty('--r',  Math.round(360 + Math.random() * 720) + 'deg');
      bit.style.setProperty('--t',  (3 + Math.random() * 2.5).toFixed(2) + 's');
      bit.style.setProperty('--dl', (0.4 + Math.random() * 2.2).toFixed(2) + 's');
      bit.style.setProperty('--c',  CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
      box.appendChild(bit);
    }
    return box;
  }

  function numberWord(n) { return ['zero', 'one', 'two', 'three', 'four', 'five', 'six'][n] || String(n); }

  // Row size for the finalists: 1-2 big, 3 trio, 4+ mid
  function finalistSize(n) { return n <= 2 ? 'big' : (n === 3 ? 'trio' : 'mid'); }

  // Tag for the two queens who lose their first lip sync in Lip Sync For The Crown
  const LOST_R1 = 'LOST\n1ST\nROUND';

  // Lip Sync For The Crown: rules, two lip syncs (each followed by who goes
  // through), then the final lip sync for the crown. Adds the scenes to `out`
  // and returns the two queens in the final.
  function crownScenes(out, fin) {
    const WORDS = ['one', 'two'];
    out.push({ id: 'finale-crown-rules', kicker: 'The finale format', title: 'Lip Sync For The Crown',
               text: 'Two lip syncs first. The two winners then lip sync head to head for the crown.' });

    fin.matches.slice(0, 2).forEach(function (m, i) {
      const song = m.song ? '\u266A ' + m.song.title + ' \u2013 ' + m.song.artist + ' \u266A' : '';
      out.push({ id: 'crown-ls-' + (i + 1), kicker: 'Lip sync ' + WORDS[i] + ' of three',
                 title: i === 0 ? 'The first lip sync' : 'The second lip sync', text: song,
                 groups: [{ size: 'big', vs: true, items: m.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });
      out.push({ id: 'crown-result-' + (i + 1), kicker: 'Through to the final lip sync', together: true,
                 groups: [{ size: 'mid', items: [item(m.winner, 'THROUGH', 'win', 'winner')],
                            text: name(m.winner) + ', you are going to the final lip sync for the crown!' },
                          { size: 'compact', items: [item(m.loser, LOST_R1, 'lost-r1')],
                            text: name(m.loser) + ', you will not be wearing the crown tonight.' }] });
    });

    const last = fin.matches[2];
    out.push({ id: 'finale-lipsync', kicker: 'It\u2019s time for', title: 'The lip sync for the crown',
               text: last.song ? '\u266A ' + last.song.title + ' \u2013 ' + last.song.artist + ' \u266A' : '',
               groups: [{ size: 'big', vs: true, items: last.queens.map(function (id) { return item(id, null, null, 'glow'); }) }] });
    return last.queens;
  }

  // The finale screens, from the log made by GRX.runFinale
  function buildFinaleScenes(fin) {
    const out = [];
    const count = fin.finalists.length;                          // queens in the final lip sync
    const total = (fin.entrants || fin.finalists).length;        // queens left when the finale starts
    const winner = fin.winner;
    const queens = season.queens;

    // 1. Announcement
    out.push({ id: 'finale-announce', kicker: 'It all comes down to this', big: 'The Finale',
               text: 'After ' + season.episodes.length + ' episodes, only ' + numberWord(total) +
                     ' queens are left. One of them will be crowned the winner of this season.' });

    // 2. The eliminated queens return as guests
    out.push({ id: 'finale-guests', title: 'Welcome back to the stage',
               text: 'The queens of this season!',
               groups: [{ size: fin.guests.length > 8 ? 'compact' : 'mid',
                          items: fin.guests.map(function (id) { return item(id, 'GUEST', 'guest'); }) }] });

    // 2b. Top 4 finale: one queen is cut before the final lip sync
    if (fin.cut) {
      out.push({ id: 'finale-cut-announce', kicker: 'But wait', title: 'Only ' + numberWord(count) + ' will make it',
                 text: 'Only ' + numberWord(count) + ' of you will be making it to the final lip sync.',
                 groups: [{ size: 'mid', items: plain(fin.entrants) }] });
      out.push({ id: 'finale-cut', kicker: 'Not tonight', title: name(fin.cut),
                 text: name(fin.cut) + ', I\u2019m sorry my dear, but you will not be making it to the final lip sync.',
                 groups: [{ big: true, items: [item(fin.cut, 'ELIM', 'finale-elim', 'cut')] }] });
    }

    // 3. The finalists
    out.push({ id: 'finale-finalists', kicker: 'The finalists',
               title: 'Now it\u2019s time for the top ' + count,
               text: 'The finalists enter the stage.',
               groups: [{ size: finalistSize(count), items: plain(fin.finalists) }] });

    // 3b. Awards (only the ones switched on in Extras): an intro, then one screen per award
    const aw = season.awards || {};
    if (aw.congeniality || aw.goldenBoot) {
      out.push({ id: 'awards-intro', kicker: 'Before we crown a winner', big: 'Awards',
                 text: 'Now it\u2019s time for some awards.' });
      if (aw.congeniality) {
        out.push({ id: 'award-congeniality', kicker: 'The first award', title: 'Miss Congeniality',
                   text: 'And the award for Miss Congeniality goes to\u2026 ' + name(aw.congeniality) + '!',
                   groups: [{ big: true, items: [item(aw.congeniality, 'MISS CON', 'miss-con')] }] });
      }
      if (aw.goldenBoot) {
        out.push({ id: 'award-goldenboot', kicker: aw.congeniality ? 'The next award' : 'The award', title: 'The Golden Boot',
                   text: 'And the Golden Boot, for the worst look of the season, goes to\u2026 ' + name(aw.goldenBoot) + '!',
                   groups: [{ big: true, items: [item(aw.goldenBoot, 'GOLDEN BOOT', 'golden-boot')] }] });
      }
    }

    // 4. The final lip sync (Lip Sync For The Crown plays three, see crownScenes)
    let pair = fin.finalists;
    if (fin.matches) {
      pair = crownScenes(out, fin);
    } else {
      out.push({ id: 'finale-lipsync', kicker: 'It\u2019s time for', title: 'The final lip sync',
                 text: fin.song ? '\u266A ' + fin.song.title + ' \u2013 ' + fin.song.artist + ' \u266A' : '',
                 groups: [{ size: finalistSize(count), vs: true,
                            items: fin.finalists.map(function (id) { return item(id, null, null, 'glow'); }) }] });
    }

    // 5. Before the winner is named
    out.push({ id: 'finale-decision', title: 'Ladies, I\u2019ve made my decision.',
               groups: [{ size: 'mid',
                          items: pair.map(function (id) { return item(id, null, null, 'glow'); }),
                          text: 'The winner of this season is\u2026' }] });

    // 6. The winner (crown, gold ring, confetti), runners-up underneath
    const winGroups = [{
      size: 'hero',
      items: [item(winner, 'WINNER', 'winner', 'crown')],
      text: 'Condragulations ' + name(winner) + ', you are the winner of this season!'
    }];
    if (fin.runnersUp.length) {
      winGroups.push({ size: 'compact',
                       items: fin.runnersUp.map(function (id) {
                         const lostFirst = fin.matches && fin.matches.slice(0, 2).some(function (m) { return m.loser === id; });
                         return lostFirst ? item(id, LOST_R1, 'lost-r1') : item(id, 'RUNNER UP', 'runner');
                       }) });
    }
    out.push({ id: 'finale-winner', kicker: 'Your winner', confetti: true, groups: winGroups });

    // 7. Recap + track record
    const mostOf = function (key) {
      const max = Math.max.apply(null, queens.map(function (q) { return q[key]; }));
      if (max === 0) return 'Nobody';
      return queens.filter(function (q) { return q[key] === max; })
                   .map(function (q) { return q.name; }).join(', ') + ' (' + max + ')';
    };
    out.push({ id: 'recap', kicker: 'Season recap', title: name(winner) + ' wins!',
               recap: [
                 ['Winner', name(winner)],
                 ['Runner' + (fin.runnersUp.length === 1 ? '-up' : 's-up'), names(fin.runnersUp)],
                 ['Most challenge wins', mostOf('wins')],
                 ['Most bottom 2s', mostOf('lipSyncs')],
                 ['First out', name(season.eliminated[0].id)],
                 ['Episodes', String(season.episodes.length + 1)]
               ],
               track: true });
    return out;
  }


  /* ---------- 4. Developer panel ---------- */
  function updateDev(scene) {
    if (!DEV.enabled) return;
    if (!devPanel) {
      devPanel = make('aside', 'dev-panel');
      devPanel.setAttribute('aria-hidden', 'true');
      document.querySelector('[data-screen="episode"]').appendChild(devPanel);
    }

    const lines = ['DEV MODE'];
    const inEpisode = currentLog && scenes.indexOf(scene) !== -1;
    lines.push(inEpisode
      ? 'Screen ' + (scenes.indexOf(scene) + 1) + ' / ' + scenes.length + '  (' + scene.id + ')'
      : 'Screen: ' + scene.id);

    if (season) {
      lines.push('Queens left: ' + season.queens.filter(function (q) { return q.status === 'active'; }).length);
    }
    if (inEpisode && currentLog.finale) {
      lines.push('Finalists: ' + currentLog.finalists.length +
                 (currentLog.cut ? '  (cut: ' + name(currentLog.cut) + ')' : ''));
      lines.push('Winner: ' + name(currentLog.winner));
    } else if (inEpisode) {
      const ev = {};
      currentLog.events.forEach(function (e) { ev[e.type] = e; });
      lines.push('Episode ' + currentLog.episode + ' (' + currentLog.queensLeft + ' at start)');
      lines.push('Challenge: ' + ev.challenge.name);
      lines.push('Runway: ' + (ev.runway.theme ? ev.runway.theme.name : '-'));
      lines.push('Song: ' + (ev.lipsync.song ? ev.lipsync.song.title : '-'));
      if (currentLog.premiere) {
        lines.push('Premiere: ' + season.premiere.id + '  (' + currentLog.appearing.length + ' queens in this episode)');
      } else {
        if (ev.lipsync.double) lines.push('DOUBLE ' + ev.lipsync.double.toUpperCase());
        lines.push('BTM2 cap: ' + season.btm2Cap + (ev.lipsync.forcedByCap ? '  (elimination forced by cap)' : ''));
      }
    }
    devPanel.textContent = lines.join('\n');
  }


  /* ---------- Riggory: Choose Outcome ----------
     With the "User Riggory" extra on, a regular episode is simulated into a
     DRAFT (GRX.prepareEpisode) and shown as a preview. The Choose Outcome
     button appears on two scenes:
       'critiques'  before the results: pick the winner, then who is LOW
       'lipsync'    before the lip sync result: pick who stays
     Nothing changes until Lock In. After Lock In the remaining scenes are
     rebuilt from the edited draft. The draft is recorded for real (placements,
     wins, elimination) just before the 'shantay' scene. */
  function previewLog(d) {
    const log = { episode: season.episode,
                  queensLeft: d.kind === 'premiere' ? d.everyone.length : d.n,
                  appearing: d.active.map(function (q) { return q.id; }),
                  events: d.events.concat(GRX.resultEvents(d)) };
    if (d.kind === 'premiere') log.premiere = true;
    if (d.kind === 'legacy') { log.legacy = true; log.blocked = !!d.blocked; if (d.blocked) log.double = 'shantay'; }
    if (d.talent) log.talentShow = d.talent;
    if (d.kind === 'groups') log.girlGroups = { resolved: !!d.resolved, mode: d.mode, teams: d.groupIds };
    return log;
  }

  // A pickable queen: same look as the cast cards (photo, name, green ring + tick)
  function rigCard(id, selected) {
    const queen = queenData(id);
    const card = make('button', 'queen-card rig-pick' + (selected ? ' is-selected' : ''));
    card.type = 'button';
    card.setAttribute('aria-pressed', String(selected));
    card.setAttribute('aria-label', queen.name);

    const portrait = make('span', 'portrait');
    if (queen.image) {
      const img = document.createElement('img');
      img.src = queen.image;
      img.alt = '';
      img.addEventListener('error', function () { img.remove(); });
      portrait.appendChild(img);
    }
    const label = make('span', 'queen-name', queen.name);
    if (queen.name.length >= 16) label.classList.add('is-xlong');
    else if (queen.name.length >= 11) label.classList.add('is-long');

    card.appendChild(portrait);
    card.appendChild(label);
    card.appendChild(make('span', 'queen-check'));
    return card;
  }

  // The name written on a lipstick: very long names use just the first name, and
  // anything still long is shrunk to fit (every lipstick is the same size).
  function lipstickLabel(name) {
    let text = name;
    if (text.length > 12 && text.indexOf(' ') > 0) text = text.split(' ')[0];
    const label = make('span', 'lipstick-name', text);
    if (text.length > 9) label.style.setProperty('--fit', (9 / text.length).toFixed(2));
    return label;
  }

  // A pickable lipstick (the chop): same look as the lipstick on the chop screen
  function rigLipstick(id) {
    const queen = queenData(id);
    const b = make('button', 'rig-lipstick');
    b.type = 'button';
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', queen.name);
    const stick = make('span', 'lipstick');
    stick.appendChild(make('span', 'lipstick-gold'));
    stick.appendChild(lipstickLabel(queen.name));
    b.appendChild(stick);
    return b;
  }

  let rigDialog = null, rigTitle = null, rigText = null, rigGrid = null, rigExtra = null, rigActions = null;

  function ensureRigDialog() {
    if (rigDialog) return;
    rigDialog = make('dialog', 'modal modal--rig');
    rigDialog.setAttribute('aria-labelledby', 'rig-title');
    rigTitle = make('h3', 'modal-title');
    rigTitle.id = 'rig-title';
    rigText = make('p', 'modal-text');
    rigGrid = make('div', 'rig-grid');
    rigExtra = make('div', 'rig-double');     // Save both / Eliminate both (lip sync pick only), sits under Cancel / Lock In
    rigActions = make('div', 'rig-actions');
    // Escape closes the popup only (it must not also send you back to Home)
    rigDialog.addEventListener('keydown', function (event) { event.stopPropagation(); });
    rigDialog.addEventListener('click', function (event) { if (event.target === rigDialog) rigDialog.close(); });
    // While the popup is open, the animations behind it are paused (keeps it smooth)
    rigDialog.addEventListener('close', function () { document.body.classList.remove('rig-open'); });
    [rigTitle, rigText, rigGrid, rigActions, rigExtra].forEach(function (n) { rigDialog.appendChild(n); });
    document.body.appendChild(rigDialog);
  }

  // Which pick screens the popup has for this draft ([] = nothing to change)
  function rigStepsFor(mode, opts) {
    const steps = [];
    if (!opts) return steps;
    if (draft.kind === 'legacy') {
      if (mode === 'lipsync') steps.push('lswin');
      else if (mode === 'chop') { if (!opts.blocked && opts.chop.length > 1) steps.push('chop'); }
      else {
        if (opts.top2.length > 2) steps.push('top2');
        if (opts.pool.length === 3) steps.push('low');
      }
      return steps;
    }
    if (draft.kind === 'premiere') {
      if (mode === 'lipsync') steps.push('lswin');
      else if (opts.top2.length > 2) steps.push('top2');
    } else if (mode === 'lipsync') {
      steps.push('stay');
    } else {
      if (opts.win.length > 1) steps.push('win');
      if (opts.low.length > 1) steps.push('low');
    }
    return steps;
  }

  function openRig(mode) {
    if (!draft) return;
    const opts = GRX.rigOptions(draft);
    const steps = rigStepsFor(mode, opts);
    if (!steps.length) return;
    ensureRigDialog();

    const premiere = draft.kind === 'premiere';
    const legacy = draft.kind === 'legacy';
    const pick = legacy
      ? { top2: draft.pair.map(function (q) { return q.id; }), lswin: draft.winner.id, chop: draft.chopped.id,
          lowMode: draft.low ? 'low' : (draft.bottoms.length === 3 ? 'btm3' : 'nolow'),
          low: draft.low ? draft.low.id
               : (draft.bottoms.length === 3 ? opts.pool[0]
                  : opts.pool.find(function (id) { return !draft.bottoms.some(function (q) { return q.id === id; }); })) }
      : premiere
      ? { top2: draft.pair.map(function (q) { return q.id; }), lswin: draft.winner.id }
      : { win: draft.tops[0].id, low: draft.low ? draft.low.id : null, stay: draft.stay.id, double: draft.double || null };
    const init = { lowMode: pick.lowMode, low: pick.low };
    let step = 0;
    let moreOpen = !!pick.double;         // the More options menu starts open if a double is already set

    function lowText() {
      if (pick.lowMode === 'btm3') return 'No LOW: all three queens are up for the chop (BTM3).';
      if (pick.lowMode === 'nolow') return 'No LOW this week. Pick a queen to make her the LOW, or leave it as it is.';
      return 'Pick the queen who is safe from the bottom (LOW). The other two are up for the chop.';
    }

    const TEXT = legacy ? {
      top2:  ['Choose the top 2', 'Pick the two queens who lip sync for the win. The other top queen will be HIGH.', opts.top2],
      low:   ['Choose the bottom', lowText(), opts.pool],
      lswin: ['Choose the winner', 'Pick who wins the lip sync and gets the power to chop. The other queen is TOP 2.', opts.win],
      chop:  ['The chop', 'Pick the lipstick the winner chose. That queen goes home.', opts.chop]
    } : premiere ? {
      top2:  ['Choose the top 2', 'Pick the two queens who lip sync for the win. The other tops will be HIGH.', opts.top2],
      lswin: ['Choose the winner', 'Pick who wins the lip sync. The other queen is TOP 2.', opts.win]
    } : {
      win:  ['Choose the winner', 'Pick who wins this week\u2019s challenge. The other top queens will be HIGH.', opts.win],
      low:  ['Choose who is safe', 'Pick the queen who is safe from the bottom (LOW). The other two are up for elimination.', opts.low],
      stay: ['Choose who stays', 'Pick the queen who stays, or save or eliminate both.', opts.out]
    };

    function button(label, className, onClick) {
      const b = make('button', 'btn small ' + className, label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    }

    function lockIn() {
      const edits = {};
      if (steps.indexOf('win') !== -1) edits.win = pick.win;
      if (steps.indexOf('low') !== -1) {
        if (!legacy) edits.low = pick.low;
        else if (pick.lowMode !== init.lowMode || pick.low !== init.low) { edits.low = pick.low; edits.bottomMode = pick.lowMode; }
      }
      if (steps.indexOf('chop') !== -1) edits.chop = pick.chop;
      if (steps.indexOf('stay') !== -1) {
        edits.double = pick.double;                 // null = a normal lip sync
        if (!pick.double) edits.out = opts.out.find(function (id) { return id !== pick.stay; });
      }
      if (steps.indexOf('top2') !== -1) edits.top2 = pick.top2;
      if (steps.indexOf('lswin') !== -1) edits.win = pick.lswin;
      draft = GRX.applyRig(draft, edits);
      currentLog = previewLog(draft);
      scenes = buildScenes(currentLog);              // same scenes, new results
      const at = scenes.findIndex(function (s) { return s.id === shownId; });
      if (at !== -1) sceneIndex = at + 1;            // stay on the same screen even if a scene was added or removed
      updateDev(scenes[sceneIndex - 1]);
      rigDialog.close();
    }

    function render() {
      const kind = steps[step];
      const multi = kind === 'top2';                 // pick exactly 2
      rigTitle.textContent = TEXT[kind][0];
      rigText.textContent = (legacy && kind === 'low') ? lowText() : TEXT[kind][1];
      rigDialog.classList.toggle('modal--wide', multi);

      // Buttons first, so a pick can switch Next / Lock In on and off
      rigActions.textContent = '';
      rigActions.appendChild(button('Cancel', 'rig-cancel', function () { rigDialog.close(); }));
      if (step > 0) rigActions.appendChild(button('Back', 'rig-back', function () { step--; render(); }));
      const last = step === steps.length - 1;
      const go = last ? button('Lock In', 'rig-lock', lockIn)
                      : button('Next', 'rig-next', function () { step++; render(); });
      rigActions.appendChild(go);
      function ready() { go.disabled = multi && pick.top2.length !== 2; }
      ready();

      rigGrid.textContent = '';
      rigGrid.dataset.kind = multi ? 'top2' : (kind === 'lswin' ? 'win' : kind);   // colours the glow
      function paint() {
        Array.from(rigGrid.children).forEach(function (child, i) {
          const id = TEXT[kind][2][i];
          const on = (legacy && kind === 'low') ? (pick.lowMode === 'low' && pick.low === id)
                   : multi ? pick.top2.indexOf(id) !== -1
                   : (kind === 'stay' && pick.double) ? false : pick[kind] === id;
          child.classList.toggle('is-selected', on);
          child.setAttribute('aria-pressed', String(on));
        });
      }
      // "More options" (regular lip syncs only): opens Save Both / Eliminate Both
      function drawDoubles() {
        rigExtra.textContent = '';
        if (legacy && kind === 'low') {
          rigExtra.appendChild(make('p', 'modal-text rig-note', 'Deselecting the current low queen will create a BTM3.'));
          return;
        }
        if (kind !== 'stay') return;
        const toggle = make('button', 'rig-more', 'More options');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(moreOpen));
        toggle.addEventListener('click', function () { moreOpen = !moreOpen; drawDoubles(); });
        rigExtra.appendChild(toggle);
        if (!moreOpen) return;

        const panel = make('div', 'rig-more-panel');
        [['shantay', 'Save Both Queens'], ['sashay', 'Eliminate Both Queens']].forEach(function (entry) {
          if (opts.doubles.indexOf(entry[0]) === -1) return;
          const b = make('button', 'rig-opt rig-opt--' + entry[0], entry[1]);
          b.type = 'button';
          b.setAttribute('aria-pressed', String(pick.double === entry[0]));
          b.addEventListener('click', function () {
            pick.double = pick.double === entry[0] ? null : entry[0];   // click again = back to normal
            paint();
            drawDoubles();
          });
          panel.appendChild(b);
        });
        rigExtra.appendChild(panel);
      }
      TEXT[kind][2].forEach(function (id) {
        const b = kind === 'chop' ? rigLipstick(id) : rigCard(id, false);
        b.addEventListener('click', function () {
          if (legacy && kind === 'low') {                 // click a queen = LOW, click her again = BTM3
            if (pick.lowMode === 'low' && pick.low === id) { pick.lowMode = 'btm3'; }
            else { pick.lowMode = 'low'; pick.low = id; }
            rigText.textContent = lowText();
            paint();
            return;
          }
          if (multi) {
            const at = pick.top2.indexOf(id);
            if (at !== -1) pick.top2.splice(at, 1);            // click again = unpick
            else { pick.top2.push(id); if (pick.top2.length > 2) pick.top2.shift(); }
          } else {
            pick[kind] = id;
            if (kind === 'stay') pick.double = null;           // picking a queen cancels save/eliminate both
          }
          paint();
          ready();
          drawDoubles();
        });
        rigGrid.appendChild(b);
      });
      paint();
      drawDoubles();
    }

    render();
    document.body.classList.add('rig-open');
    rigDialog.showModal();
  }


  /* ---------- Girl Groups: Choose Outcome (judged in teams or individually) ---------- */
  function openGroupMode() {
    if (!draft || draft.kind !== 'groups' || !draft.resolved) return;
    ensureRigDialog();
    let pick = draft.mode;
    rigTitle.textContent = 'Choose how it is judged';
    rigText.textContent = 'Pick teams or individual judging. If you don\u2019t choose, it is random.';
    rigDialog.classList.remove('modal--wide');
    rigGrid.textContent = '';
    rigExtra.textContent = '';
    rigGrid.dataset.kind = '';
    rigGrid.classList.add('gg-modes');
    rigDialog.addEventListener('close', function () { rigGrid.classList.remove('gg-modes'); }, { once: true });
    const opts = [['teams', 'Judged in teams'], ['individual', 'Judged individually']];
    function paint() {
      Array.from(rigGrid.children).forEach(function (b, i) {
        const on = opts[i][0] === pick;
        b.classList.toggle('is-selected', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    opts.forEach(function (o) {
      const b = make('button', 'gg-mode-btn', o[1]);
      b.type = 'button';
      b.addEventListener('click', function () { pick = o[0]; paint(); });
      rigGrid.appendChild(b);
    });
    paint();
    rigActions.textContent = '';
    const cancel = make('button', 'btn small rig-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', function () { rigDialog.close(); });
    const lock = make('button', 'btn small rig-lock', 'Lock In');
    lock.type = 'button';
    lock.addEventListener('click', function () {
      draft = GRX.applyGroups(season, draft, draft.groupIds, pick);
      rebuildKeepingPlace();
      rigDialog.close();
    });
    rigActions.appendChild(cancel);
    rigActions.appendChild(lock);
    document.body.classList.add('rig-open');
    rigDialog.showModal();
  }

  // Rebuild the scenes from the current draft and stay on the same screen
  function rebuildKeepingPlace() {
    currentLog = previewLog(draft);
    scenes = buildScenes(currentLog);
    const at = scenes.findIndex(function (s) { return s.id === shownId; });
    if (at !== -1) sceneIndex = at + 1;
    updateDev(scenes[sceneIndex - 1]);
    updateButton();
  }

  /* ---------- Riggory: finale (Top 3 / Top 4) ----------
     'finale-cut-announce' (Top 4): choose who is cut.
     'crown-ls-1' / 'crown-ls-2' (Lip Sync For The Crown): who wins each lip sync.
     'finale-decision': choose the winner.
     The finale is already recorded, so Lock In patches it (GRX.applyFinaleRig)
     and rebuilds the finale scenes, keeping the current position. */
  function finaleRigKind() {
    if (!rigOn || !season || !season.finale || !currentLog || !currentLog.finale) return null;
    const opts = GRX.finaleRigOptions(season);
    if (!opts) return null;
    if (shownId === 'crown-ls-1') return 'ls1';
    if (shownId === 'crown-ls-2') return 'ls2';
    if (shownId === 'finale-cut-announce' && opts.cut.length) return 'cut';
    if (shownId === 'finale-decision' && opts.win.length > 1) return 'win';
    return null;
  }

  function openFinaleRig(kind) {
    const opts = GRX.finaleRigOptions(season);
    if (!opts) return;
    ensureRigDialog();
    const ids = opts[kind];
    const TEXT = {
      cut: ['Choose who is cut', 'Pick the queen who does not make it to the final lip sync.'],
      win: ['Choose the winner', 'Pick the queen who wins the season. The others are runners-up.'],
      ls1: ['Lip sync one', 'Pick who wins the first lip sync and goes through to the final.'],
      ls2: ['Lip sync two', 'Pick who wins the second lip sync and goes through to the final.']
    };
    let picked = kind === 'cut' ? currentLog.cut
               : kind === 'ls1' ? currentLog.matches[0].winner
               : kind === 'ls2' ? currentLog.matches[1].winner
               : currentLog.winner;

    rigTitle.textContent = TEXT[kind][0];
    rigText.textContent = TEXT[kind][1];
    rigDialog.classList.toggle('modal--wide', ids.length > 3);
    rigGrid.textContent = '';
    rigExtra.textContent = '';
    // Glow = the colour of the placement she will get (see riggory.css)
    rigGrid.dataset.kind = kind === 'cut' ? 'finale-cut' : kind === 'win' ? 'finale-win' : 'crown-ls';

    function paint() {
      Array.from(rigGrid.children).forEach(function (child, i) {
        child.classList.toggle('is-selected', ids[i] === picked);
        child.setAttribute('aria-pressed', String(ids[i] === picked));
      });
    }
    ids.forEach(function (id) {
      const b = rigCard(id, false);
      b.addEventListener('click', function () { picked = id; paint(); });
      rigGrid.appendChild(b);
    });
    paint();

    rigActions.textContent = '';
    const cancel = make('button', 'btn small rig-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', function () { rigDialog.close(); });
    const lock = make('button', 'btn small rig-lock', 'Lock In');
    lock.type = 'button';
    lock.addEventListener('click', function () {
      const edits = {};
      edits[kind] = picked;
      GRX.applyFinaleRig(season, edits);
      currentLog = season.finale;
      scenes = buildFinaleScenes(currentLog);                 // same scenes, new result
      updateDev(scenes[sceneIndex - 1]);
      rigDialog.close();
    });
    rigActions.appendChild(cancel);
    rigActions.appendChild(lock);

    document.body.classList.add('rig-open');
    rigDialog.showModal();
  }


  /* ---------- 5. Buttons and start-up ---------- */
  function updateButton() {
    nextBtn.disabled = shownId === 'gg-pick' && !!draft && !draft.resolved && !gpComplete();
    const allShown = sceneIndex >= scenes.length;
    if (season.finale && allShown) nextBtn.textContent = 'New season';
    else nextBtn.textContent = (allShown && season.done) ? 'To the finale' : 'Continue';
    // Choose Outcome: only with riggory on, on the scenes just before a result
    if (rigBtn) {
      const mode = shownId === 'lipsync' ? 'lipsync' : (shownId === 'chop' ? 'chop' : 'results');
      const episodeRig = draft && (shownId === 'critiques' || shownId === 'lipsync' || (shownId === 'chop' && draft.kind === 'legacy')) &&
                         rigStepsFor(mode, GRX.rigOptions(draft)).length;
      const modeRig = shownId === 'gg-perform' && !!draft && draft.kind === 'groups' && draft.resolved;
      rigBtn.hidden = !(episodeRig || finaleRigKind() || modeRig);
    }
  }

  function start() {
    season = GRX.newSeason(Cast.getQueens(), Setup.get());
    rigOn = (season.settings.extras || []).indexOf('riggory') !== -1;
    draft = null;
    gpState = null;
    shownId = 'start';
    scenes = [];
    sceneIndex = 0;
    currentLog = null;
    episodeTag.textContent = '';
    drawScene({ id: 'start', kicker: 'GreenRoom', title: 'Your season begins',
                text: 'Press Continue to enter the Werk Room.' });
    updateButton();
  }

  // Show the next scene; when the episode is over, simulate the next one
  function next() {
    // Girl Groups: the groups are locked in when Continue is pressed on the selection screen
    if (shownId === 'gg-pick' && draft && !draft.resolved && gpComplete()) {
      draft = GRX.applyGroups(season, draft, gpState.teams, null, gpState.names);     // judging mode random unless chosen later
      rebuildKeepingPlace();
    }
    if (sceneIndex >= scenes.length) {
      if (season.finale) { Nav.go('setup'); return; }            // season over: back to setup
      if (season.done) {
        currentLog = GRX.runFinale(season);
        scenes = buildFinaleScenes(currentLog);
        sceneIndex = 0;
        episodeTag.textContent = 'The finale';
      } else {
        const d = GRX.prepareEpisode(season);
        if (d && (rigOn || d.kind === 'groups')) { draft = d; currentLog = previewLog(d); }   // recorded later (see below)
        else if (d) { draft = null; currentLog = GRX.commitEpisode(season, d); }
        else currentLog = null;
        scenes = buildScenes(currentLog);
        sceneIndex = 0;
        episodeTag.textContent = 'Episode ' + currentLog.episode;   // stays put, never fades
      }
    }
    const scene = scenes[sceneIndex++];
    // The result is final now: record it (regular: before 'shantay' / 'double-sashay', premiere: before 'winner')
    // Lip Sync Legacy: recorded only once the chop is final (the lipstick reveal, or the blocked premiere)
    const recordNow = draft && (draft.kind === 'legacy'
      ? (scene.id === 'chop-reveal' || scene.id === 'block')
      : (scene.id === 'shantay' || scene.id === 'double-sashay' || scene.id === 'winner'));
    if (recordNow) {
      currentLog = GRX.commitEpisode(season, draft);
      draft = null;
    }
    shownId = scene.id;
    drawScene(scene);
    updateButton();
  }

  function init() {
    // The Continue button on the setup screen starts the season
    const continueBtn = document.getElementById('cast-continue');

    // Red message under the cast hint, made here so index.html needn't change
    const errorBox = document.createElement('p');
    errorBox.className = 'cast-error';
    errorBox.id = 'cast-error';
    errorBox.setAttribute('role', 'alert');
    errorBox.hidden = true;
    document.getElementById('cast-hint').after(errorBox);

    function showError(text) { errorBox.textContent = text; errorBox.hidden = false; }
    function hideError() { errorBox.hidden = true; }

    // Clear the message as soon as the cast or a setting changes
    document.addEventListener('click', function (event) {
      if (!event.target.closest('#cast-continue')) hideError();
    });
    document.getElementById('settings').addEventListener('change', hideError);

    continueBtn.addEventListener('click', function () {
      // Some settings need a minimum cast size
      const settings = Setup.get();
      const rule = GRX_CONFIG.premieres && GRX_CONFIG.premieres[settings.premiere];
      const cast = Cast.getQueens().length;
      if (rule && rule.minCast && cast < rule.minCast) {
        showError('You must have at least ' + rule.minCast + ' queens in your cast to use the Split Premiere. ' +
                  'You have ' + cast + '. Add more queens or pick a different premiere.');
        return;
      }
      // Lip Sync Legacy needs a minimum cast too
      const LG = GRX_CONFIG.legacy;
      if (settings.format === 'lipsync-legacy' && LG && LG.minCast && cast < LG.minCast) {
        showError('You must have at least ' + LG.minCast + ' queens in your cast to use Lip Sync Legacy. ' +
                  'You have ' + cast + '. Add more queens or pick a different format.');
        return;
      }
      // The Talent Show extra needs a minimum cast too
      const X = GRX_CONFIG.talentShowExtra;
      if (X && (settings.extras || []).indexOf(X.id) !== -1 && cast < X.minCast) {
        showError('You must have at least ' + X.minCast + ' queens in your cast to use the Talent Show extra. ' +
                  'You have ' + cast + '. Add more queens or switch the Talent Show off.');
        return;
      }
      hideError();
      start();
      Nav.go('episode');
    });
    nextBtn.addEventListener('click', next);

    // Choose Outcome button (made here so index.html needn't change)
    rigBtn = document.createElement('button');
    rigBtn.className = 'btn small rig-btn';
    rigBtn.type = 'button';
    rigBtn.textContent = 'Choose Outcome';
    rigBtn.hidden = true;
    rigBtn.addEventListener('click', function () {
      if (shownId === 'gg-perform') { openGroupMode(); return; }
      const fk = finaleRigKind();
      if (fk) openFinaleRig(fk);
      else openRig(shownId === 'lipsync' ? 'lipsync' : (shownId === 'chop' ? 'chop' : 'results'));
    });
    nextBtn.before(rigBtn);
  }

  return { init: init, get: function () { return season; } };

})();
