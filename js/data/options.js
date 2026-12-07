/* ==========================================================================
   GreenRoom Simulator - data/options.js
   The season settings shown on the LEFT of the setup screen.
   They are recorded (Setup.get()) but don't change the season yet.

   Everything on the left panel is built from SETUP_OPTIONS below, so to add,
   remove or rename a setting you only edit this list. No other file changes.

   Each group looks like this:

     {
       id:       'format',          unique, lowercase, no spaces
       label:    'Format',          heading shown on screen
       type:     'single',          'single' = pick one, 'multi' = switch several on/off
       help:     'Short sentence',  optional, shown under the heading
       default:  'regular',         single only: the id picked at the start
       defaults: ['some-id'],       multi only: ids switched on at the start (optional)
       choices: [
         { id: 'regular', label: 'Regular', note: 'Optional small text' }
       ]
     }

   A choice can force other settings: add  forces: { groupId: value }  (a single
   group's id, or [] to switch every extra off). The forced groups are locked while
   that choice is picked, and put back when another choice is picked. Optional
   forcesNote: 'text'  is shown on the setup screen while it is forcing.

   A choice can be limited to certain formats: add  formats: ['regular']  (format
   ids). It is only shown while one of those formats is picked, and if it was
   picked when the format changes, the group goes back to its default. Leave
   formats out = shown for every format.

   A choice can also be limited to certain finales: add  finales: ['top4', 'crown']
   (finale ids). It stays visible but greyed out (showing blockedNote) and is dropped
   if picked when another finale is chosen. Menus with alwaysShow: true never hide.

   A choice can need a minimum cast: add  minCast: 10  (plus castNote: 'short text' to show
   under it in a menu). It stays visible but greyed out until the cast has that many
   queens. Clicking a greyed-out choice opens a popup with popupNote: 'text'.
   (Keep minCast in step with GRX_CONFIG in grx-config.js: legacy.minCast,
   premieres.split.minCast, talentShowExtra.minCast.)

   A choice can be locked while it is in development: add  locked: true  to it.
   It shows blurred with a lock icon, and clicking it opens a "coming soon"
   popup instead of selecting it. Delete the line to unlock it.

   Choice ids are what the simulation engine will read later, so keep them
   short and stable (changing an id later means changing the engine too).

   Not added yet (planned for later): a "Returning format" group and a
   "Twists" group. Twists would be a 'multi' group, for example:
     { id: 'twists', label: 'Twists', type: 'multi', defaults: [],
       choices: [ { id: 'some-twist', label: 'Some twist' } ] }

   Plain script (no modules): SETUP_OPTIONS is global.
   ========================================================================== */

'use strict';

const SETUP_OPTIONS = [

  {
    id: 'format',
    label: 'Format',
    type: 'single',
    help: 'The kind of season you are simulating.',
    default: 'regular',
    choices: [
      { id: 'regular',          label: 'Regular' },
      { id: 'lipsync-legacy',   label: 'Lip Sync Legacy', minCast: 10, popupNote: 'You need at least 10 queens in your cast to use Lip Sync Legacy.' },
      { id: 'lipsync-assassin', label: 'Lip Sync Assassin', locked: true }
    ]
  },

  {
    id: 'premiere',
    label: 'Premiere',
    type: 'single',
    help: 'How the season opens.',
    default: 'regular',
    choices: [
      { id: 'regular',          label: 'Regular Premiere' },
      { id: 'top2',             label: 'Top 2 Premiere',  formats: ['regular'] },
      { id: 'split',            label: 'Split Premiere',  minCast: 12, popupNote: 'You need at least 12 queens in your cast to use the Split Premiere.', formats: ['regular'] },
      { id: 'nonelim',          label: 'Non Elimination Premiere', formats: ['lipsync-legacy'] }
    ]
  },

  {
    id: 'finale',
    label: 'Finale',
    type: 'single',
    help: 'How the season ends.',
    default: 'top3',
    choices: [
      { id: 'top3',             label: 'Top 3 Finale' },
      { id: 'top4',             label: 'Top 4 Finale' },
      { id: 'crown',            label: 'Lip Sync For The Crown' }
    ]
  },

  {
    id: 'extras',
    label: 'Extras',
    type: 'multi',
    help: 'Optional extras. Everything here is off by default.',
    defaults: [],
    menus: [
      { id: 'challenges', label: 'Challenges',    help: 'Special challenges you can switch on.' },
      { id: 'finale',     label: 'Finale extras', help: 'Awards handed out at the finale.' },
      { id: 'twists',     label: 'Twists',        help: 'Twists that change how the season plays out.',
        alwaysShow: true, emptyNote: 'No twists are available with this format.' }
    ],
    choices: [
      { id: 'riggory',      label: 'User Riggory', note: 'Choose the outcome of each episode if you want to' },
      { id: 'talentshow',   label: 'Talent Show',        note: 'Needs 10+ queens', minCast: 10, castNote: 'Needs 10+ queens in your cast', popupNote: 'You need at least 10 queens in your cast to use the Talent Show.', formats: ['regular'], menu: 'challenges' },
      { id: 'goldenbalut',  label: 'Golden Balut',       note: 'One queen is guaranteed a finale spot', blockedNote: 'Must have a Top 4 or Lip Sync For The Crown finale', popupNote: 'Golden Balut needs a Top 4 or Lip Sync For The Crown finale.', formats: ['regular'], finales: ['top4', 'crown'], menu: 'twists' },
      { id: 'congeniality', label: 'Miss Congeniality',  note: 'Awarded to the most robbed queen',        menu: 'finale' },
      { id: 'goldenboot',   label: 'Golden Boot',        note: 'Awarded to the worst look of the season', menu: 'finale' }
    ]
  }

];
