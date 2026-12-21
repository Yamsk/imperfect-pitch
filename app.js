// The key game. Setup (filters, mic, camera) → guesses: a song's title and first line → a count-in, and you sing the
// line (the Turn; it locks the key by itself, or Space sooner) → Play starts the song just before that line → the
// Reveal lays the singer's line over yours as they sing it, and once it's sung the call and the Points land (or you
// call it first, Nailed it or Missed) → the next song. Whole line is the only mode (yam, 2026-12-16: "also lets remove the "note" toggle. only one mode now which is our whole line. no need for this melody check row."). The songs come from
// YouTube Music through the server (youtube.mjs), which reads the singer's line and the beat from each, and play in
// YouTube's own player beside the stage (the Embed: embed.js, since 2026-12-17). All of it on one 9:16 stage, so a
// screen recording is the reel.

import { TEXT } from './text.js';
import { pickTrack } from './lib/tracks.js';
import { PLAYLISTS, listedPlaylist, playlistAsked } from './lib/playlists.js';
import { parseLrc, openingLine, openingUntil, openingSpan, lineAt } from './lib/lrc.js';
import { Tracker, PITCH_NAMES, pitchClass, tonicName, transposeKey } from './lib/key.js';
import { readReveal, readTurn, turnStart, turnLength, turnPlan, duetAt, ringAt, TEMPO_FROM } from './lib/reveal.js';
import { SCORE, inScale, lineOf, stepsOf, scoreTurn } from './lib/score.js';
import { Queue } from './lib/ahead.js';
import { Waits, Bar } from './lib/progress.js';
import { Tone, clipOf, levelClip, takeLag, LINE, TAKE } from './lib/tone.js';
import { playedLine } from './lib/loudness.js';
import { Scorecard, JUICE, confettiOf } from './lib/card.js';
import { Burst } from './lib/burst.js';
import { Sfx } from './lib/sfx.js';
import { Metronome } from './lib/metronome.js';
import { openMic, openSynth, listen, level as micLevel, micDevices, record, audioSession } from './lib/audio.js';
import { LEVELS, LEVEL_RETRY, TIPS, levelOf, levelMax, levelLine, levelTotal, passes, isOpen, keepRun, levelNow, tipAt } from './lib/levels.js';
import { openCam, camDevices } from './lib/cam.js';
import { openPicked } from './lib/device.js';
import { Trail } from './lib/viz.js';
import { Embed, REFUSED, STATE, fixedLevel } from './lib/embed.js';
import { faderAt } from './lib/fader.js';
import { HOME, CARRY, isAddress, carryIn, carryOut } from './lib/address.js';
import { DEMO_TRACKS, DemoPlayer, demoOriginal } from './lib/demo.js';
import { Store, findReader, lineFor, spanKey, storedSpan } from './lib/store.js';

// The game's one address is localhost: YouTube's player refuses songs to a page at an IP address (address.js). Opened at
// one, the page moves there with its settings and Seen songs; there, it takes them in once (only the ones it hasn't).
const MOVING = isAddress(location.hostname);
if (MOVING) {
  let carry = '';
  try { carry = carryOut(localStorage); } catch { /* storage off: nothing to carry */ }
  location.replace(`${location.protocol}//${HOME}${location.port ? `:${location.port}` : ''}${location.pathname}${location.search}${carry}`);
} else if (location.hash.startsWith(CARRY)) {
  try { carryIn(location.hash, localStorage); } catch { /* storage off: nothing sticks */ }
  history.replaceState(null, '', `${location.pathname}${location.search}`);
}

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo'); // built-in songs, no YouTube
const SYNTH = params.get('demo') === 'synth'; // …and a synthetic singer in place of the mic
// On the Mac, the page is its server's (localhost), which reads the songs the Store hasn't got and keeps the Turns; away
// from it (the phone: GitHub Pages), the Mac's Reader through its Tunnel does the reading, when the Mac is on.
const LOCAL = location.hostname === HOME;
const PORTRAIT = matchMedia('(max-aspect-ratio: 5 / 6)'); // a phone held up: YouTube's box under the stage, the Volumes beside it (style.css)
const PATIENCE = 150; // ms the Reveal waits for its Original before it says it's still looking
const ON = ['playing', 'judged']; // the phases the track is on in: from Play to the next Guess
const SOUNDS = ['locked', ...ON]; // the phases a line may sound in (the singer's, Your line): from the Lock on
// s from Ready to the count's first click: at once, the time to read the song and get ready being yam's own now, till
// they press Ready (yam, 2026-12-16: "lets add a ready button after the song is revealed. so the user presses, and then instantly the countdown starts."). It was 2.5 s of "Get ready" by itself (yam, 2026-12-16: "the text is saying
// "listening" while the countdown happens. lets fix to something that makes more sense. give user time to prepare.").
const LEAD_IN = 0.1;
const BEFORE_LINE = 0.3; // s of Your line played before the count's end (before yam's Turn without a Count-in)
/** Where Your line plays from (yam's clock): BEFORE_LINE before the count's end, or before the singer comes in when that's
 * sooner (a pickup: the count ends on the line's 1, the singer's first note a beat before it, and yam's may be too). */
const lineFrom = turn => Math.min(turn.open ?? turn.start, turn.start) - BEFORE_LINE;
const DUET_WAIT = 1000; // ms Play waits for the Duet's voice (the recording stopping and decoding: 0.1-0.3 s), then plays the song alone

const $ = id => document.getElementById(id);
const stage = $('stage');
// The songs: from the Store first, else read by the Reader (web/lib/store.js); none for the demo
const songStore = new Store({ fetch: (...a) => fetch(...a), reader: DEMO ? null : LOCAL ? '' : findReader({ fetch: (...a) => fetch(...a) }), failure });

// Per-browser settings and the tracks already Seen, sung or skipped (localStorage; the game runs without it).
const store = {
  get(name, fallback) {
    try { return JSON.parse(localStorage.getItem(`keygame.${name}`)) ?? fallback; } catch { return fallback; }
  },
  set(name, value) {
    try { localStorage.setItem(`keygame.${name}`, JSON.stringify(value)); } catch { /* storage off: nothing sticks */ }
  },
};
// The looks (yam, 2026-12-19: "actually i also liked candy. so lets build candy + d. and maybe we can add theme dropdown so i
// can switch on phone to see which is better."): the first is the page as it was. Picked on setup (Theme), kept with the
// settings; the page's <head> sets the kept one before the first paint (`applyTheme` the rest).
const THEMES = ['classic', 'candy', 'device'];
// tab: setup's tab, the Levels or Free play (yam, 2026-12-20, the Levels: "lets do a couple of levels"); tips: 'done'
// once the Tips were seen (none yet: they run on the first song played)
const TABS = ['levels', 'free'];
const settings = { playlist: '', yearFrom: '', yearTo: '', genre: '', artist: '', pool: 'known', preroll: 1, gate: 0.01, micId: '', camId: '', title: TEXT.title, volumes: { song: 1, line: 1 }, theme: THEMES[0], tab: TABS[0], ...store.get('settings', {}) };
if (!THEMES.includes(settings.theme)) settings.theme = THEMES[0];
if (!TABS.includes(settings.tab)) settings.tab = TABS[0];
if (settings.camId === 'off') settings.camId = ''; // stored while the Cam could be off: it's always on now
delete settings.check; // stored while there were Melody check modes: Whole line is the only one now
const saveSettings = ({ ahead = true } = {}) => {
  store.set('settings', settings);
  if (ahead) prefetchSoon(); // other filters: other Guesses ahead
};
const seen = new Set(store.get('seen', []));
// How long each kind of wait takes in this browser, learnt, for the Progress bars (progress.js; yam, 2026-12-16: "also
// can we add a progress bar whenever loading occurs?"). A wait under WAIT_FLOOR ms was an answer the server had kept,
// not a lookup: not learnt.
const WAIT_FLOOR = 300;
const waits = new Waits(store.get('waits', {}));
const tookWait = (kind, since) => {
  const ms = performance.now() - since;
  if (ms >= WAIT_FLOOR && waits.took(kind, ms)) store.set('waits', waits);
};
const bars = { pick: new Bar($('pick-bar')), beat: new Bar($('beat-bar')), playlist: new Bar($('playlist-bar')) };
const remember = id => {
  seen.delete(id);
  seen.add(id);
  store.set('seen', [...seen].slice(-1000));
};

const game = {
  phase: 'setup', // setup · loading · listening · locked · playing · judged
  guess: null, // { track, lines, first, opening, span, key, note, verdict, original, stop }
  ahead: [], // the next Guesses, picked while this one plays (or on the setup screen): { filters, promise, guess }
  played: new Set(), // this Game's tracks: none comes twice
  reveal: null, // this play's Reveal, once the singer comes in (a token); null before
  points: 0, // the Game's Score: its Turns' points
  input: null,
  stopListening: null,
  tracker: new Tracker(),
  player: null,
  line: -2,
  demo: 0,
  tone: new Tone(),
  metronome: new Metronome(), // the count-in and the click under the Turn (Whole line)
  sfx: new Sfx(), // the Scorecard's ticks and the call's sting
  card: null, // the Scorecard (boot)
  listening: null, // this Listening (a token): a count-in still waiting for its Original checks it's still the one
  take: null, // the recording under way (Whole line): { started, stop }
  tick: null, // the last click the ring kicked on
  mic: [], // every frame the mic gave this Listening: { t, rms, midi } (midi null unvoiced), kept with the Turn
  cam: null, // the Cam's stream, while it's on
  camAsk: null, // the Cam being opened (a token, till it's on or failed): a pick made meanwhile wins
  starting: false, // a Game starting (Start, a Level's row, Try again): one at a time
  level: null, // the Level being played (levels.js LEVELS), null in Free play
  levelAt: 0, // its song on screen (the index in its songs)
  levelPoints: [], // its songs' Points, by index (a song skipped, or with no call, 0)
  levelGuesses: [], // its songs' Guesses, each made once a run: { promise, guess }
  goal: false, // the Level's goal on screen, as it starts
  goalTimer: 0,
  tips: null, // the next Tip to show (levels.js TIPS' index), null when they're off
  stamped: null, // the Guess whose Scorecard has stamped its call (the last Tip waits for it)
};
const trail = new Trail($('trail'));

// ---------- small UI helpers ----------

function setPhase(phase) {
  game.phase = phase;
  stage.dataset.phase = phase;
  stage.dataset.screen = phase === 'setup' ? 'setup' : 'game';
  for (const el of document.querySelectorAll('[data-phases]')) el.classList.toggle('shown', el.dataset.phases.split(' ').includes(phase)); // the page's: the Volumes leave the stage on a phone
  if (!SOUNDS.includes(phase) && game.tone.sounding) {
    game.tone.stop();
    renderTone();
  }
  renderTip();
}

/** Replays a one-shot CSS animation. */
function kick(el, cls = 'kick') {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3500);
}

function fail(err) {
  console.error(err);
  if (err?.name === 'NotAllowedError') return toast(TEXT.micBlocked);
  toast(err?.message || String(err));
}

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const sliderToGate = v => 10 ** (-3.3 + (2.3 * v) / 100);
const gateToSlider = gate => Math.round(((Math.log10(gate) + 3.3) / 2.3) * 100);

// ---------- setup ----------

function applyText() {
  for (const el of document.querySelectorAll('[data-text]')) el.textContent = TEXT[el.dataset.text];
  for (const el of document.querySelectorAll('[data-placeholder]')) el.placeholder = TEXT[el.dataset.placeholder];
  for (const el of document.querySelectorAll('[data-label]')) {
    el.setAttribute('aria-label', TEXT[el.dataset.label]); // an icon button's name
    el.title = TEXT[el.dataset.label];
  }
  $('help').replaceChildren(...TEXT.help.map(text => Object.assign(document.createElement('span'), { textContent: text })));
  // The synthetic singer needs no mic.
  $('mic-field').hidden = SYNTH;
  $('gate-field').hidden = SYNTH;
}

function bindSetup() {
  const fields = { playlist: 'playlist', 'year-from': 'yearFrom', 'year-to': 'yearTo', genre: 'genre', artist: 'artist' };
  $('playlists').replaceChildren(...PLAYLISTS.map(p => Object.assign(document.createElement('option'), { value: p.title, label: TEXT.playlistOption(p) })));
  for (const [id, name] of Object.entries(fields)) {
    const el = $(id);
    el.value = settings[name];
    el.addEventListener('input', () => {
      settings[name] = el.value.trim();
      saveSettings({ ahead: false });
      renderFilters();
    });
    // the Guesses ahead once it's typed (Return, Done, or leaving it), not for every letter (yam, 2026-12-18: the phone
    // asked for "blonde redh"'s songs, a pause mid-name, and picked from them)
    el.addEventListener('change', () => prefetchSoon());
  }
  // the years are typed: no button a decade (yam, 2026-12-16: "remove the buttons for each "60s" "70s" etc. just type manually.")
  for (const b of $('pool').children) {
    b.textContent = TEXT.pools[b.dataset.pool];
    b.addEventListener('click', () => {
      settings.pool = b.dataset.pool;
      saveSettings();
      renderPool();
    });
  }
  const preroll = $('preroll');
  preroll.value = settings.preroll;
  preroll.addEventListener('input', () => {
    settings.preroll = Number(preroll.value);
    saveSettings();
    renderPreroll();
  });
  const gate = $('gate');
  gate.value = gateToSlider(settings.gate);
  gate.addEventListener('input', () => {
    settings.gate = sliderToGate(Number(gate.value));
    saveSettings();
    renderGate();
  });
  $('mic').addEventListener('change', e => {
    settings.micId = e.target.value;
    saveSettings();
    game.input?.close();
    game.input = null;
  });
  $('camera').addEventListener('change', e => {
    settings.camId = e.target.value;
    store.set('settings', settings);
    openCamera();
  });
  const theme = $('theme');
  theme.replaceChildren(...THEMES.map(name => Object.assign(document.createElement('option'), { value: name, textContent: TEXT.themes[name] })));
  theme.value = settings.theme;
  theme.addEventListener('change', () => {
    settings.theme = theme.value;
    store.set('settings', settings);
    applyTheme();
  });
  $('forget').addEventListener('click', () => {
    seen.clear();
    store.set('seen', []);
    renderForget();
  });
  $('start').addEventListener('click', start);
  // the tabs: the Levels, Free play (its filters' Guesses picked ahead only there: a Level's songs are the Store's)
  for (const b of $('tabs').children) {
    b.addEventListener('click', () => {
      settings.tab = b.dataset.tab;
      store.set('settings', settings);
      renderTab();
      if (settings.tab === 'free') prefetchSoon();
    });
  }
  // How to play: the Tips again, on Level 1
  $('how-to').addEventListener('click', () => {
    delete settings.tips;
    store.set('settings', settings);
    game.tips = 0;
    startLevel(LEVELS[0].id);
  });

  const title = $('title');
  title.textContent = settings.title || TEXT.title;
  document.title = title.textContent;
  title.addEventListener('input', () => {
    settings.title = title.textContent.trim();
    saveSettings();
    document.title = settings.title || TEXT.title;
  });
  title.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      title.blur();
    }
  });
}

/**
 * The look picked (`settings.theme`, THEMES): on the page (`data-theme`, style.css), in Safari's bars (theme-color: the
 * page's own background), the chart's colours read again (viz.js), and the lyric fitted again in its letters.
 */
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
  trail.colors = null;
  fitLyric();
  document.fonts?.ready.then(() => fitLyric());
}

function renderSetup() {
  renderTab();
  renderLevels();
  renderPool();
  renderPreroll();
  renderGate();
  renderFilters();
  renderForget();
  renderMics();
  renderCams();
}

/** Setup's tab on screen: the Levels or Free play (style.css hides the other's parts). */
function renderTab() {
  $('setup').dataset.tab = settings.tab;
  for (const b of $('tabs').children) {
    const on = b.dataset.tab === settings.tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
}

/**
 * The Levels' list: each Level a row to press (its name, its songs and pass mark, the best kept), one not open yet
 * dimmed; then the one after the last so far, coming soon.
 */
function renderLevels() {
  const kept = store.get('levels', {});
  const row = ({ n, name, about, state }) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'level-row', disabled: state === 'locked' || state === 'soon' });
    b.dataset.state = state;
    const num = Object.assign(document.createElement('span'), { className: 'num', textContent: String(n) });
    const text = Object.assign(document.createElement('span'), { className: 'about' });
    text.append(Object.assign(document.createElement('b'), { textContent: name }));
    if (about) text.append(Object.assign(document.createElement('small'), { textContent: about }));
    b.append(num, text, Object.assign(document.createElement('span'), { className: 'arrow' }));
    const li = document.createElement('li');
    li.append(b);
    return { li, b };
  };
  const rows = LEVELS.map(level => {
    const best = kept[level.id]?.best;
    const state = kept[level.id]?.passed ? 'passed' : isOpen(level.id, kept) ? 'open' : 'locked';
    const about = [TEXT.levelAbout(level.songs.length, level.pass), best ? TEXT.levelBest(best) : ''].filter(Boolean).join(' · ');
    const { li, b } = row({ n: level.id, name: TEXT.levelName(level.id, TEXT.levelNames[level.id] ?? ''), about, state });
    b.addEventListener('click', () => startLevel(level.id));
    return li;
  });
  const after = LEVELS.at(-1).id + 1;
  rows.push(row({ n: after, name: TEXT.levelSoon(after), state: 'soon' }).li);
  $('level-list').replaceChildren(...rows);
}
function renderPool() {
  for (const b of $('pool').children) b.classList.toggle('on', b.dataset.pool === settings.pool);
}
function renderPreroll() {
  $('preroll-out').textContent = `${Number(settings.preroll).toFixed(1)} s`;
}
function renderGate() {
  $('level').style.setProperty('--gate', (gateToSlider(settings.gate) / 100).toFixed(3));
}
function renderForget() {
  $('forget').textContent = TEXT.forget(seen.size);
  $('forget').disabled = !seen.size;
}
/**
 * An artist's songs come from their song search: the years and the genre don't apply, so they dim. A Playlist's songs
 * are its own: the years, the genre and the artist don't apply (yam, 2026-12-16: "can we send another agent to add some playlists so users can choose from more easily?(for example top indie hits 2015 etc. but not made up, things that youtube music already has)"), so they dim; under it, the playlist it's using.
 */
function renderFilters() {
  stage.dataset.artist = settings.artist ? 'on' : 'off';
  stage.dataset.playlist = settings.playlist ? 'on' : 'off';
  renderPlaylist();
}
/** Under the Playlist: the one it's using (for a name typed, the one YouTube Music found), that it's looking, or that there's none. */
function renderPlaylist() {
  const out = $('playlist-out');
  const asked = playlistAsked(settings.playlist);
  const state = asked ? playlistState(asked) : null;
  out.dataset.state = state?.missing ? 'missing' : '';
  setText(out, !state ? '' : state.used ? TEXT.playlistUsed(state.used.title, state.used.count) : state.missing ? TEXT.noPlaylist : state.looking ? TEXT.playlistLooking : '');
}
const playlistsAsked = new Map(); // the Playlist asked for (catalogKey) → { used: { id, title, by, count } }, { missing: true } or { looking: true }
/** What's known of the Playlist asked for: a listed one at once, else what the server said (null: not asked yet). */
function playlistState(asked) {
  return playlistsAsked.get(JSON.stringify(['playlist', asked])) ?? (listedPlaylist(asked) ? { used: listedPlaylist(asked) } : null);
}
async function renderMics() {
  if (SYNTH || !navigator.mediaDevices?.enumerateDevices) return;
  const mics = (await micDevices().catch(() => [])).filter(m => m.deviceId && m.deviceId !== 'default');
  const select = $('mic');
  select.replaceChildren(new Option(TEXT.defaultMic, ''), ...mics.map((m, i) => new Option(m.label || `${TEXT.mic} ${i + 1}`, m.deviceId)));
  select.value = mics.some(m => m.deviceId === settings.micId) ? settings.micId : '';
}
async function renderCams() {
  const cams = navigator.mediaDevices?.enumerateDevices ? (await camDevices().catch(() => [])).filter(c => c.deviceId && c.deviceId !== 'default') : [];
  const select = $('camera');
  select.replaceChildren(new Option(TEXT.defaultCam, ''), ...cams.map((c, i) => new Option(c.label || `${TEXT.camera} ${i + 1}`, c.deviceId)));
  select.value = cams.some(c => c.deviceId === settings.camId) ? settings.camId : '';
}

function renderChips() {
  if (game.level) return renderLevelChips();
  const chips = [];
  const from = Number(settings.yearFrom) || null;
  const to = Number(settings.yearTo) || null;
  const asked = playlistAsked(settings.playlist);
  if (asked) chips.push(playlistState(asked)?.used?.title ?? settings.playlist); // the Playlist's songs: no other filter applies
  else if (settings.artist) chips.push(settings.artist); // the years and the genre don't apply to an artist's songs
  else {
    if (from && to && from % 10 === 0 && to === from + 9) chips.push(`${String(from).slice(2)}s`);
    else if (from && to) chips.push(from === to ? `${from}` : `${Math.min(from, to)}–${Math.max(from, to)}`);
    else if (from || to) chips.push(from ? `${from}+` : `–${to}`);
    if (settings.genre) chips.push(settings.genre);
  }
  chips.push(TEXT.pools[settings.pool] ?? '');
  if (DEMO) chips.push(TEXT.demo);
  $('chips').replaceChildren(...chips.filter(Boolean).map(text => Object.assign(document.createElement('span'), { textContent: text })));
}

/** In a Level, its chips: its name, and a pip a song (sung: Nailed it's colour or a miss's; the one on screen ringed). */
function renderLevelChips() {
  const name = Object.assign(document.createElement('span'), { textContent: TEXT.levelName(game.level.id, TEXT.levelNames[game.level.id] ?? '') });
  const pips = Object.assign(document.createElement('span'), { className: 'pips' });
  pips.append(...game.level.songs.map((_, i) => {
    const pip = document.createElement('i');
    const points = game.levelPoints[i];
    pip.dataset.state = Number.isFinite(points) ? (points >= SCORE.pass ? 'hit' : 'miss') : i === game.levelAt ? 'now' : '';
    return pip;
  }));
  $('chips').replaceChildren(name, pips);
}

function renderScore(bump = true) {
  $('points').textContent = TEXT.points(game.points);
  if (bump) kick($('score'));
}

// ---------- the game ----------

/** The song player: YouTube's own (the Embed, ready before Start can be pressed: `openYouTube`), or in the demo a
 * silent clock. */
function ensurePlayer() {
  game.player ??= DEMO ? new DemoPlayer() : new Embed({ player: game.youtube, tell: youtubeTold });
  game.player.setVolume(settings.volumes);
  return game.player;
}

/**
 * YouTube's own player, beside the stage (index.html #youtube; yam, 2026-12-16: "lets try the youtube embedded and if
 * it works on the mac itll work on the iphone same right?", then of the Embed test's page of its own, 2026-12-17:
 * "there was no ui. no piano roll and chart, no lyrics."): every song plays in it, nothing of it pulled to the page.
 * Start waits till it's ready (~1 s as the page opens). Its events go to the Embed.
 */
function openYouTube() {
  $('start').disabled = true;
  $('youtube').hidden = false;
  dockVolumes();
  const make = () => {
    const player = new YT.Player('youtube-player', {
      width: '100%', height: '100%',
      playerVars: { playsinline: 1, rel: 0, iv_load_policy: 3, fs: 0, disablekb: 1 },
      events: {
        onReady: () => {
          game.youtube = player;
          $('start').disabled = false;
        },
        onStateChange: e => youtubeChanged(e.data),
        onError: e => game.player?.failed?.(e.data),
        onAutoplayBlocked: () => game.player?.blocked?.(), // a phone won't let it play by itself (no go-ahead yet)
      },
    });
  };
  if (window.YT?.Player) return make();
  window.onYouTubeIframeAPIReady = make;
  const api = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' });
  api.onerror = () => fail(new Error(TEXT.youtubeDown));
  document.head.append(api);
  // a click on YouTube's player takes the keys into its frame: they come back to the game (Space, Enter, Y, N…)
  window.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement?.closest?.('#youtube')) document.activeElement.blur();
  }));
}

/**
 * YouTube's player changed state, by the Embed or by its own buttons: the Embed follows. Its own play counts as Play
 * from the Lock on; before the Lock it's paused at once (nothing of a track plays before Play: yam, 2026-12-15, "it
 * should only state the song. i should then GUESS myself. rn its playing it right away."; a phone's first play may
 * have to be a tap on it).
 */
function youtubeChanged(state) {
  const player = game.player;
  if (player?.allowing) return void player.changed(state); // the go-ahead's own start: the Embed stops it
  if (state === STATE.playing && player && !player.playing) {
    if (game.phase === 'locked') {
      game.youtube.pauseVideo(); // from where the tap played it: Play's start point instead
      return void play();
    }
    if (!ON.includes(game.phase)) return void game.youtube.pauseVideo();
  }
  player?.changed(state);
}

/**
 * YouTube's word on the go-ahead and its plays (the Embed's `tell`): an ad it plays first stops the count if it's on
 * (an ad sounding through yam's Turn would be in the recording), and Ready waits till it's over (yam, 2026-12-17: "ok
 * its working pretty good excepet the ads which are insnae."); a play the phone won't let start by itself asks for a
 * tap on YouTube's own play button.
 */
function youtubeTold(what) {
  if (what === 'ad') {
    if (game.phase === 'listening') getReady(); // the count and the take dropped
    return adFirst(true);
  }
  if (what === 'blocked' && game.phase === 'playing') toast(TEXT.tapYouTube);
  adFirst(false);
}

/** Ready waits while YouTube's ad plays first. */
function adFirst(on) {
  game.adFirst = on;
  $('ready').disabled = on;
  setText($('ready'), on ? TEXT.adFirst : TEXT.ready);
}

/** Free play's Start: a Game of the filters' songs. */
const start = () => begin(null);

/** A Level's row (or Try again at its end): its songs in order, one take each, its Score against its pass mark. */
const startLevel = id => begin(levelOf(id));

/**
 * A Game starts: Free play's (level null), or a Level's. Inside the click: the player, the click and the Scorecard's
 * sounds are woken by it. The Tips run on it while they haven't been seen.
 */
async function begin(level) {
  if (!DEMO && !game.youtube) return; // YouTube's player not ready yet (Start waits for it)
  ensurePlayer().activate(); // inside the click: lets the player make sound
  game.metronome.wake(); // …and the click
  game.sfx.wake(); // …and the Scorecard's sounds
  if (!['setup', 'result'].includes(game.phase) || game.starting) return; // one start at a time (Enter twice, a double click)
  game.starting = true;
  $('start').disabled = true;
  try {
    if (!game.cam && !game.camAsk) openCamera(); // not on yet (its ask passed by on load)
    if (!SYNTH && !game.input) game.input = await openPicked(openMic, settings.micId); // the picked mic gone: the browser's own
    renderMics(); // device names show once the mic is allowed
    enterLevel(level);
    game.points = 0;
    game.played = new Set();
    renderScore(false);
    if (settings.tips !== 'done' && game.tips == null) game.tips = 0;
    await nextGuess();
  } catch (err) {
    fail(err);
    if (game.phase === 'result') toSetup();
  } finally {
    game.starting = false;
    $('start').disabled = false;
  }
}

/**
 * The Level being played, or none (Free play): its run from its first song, Retry only before the song plays (a
 * second take after hearing the singer would copy them: `LEVEL_RETRY`), its mark beside the Score, its goal up.
 */
function enterLevel(level) {
  game.level = level;
  game.levelAt = 0;
  game.levelPoints = [];
  game.levelGuesses = [];
  game.stamped = null;
  stage.dataset.level = level ? 'on' : 'off';
  $('retry').dataset.phases = (level ? LEVEL_RETRY : ['listening', 'locked', ...ON]).join(' ');
  setText($('mark'), level ? TEXT.levelMark(level.pass) : '');
  if (level) showGoal(level);
  else hideGoal();
}

/** The Level's goal as it starts ("Level 1 · 5 songs", "Score 150 to pass"), over the Cam: gone once its first song
 * has been on screen GOAL_MS, or at a tap, or at Ready. */
const GOAL_MS = 2600;
function showGoal(level) {
  setText($('goal-name'), TEXT.levelGoal(level.id, level.songs.length));
  setText($('goal-pass'), TEXT.levelGoalPass(level.pass));
  clearTimeout(game.goalTimer);
  game.goal = true;
  $('goal').classList.add('on');
  renderTip();
}
function hideGoal() {
  clearTimeout(game.goalTimer);
  if (!game.goal) return;
  game.goal = false;
  $('goal').classList.remove('on');
  renderTip();
}

/** The Tip for now (levels.js `tipAt`), or null. */
const tipNow = () => tipAt({ step: game.tips, phase: game.phase, stamped: !!game.guess && game.stamped === game.guess, goal: game.goal });

/** The Tip for now on screen over what it's about, or none. */
function renderTip() {
  const el = $('tip');
  const name = tipNow();
  el.classList.toggle('on', !!name);
  if (!name || el.dataset.tip === name) return;
  el.dataset.tip = name;
  setText(el, TEXT.tips[name]);
  kick(el);
}

/** On to the next Tip (a tap on one); past the last, they're seen: never again unless asked (How to play). */
function nextTip() {
  if (game.tips == null) return;
  game.tips++;
  if (game.tips >= TIPS.length) {
    game.tips = null;
    settings.tips = 'done';
    store.set('settings', settings);
  }
  delete $('tip').dataset.tip;
  renderTip();
}

const filtersKey = () => JSON.stringify([settings.playlist, settings.yearFrom, settings.yearTo, settings.genre, settings.artist, settings.pool]);
const startMs = guess => Math.max(0, Math.round((guess.first.time - settings.preroll) * 1000));

/** A song's timed lines and the line its Guess sings (`openingLine`: at its Peak, its most replayed moment, `peak`). */
function parseLyrics(synced, { title, artist, peak = null }) {
  const lines = parseLrc(synced);
  const first = openingLine(lines, { title, artist, peak });
  return first ? { lines, first } : null;
}

const catalogs = new Map(); // the filters' songs, once per page (the server keeps them for its run too)
/**
 * What the catalog depends on: the Playlist's songs ignore every filter, an artist's the years and the genre; the Pool
 * is picked from it here.
 */
const catalogKey = () => {
  const asked = playlistAsked(settings.playlist);
  if (asked) return JSON.stringify(['playlist', asked]);
  return JSON.stringify(settings.artist ? ['', '', '', settings.artist.toLowerCase()] : [settings.yearFrom, settings.yearTo, settings.genre.toLowerCase(), '']);
};

/** The filters' songs, best first (the server's `catalogFor`), or the Playlist's (its `playlistSongs`: which one it used, said under it). */
function catalogFor() {
  const key = catalogKey();
  if (!catalogs.has(key)) {
    const asked = playlistAsked(settings.playlist);
    if (asked && !listedPlaylist(asked)) {
      playlistsAsked.set(key, { looking: true });
      renderPlaylist();
    }
    const filters = asked ? { playlist: asked } : { yearFrom: settings.yearFrom, yearTo: settings.yearTo, genre: settings.genre, artist: settings.artist };
    const songs = songStore.catalog(filters).then(body => {
      if (asked) {
        if (body.playlist) playlistsAsked.set(key, { used: body.playlist });
        else playlistsAsked.delete(key); // the songs read (no Reader): nothing looked up
        renderPlaylist();
        renderChips();
      }
      if (body.offline) offline(body.resting);
      return body.songs;
    }, err => {
      if (asked) {
        if (err?.missing) playlistsAsked.set(key, { missing: true });
        else playlistsAsked.delete(key); // asked again next time
        renderPlaylist();
      }
      throw err;
    });
    // asked again next time; not a name YouTube Music has no playlist for (the look-ahead's picks would each look it up)
    songs.catch(err => { if (!err?.missing && catalogs.get(key) === songs) catalogs.delete(key); });
    catalogs.set(key, songs);
    if (asked && !listedPlaylist(asked)) { // looked up on YouTube Music: a Progress bar under the field
      const since = performance.now(), wait = bars.playlist.wait(waits.expected('playlist'));
      songs.then(() => { tookWait('playlist', since); bars.playlist.done(wait); }, () => bars.playlist.stop(wait));
    }
  }
  return catalogs.get(key);
}

/**
 * Says once a page that only songs read before are played: no Reader (the Mac off, or away from it with no Tunnel), or
 * it has read its songs for today (`resting`).
 */
function offline(resting) {
  if (game.saidOffline) return;
  game.saidOffline = true;
  toast(resting ? TEXT.resting : TEXT.offline);
}

/**
 * The server's failure as the page says it: YouTube's bot check refusing songs (`blocked`: the picking stops there, as
 * every song would be refused; yam, 2026-12-16: "can we fix the yt blocking since this is the most urgent and basically
 * the whole app??"), else YouTube Music out of reach.
 */
async function failure(res) {
  const body = await res.json().catch(() => ({}));
  if (body.missing) return Object.assign(new Error(TEXT.noPlaylist), { missing: true }); // a Playlist name YouTube Music has none for
  return body.blocked ? Object.assign(new Error(TEXT.blocked), { blocked: true }) : new Error(TEXT.songsDown);
}

/**
 * A catalog song as a Track, with its Opening: from the Store (read before), else read by the Reader (found, pulled
 * whole, its timed lyrics); null when it can't be one. With no Reader, only a song whose Opening's Original is stored.
 */
async function prepare(song) {
  const found = await songStore.track(song);
  if (!found) return null;
  const { track, synced, originals, stored } = found;
  const lyrics = parseLyrics(synced, { title: track.title, artist: track.mainArtist, peak: track.peak });
  if (!lyrics) {
    release(track, { pulled: !stored }); // no sung line to show
    songStore.miss(song);
    return null;
  }
  // with no Reader to read its Original: a song read before the Peak sings its first line (`lineFor`)
  const first = lineFor(lyrics.lines, { title: track.title, artist: track.mainArtist, peak: track.peak, originals, reader: (await songStore.readerNow()) != null });
  return first ? { track, lyrics: { ...lyrics, first }, originals, stored } : null;
}

/**
 * A Track's audio let go, in the page and by the Reader (its file deleted): its Guess is over, or it was passed over.
 * pulled = the Reader may hold its song (read now, or its Original looked up); a song from the Store alone holds none.
 */
function release(track, { pulled = true } = {}) {
  if (DEMO || !track?.video) return;
  game.player?.release?.(track);
  if (pulled) songStore.ask(`/api/audio?video=${encodeURIComponent(track.video)}`, { method: 'DELETE' }).catch(() => {});
}

// catalogKey: the catalog song it was picked from, so the picks after it (and the Game) leave that out before making a
// Track of it again (pickTrack's `song`)
// originals = the song's Originals in the Store, by their span (`spanKey`); stored = the song came from the Store
// span: as its line was read when no Reader can read it again (`lineFor`), else the Opening's now (`OPENING`)
const makeGuess = (track, { lines, first }, catalogKey = null, { originals = {}, stored = false } = {}) => {
  const span = first.span ?? openingSpan(lines, first);
  return { track, catalogKey, lines, first, opening: openingUntil(lines, first, span.end), span, originals, stored, key: null, verdict: null };
};

/** The videos the Guesses hold, on screen and picked ahead: a pick never lets one go (its file would go from under it). */
const held = () => new Set([game.guess, ...game.ahead.map(a => a.guess)].filter(Boolean).map(g => g.track.video));

/**
 * A Guess for the filters (`filters`, the ones it's picked for): never one of this Game's, or one picked ahead (`also`).
 * Once they've changed (a name still being typed), it tries no more songs for them.
 */
async function pickGuess(also = [], filters = filtersKey()) {
  const live = () => filtersKey() === filters;
  if (DEMO) {
    const track = DEMO_TRACKS[game.demo++ % DEMO_TRACKS.length];
    return makeGuess(track, parseLyrics(track.synced, track));
  }
  const played = also.length ? new Set([...game.played, ...also]) : game.played;
  if (!live()) return null;
  const [catalog, missed] = await Promise.all([catalogFor(), songStore.missed()]);
  const kept = playlistAsked(settings.playlist) ? { pool: settings.pool } : settings; // a Playlist's songs: no years to keep to
  const found = await pickTrack({ catalog, filters: kept, prepare, discard: f => release(f.track, { pulled: !f.stored }), keep: held(), seen, played, missed, live });
  return found && makeGuess(found.track, found.lyrics, found.song?.key, found);
}

/**
 * How many Guesses are picked ahead, their Originals looked up one after another while yam plays (yam, 2026-12-16:
 * "the beat isnt so fast.. still takes around 6 seconds.. lets do as much cacheing for the upcmoming songs as we
 * can"): a lookup takes ~6-8 s, a Guess sung ~15-20 s, so after the first few, the count-in starts as a Guess shows,
 * Skips too. From the setup screen on, so the first is ready at Start.
 */
const AHEAD = 3;
const lookups = new Queue(1); // one Original lookup at a time, the Guess on screen first (ahead.js)

/** The songs the Guesses picked ahead hold (their Tracks and catalog songs): no pick takes them again. */
const pickedAhead = () => game.ahead.flatMap(a => (a.guess ? [a.guess.track.id, a.guess.catalogKey] : [])).filter(Boolean);

/** Keeps AHEAD Guesses picked for the filters, one pick after another (each knows the ones before it). */
function prefetch() {
  const filters = filtersKey();
  for (const u of game.ahead) if (u.filters !== filters) u.promise.then(drop, () => {}); // other filters: no use
  game.ahead = game.ahead.filter(u => u.filters === filters);
  while (game.ahead.length < AHEAD) {
    const before = game.ahead.at(-1)?.promise ?? Promise.resolve(null);
    const u = { filters, guess: null };
    u.promise = before.catch(() => null).then(() => {
      u.since = performance.now(); // its pick's start, for the Progress bar
      return pickGuess(pickedAhead(), filters);
    });
    u.promise.then(guess => {
      u.guess = guess;
      if (guess) {
        tookWait('pick', u.since);
        lookUpOriginal(guess);
      }
      preloadNext();
    }, () => {}); // a failed look-ahead is tried again at Next
    game.ahead.push(u);
  }
}

/**
 * The next Guess's song, fetched and decoded while this one goes (yam, 2026-12-16: "also buffer the next song while the current isgoing."): its Play
 * starts at once. Once a Guess is on screen (the player woken by a click), after its own song's in; one ahead.
 */
function preloadNext() {
  const next = game.level ? game.levelGuesses[game.levelAt + 1]?.guess : game.ahead[0]?.guess; // in a Level, its next song
  if (DEMO || !next || !game.guess || game.phase === 'setup') return;
  game.player.preload(next.track);
}

/** On the setup screen, once the filters stop changing: the Guesses ahead for them. */
function prefetchSoon() {
  clearTimeout(game.soon);
  game.soon = setTimeout(() => {
    if (game.phase === 'setup' && settings.tab === 'free') prefetch(); // the Levels' songs are the Store's: none to pick
  }, 1200);
}

/**
 * The next Guess: the first picked ahead for these filters (dropping any for others), else one picked now. since =
 * when its pick started, for the Progress bar (one begun ahead shows how far along it is). One ahead that came back
 * with nothing (its filters changed while it picked and then came back, or every song it tried was missed) is picked
 * again now, past the songs missed since.
 */
function upcoming() {
  const filters = filtersKey();
  while (game.ahead.length) {
    const u = game.ahead.shift();
    if (u.filters === filters) return { promise: u.promise.then(guess => guess ?? pickGuess(pickedAhead()), () => pickGuess(pickedAhead())), since: u.since };
    u.promise.then(drop, () => {});
  }
  const since = performance.now(), promise = pickGuess();
  promise.then(guess => guess && tookWait('pick', since), () => {});
  return { promise, since };
}

async function nextGuess() {
  stopListening();
  dropTake();
  game.card.clear();
  drop(game.guess);
  game.player?.pause().catch(() => {});
  setPhase('loading');
  renderChips();
  const level = game.level, at = game.levelAt;
  const pick = level ? levelPick() : upcoming();
  const wait = bars.pick.wait(waits.expected('pick'), pick.since); // under Picking a song…
  let guess;
  try {
    guess = await pick.promise;
  } catch (err) {
    bars.pick.stop(wait);
    fail(err);
    return toSetup();
  }
  bars.pick.done(wait);
  if (game.phase !== 'loading' || game.level !== level || game.levelAt !== at) return; // went back to setup meanwhile
  if (!guess && level) { // a Level's song the Store can't give now (its words gone): the Level goes on without it
    console.warn(`Level ${level.id}: its song ${at + 1} (${level.songs[at].video}) couldn't be made a Guess: passed over`);
    return levelNext();
  }
  if (!guess) {
    toast(game.played.size ? TEXT.noNewTracks : TEXT.noTracks);
    return toSetup();
  }
  game.guess = guess;
  game.played.add(guess.track.id);
  if (guess.catalogKey) game.played.add(guess.catalogKey); // its catalog song too, so it isn't made a Track again
  if (!DEMO) remember(guess.track.id); // Seen once shown, sung or skipped; demo tracks never count
  showGuess(guess); // the title and the Opening only: nothing of the track plays before Play
  if (!DEMO) game.player.load(guess.track).catch(() => {}); // fetched and decoded while yam sings, silent (Play says if it failed)
  lookUpOriginal(guess, { now: true });
  if (level) levelGuess(at + 1); // the Level's next song, made ahead (its song preloaded once it's in)
  else prefetch();
  preloadNext(); // its song, after this one's
  getReady();
}

/** A Level's song on screen next: its Guess, made ahead or now. */
function levelPick() {
  const since = performance.now(), ahead = levelGuess(game.levelAt);
  return { promise: ahead ? ahead.promise : Promise.resolve(null), since };
}

/**
 * A Level's song as a Guess, once a run (the next one is made while this one's sung): from the Store, its line the
 * span it was read at (levels.js `levelLine`), so its Original is the Store's; in the demo, the demo's songs in turn.
 * Null past its last song. One that failed (LRCLIB out of reach) is made again at its turn.
 */
function levelGuess(i) {
  const level = game.level;
  if (!level || i >= level.songs.length) return null;
  const made = game.levelGuesses;
  if (!made[i]) {
    const u = { guess: null };
    u.promise = makeLevelGuess(level, i).then(guess => {
      u.guess = guess;
      if (guess && game.level === level) {
        lookUpOriginal(guess); // the Store's: at once
        preloadNext();
      }
      return guess;
    });
    u.promise.catch(() => { if (made[i] === u) made[i] = null; });
    made[i] = u;
  }
  return made[i];
}

async function makeLevelGuess(level, i) {
  if (DEMO) {
    const track = DEMO_TRACKS[i % DEMO_TRACKS.length];
    return Object.assign(makeGuess(track, parseLyrics(track.synced, track)), { levelAt: i });
  }
  const song = level.songs[i];
  const found = await songStore.stored(song.video);
  const lines = found ? parseLrc(found.synced) : [];
  const first = levelLine(lines, song.span);
  if (!first) return null;
  return Object.assign(makeGuess(found.track, { lines, first }, null, found), { levelAt: i });
}

/**
 * A Level's song is done (its Points in, or skipped: 0): on to its next, or after its last, its end.
 */
function levelNext() {
  const at = game.levelAt;
  if (!Number.isFinite(game.levelPoints[at])) game.levelPoints[at] = 0;
  if (at + 1 >= game.level.songs.length) return endLevel();
  game.levelAt = at + 1;
  nextGuess();
}

/**
 * A Level's end (its last song done): its Score against its pass mark, each song's Points, kept with the best and
 * whether it passed (the next one opens); passed, confetti and a win's sting; not, a loss's sting and a shake. Try
 * again plays it from its first song; Levels goes back to the list.
 */
function endLevel() {
  const level = game.level, total = levelTotal(game.levelPoints), passed = passes(level, total);
  store.set('levels', keepRun(store.get('levels', {}), level, total));
  bars.pick.stop();
  bars.beat.stop();
  stopListening();
  dropTake();
  drop(game.guess);
  unreveal();
  hideGoal();
  game.player?.pause().catch(() => {});
  const end = $('level-end');
  end.dataset.passed = String(passed);
  setText($('end-name'), TEXT.levelName(level.id, TEXT.levelNames[level.id] ?? ''));
  setText($('end-word'), passed ? TEXT.levelPassed : TEXT.levelNotYet);
  setText($('end-sum'), TEXT.levelScore(total, levelMax(level)));
  setText($('end-need'), passed ? '' : TEXT.levelNeeded(level.pass));
  $('end-songs').replaceChildren(...level.songs.map((_, i) => {
    const li = document.createElement('li'), points = game.levelPoints[i] ?? 0;
    li.append(Object.assign(document.createElement('span'), { textContent: game.levelGuesses[i]?.guess?.track.title ?? '' }));
    const b = Object.assign(document.createElement('b'), { textContent: TEXT.points(points) });
    b.dataset.hit = String(points >= SCORE.pass);
    li.append(b);
    return li;
  }));
  // the way on, the big button: Levels once it's passed (the next one's there), Try again when it isn't
  $('end-again').className = passed ? 'link' : 'go';
  $('end-levels').className = passed ? 'go' : 'link';
  setPhase('result');
  renderLevelChips();
  kick(end);
  const juice = JUICE[passed ? 'great' : 'missed'];
  if (passed) {
    const r = $('end-word').getBoundingClientRect(), s = stage.getBoundingClientRect();
    const colors = confettiOf(juice, getComputedStyle(stage).getPropertyValue('--confetti'));
    game.card.burst.fire(juice.confetti, { x: (r.left + r.width / 2 - s.left) / s.width, y: (r.top + r.height / 2 - s.top) / s.height, colors });
  } else {
    $('game').style.setProperty('--quake', `${juice.shake}cqw`);
    kick($('game'), 'quake');
  }
  game.sfx.sting(passed ? 'great' : 'missed', game.guess?.key?.tonic ?? 0);
  console.info(`Level ${level.id}: ${total} of ${levelMax(level)} (${game.levelPoints.join(' + ')}), ${passed ? 'passed' : 'not passed'} (${level.pass} to pass)`);
}

/**
 * Finds a guess's Original, once (demo tracks carry theirs): guess.original settles to it or null. Lookups wait their
 * turn (`lookups`); now = the guess is on screen: ahead of the ones waiting. One dropped before its turn never starts.
 */
function lookUpOriginal(guess, { now = false } = {}) {
  if (guess.original) {
    if (now) lookups.hurry(guess);
    return;
  }
  if (DEMO) guess.original = Promise.resolve(demoOriginal(guess.track, guess.first.time));
  else if (guess.originals?.[spanKey(guess.span)]) guess.original = Promise.resolve(guess.originals[spanKey(guess.span)]); // read before: the Store's
  else {
    guess.stop = new AbortController();
    const q = new URLSearchParams({ video: guess.track.video, from: guess.span.start.toFixed(2), to: guess.span.end.toFixed(2) });
    const { signal } = guess.stop;
    guess.original = lookups.push(
      () => {
        if (signal.aborted) return null;
        const since = (guess.looking = game.looking = performance.now()); // its start, for the Progress bar
        guess.asked = true; // the Reader pulls its song for it
        return songStore.ask(`/api/original?${q}`, { signal })
          .then(res => (res?.ok ? res.json() : null))
          .then(original => {
            if (original) tookWait('original', since);
            return original;
          })
          .catch(() => null)
          .then(original => original ?? (signal.aborted ? null : readBefore(guess)));
      },
      { first: now, key: guess },
    );
  }
  guess.original.then(o => { guess.loaded = o; }); // the Original once it's in, for what can't wait for it (the Turn's length)
}

/**
 * A Guess whose Opening the Reader couldn't read (YouTube's bot check, its day's lookups used, the song gone) sings it
 * as far as it was read before, when that's stored (2026-12-19: the 4 s rule, `OPENING`, made Openings longer than the
 * ones read; `storedSpan`): its span and words go back to those, on screen too, and that Original is its. Else null.
 */
function readBefore(guess) {
  const span = storedSpan(guess.lines, guess.first, guess.originals);
  if (!span) return null;
  guess.span = span;
  guess.opening = openingUntil(guess.lines, guess.first, span.end);
  if (game.guess === guess && $('lyric').dataset.mode === 'first') renderLyric(guess.opening, 'first');
  console.info(`"${guess.track.title}": its Opening as far as it was read before, to ${span.end.toFixed(2)} s in the song (not read again now)`);
  return guess.originals[spanKey(span)];
}

/**
 * The Original's wait, for the Progress bar under Finding the beat…: from its lookup's start; still waiting its turn
 * behind the one running (`lookups`), from now, with what's left of that one added.
 */
function lookupWait(guess) {
  const each = waits.expected('original');
  if (guess.looking) return { expected: each, since: guess.looking };
  const left = lookups.running && game.looking ? Math.max(0.2 * each, each - (performance.now() - game.looking)) : 0;
  return { expected: each + left, since: performance.now() };
}

/** A guess that's no use any more (moved past, back to setup, other filters): its Original lookup stops, its song goes. */
const drop = guess => {
  guess?.stop?.abort();
  if (guess) release(guess.track, { pulled: !guess.stored || !!guess.asked });
};

function showGuess({ track, opening: lines }) {
  $('track-title').textContent = track.title;
  $('track-artist').textContent = [track.artist, track.year].filter(Boolean).join(' · ');
  setArt(track.art);
  renderLyric(lines, 'first');
  game.line = -2;
  $('lock-key').textContent = '';
  kick($('track'));
  kick($('cover'));
  if (!DEMO) kick($('youtube'));
}

function setArt(url) {
  $('art-box').classList.toggle('empty', !url);
  for (const img of [$('art'), $('backdrop-art'), $('cover-art')]) {
    img.classList.remove('on');
    if (!url) {
      img.removeAttribute('src');
      continue;
    }
    img.onload = () => img.classList.add('on');
    if (img.src === url && img.complete) img.classList.add('on');
    else img.src = url;
  }
}

function renderLyric(lines, mode) {
  const el = $('lyric');
  el.dataset.mode = mode;
  const paragraphs = [];
  if (mode === 'first') {
    // The opening as one quote; line breaks between its lines.
    const p = document.createElement('p');
    lines.forEach((text, i) => {
      if (i) p.append(document.createElement('br'));
      p.append(text);
    });
    paragraphs.push(p);
  } else {
    lines.forEach((text, i) => {
      if (text) paragraphs.push(Object.assign(document.createElement('p'), { textContent: text, className: i ? 'after' : '' }));
    });
  }
  el.replaceChildren(...paragraphs);
  fitLyric(el);
  kick(el, 'swap');
}

/**
 * The lyric's words made smaller till they fit their row (7cqh: two lines of them at their size), to `LYRIC.least` of
 * it at most: an Opening can be three lines or more since 2026-12-19 (`OPENING`, yam: "take the next line and make the
 * user sing that as well"), and a long line wraps. Measured on the layout (offsetHeight), so the words' rise doesn't
 * count; again whenever the game's size changes (shown, a window resized) and once the font is in.
 */
const LYRIC = { least: 0.5, step: 0.05 };
function fitLyric(el = $('lyric')) {
  el.style.removeProperty('--fit');
  if (!el.getClientRects().length) return; // not on screen: fitted when the game shows
  const used = () => [...el.children].reduce((h, p) => h + p.offsetHeight + parseFloat(getComputedStyle(p).marginTop), 0);
  for (let fit = 1; fit > LYRIC.least && used() > el.clientHeight + 1; ) {
    fit = Math.max(LYRIC.least, fit - LYRIC.step);
    el.style.setProperty('--fit', fit.toFixed(2));
  }
}

/**
 * The song on screen, the count waiting for Ready (yam, 2026-12-16: "lets add a ready button after the song is revealed. so the user presses, and then instantly the countdown starts."): a new Guess and a Retry stop here, nothing heard or recorded till then.
 */
function getReady() {
  stopListening();
  dropTake();
  game.tracker.reset();
  trail.clear();
  unreveal();
  if (game.guess) Object.assign(game.guess, { turn: null, recording: null, clip: null, checking: null, checkRun: null, duet: null }); // its check and its Duet too
  setText($('note-name'), '');
  $('ring').style.setProperty('--p', '0');
  $('ring').classList.remove('tick', 'load');
  setText($('count'), '');
  $('count').classList.remove('after');
  game.tick = null;
  game.mic = [];
  setPhase('ready');
  if (game.goal) { // the Level's goal: a while with its first song on screen, then the Tips
    clearTimeout(game.goalTimer);
    game.goalTimer = setTimeout(hideGoal, GOAL_MS);
  }
}

/** Ready (its button, or Space): the count starts at once (`countIn`; with the beat not in yet, the moment it is). */
function ready() {
  if (game.phase !== 'ready' || !game.guess || game.adFirst) return;
  hideGoal();
  if (game.tips != null && game.tips < TIPS.indexOf('card')) game.tips = TIPS.indexOf('card'); // the line's and Ready's Tips: done by doing
  game.player?.allow?.(); // inside the tap: YouTube's go-ahead, so the song plays by itself after the Turn on a phone too (embed.js)
  setText($('listening-text'), TEXT.getReady);
  setPhase('listening');
  countIn(game.guess);
}

/** Demo mode's singer, starting its tune `delay` s from now. */
function openSinger(delay) {
  game.input?.close();
  game.input = openSynth(game.guess.track.melody, game.guess.track.bpm, delay);
}

/** Stops hearing the Singing, and the click with it. */
function stopListening() {
  game.listening = null;
  game.stopListening?.();
  game.stopListening = null;
  game.metronome.stop();
}

/** The recording under way, dropped (sung again, or moved on). */
function dropTake() {
  game.take?.stop();
  game.take = null;
}

/** The recording under way, kept as the Guess's Your line, with the frames it's lined up against (`placed`). */
function keepTake(guess) {
  const take = game.take;
  game.take = null;
  const mic = game.mic.slice();
  if (take) guess.recording = take.stop().then(blob => blob && { blob, started: take.started, window: take.window, mic });
}

/**
 * Where Your line starts on the page's clock, as yam's Mac lays it (TAKE.lag; yam, 2026-12-17, on the iPhone: "the
 * melody lines are not in sync(duet) when it plays."): the recorder's own start, set by the take's own sound against
 * the frames the mic gave (`takeLag`, once per take; a take that won't line up is taken as a Mac's). Decoded `clip`:
 * the recording's samples.
 */
function placed(take, clip = null) {
  if (take.lag === undefined && clip) take.lag = takeLag(clip.buffer.getChannelData(0), clip.buffer.sampleRate, take.mic ?? [], take.started, take.window);
  return take.started - (take.lag ?? TAKE.lag) + TAKE.lag;
}

/**
 * Your line decoded (`decode`: on the AudioContext it plays on) and brought to `target` LUFS (`levelClip`), its level
 * read where yam sang: the frames that heard a note, each the analyser's window up to its time, placed in the
 * recording by the take's own sound (`placed`).
 */
async function yourLine(decode, take, target) {
  const clip = await decode(take.blob);
  if (take.started == null) return levelClip(clip, { target });
  placed(take, clip);
  const lag = take.lag ?? TAKE.lag, window = take.window ?? 2048 / 48000;
  const sung = (take.mic ?? []).filter(f => f.midi != null).map(f => [f.t - take.started + lag - window, f.t - take.started + lag]);
  return levelClip(clip, { target, sung });
}

/**
 * Whole line's Listening (yam, 2026-12-16: "we need to do a count in with the riht tempo. then while we record also play
 * the metronome."): once the Original is in, four clicks on the song's own beat count yam in, 1 2 3 4 as a DAW counts
 * in (yam, 2026-12-16: "just make it like when in ableton you add a countdown to the rec button."; their numbers in the
 * ring, each bar's 1 accented), ending where the singer's bar starts, and the click goes on through the line; the Turn runs from the
 * count's end to two beats past the singer's line (`turnPlan`), the ring filling, and locks by itself (`turnFrame`).
 * It's recorded (Your line). Always a count-in (yam, 2026-12-16: "we have to always do the countdown fix this once and
 * for all"): with no clear beat in the song, the beat reader's guess at it counts in, with none read 100 BPM, the
 * count alone either way (`turnPlan`).
 */
async function countIn(guess) {
  const listening = (game.listening = {});
  let original = guess.loaded;
  if (original === undefined) {
    setText($('listening-text'), TEXT.findingBeat);
    const { expected, since } = lookupWait(guess);
    const wait = bars.beat.wait(expected, since); // under Finding the beat…
    original = await (guess.original ?? Promise.resolve(null));
    bars.beat.done(wait);
  }
  if (game.listening !== listening || game.phase !== 'listening' || game.guess !== guess) return;
  const plan = turnPlan(original, guess.span); // always one (yam: "we have to always do the countdown")
  const m = game.metronome;
  const first = m.now() + LEAD_IN;
  const clock = x => first + (x - plan.clicks[0].at); // song time → the click's clock
  const heard = x => m.heard(clock(x)) / 1000; // → the page's clock (s), as the frames are stamped
  m.play(plan.clicks.map(c => ({ at: clock(c.at), loud: c.count > 0, down: c.down })));
  guess.turn = {
    open: heard(plan.entry), start: heard(plan.from), from: plan.from, beat: plan.period, length: plan.until - plan.from, tempo: plan.tempo,
    go: heard(plan.go), // "Sing!": the display's alone (`turnFrame`)
    clicks: plan.clicks.map(c => ({ t: heard(c.at), count: c.count, say: c.say })),
  };
  setText($('listening-text'), TEXT.getReady); // through the count: "Sing!" when it's done (`turnFrame`)
  const tempo = {
    song: `${TEMPO_FROM[original?.tempoFrom] ?? 'the song read'} ${original?.bpm}`,
    guess: `the beat reader's guess, ${original?.bpm} (${TEMPO_FROM[original?.tempoFrom] ?? 'read round the line'}): no clear beat in the song`,
    none: `no beat read (${!original ? "no singer's line" : 'nothing to read it from'}), so the count alone`,
  }[plan.tempo];
  const found = plan.found ? '' : " (no singer's voice found: the lyric's time)";
  // onBar, never `bars`: a const of that name hid the page's Progress bars for this whole function, and the wait above
  // threw (tests/declared.test.mjs)
  const onBar = plan.bar ? `, the song's bar's 1 (${plan.bar} clicks to its bar)` : original?.downbeats?.length ? " (its bars read don't fit the count: the beat before the singer)" : '';
  console.info(`Count-in, "${guess.track.title}": the click at ${(60 / plan.period).toFixed(1)} BPM (${tempo}), ending at ${plan.entry.toFixed(2)} s in the song${onBar}; the singer comes in ${Math.abs(plan.from - plan.entry).toFixed(2)} s ${plan.from < plan.entry ? 'before it (a pickup: it ends on the line\'s 1)' : 'after it'}${found}; your Turn to ${(plan.until - plan.entry).toFixed(2)} s after it`);
  if (SYNTH) openSinger(guess.turn ? guess.turn.start - performance.now() / 1000 : undefined);
  game.stopListening = listen(game.input, onFrame, { gate: settings.gate });
  game.take = record(game.input);
}

function onFrame(frame) {
  if (game.phase !== 'listening') return;
  game.heard = frame.t;
  game.mic.push({ t: frame.t, rms: frame.rms, midi: frame.midi ?? null });
  const tracker = game.tracker;
  const midi = tracker.push(frame.t, frame.dt, frame.midi);
  trail.push(frame.t, midi);
  const estimate = tracker.estimate();
  const now = midi == null ? -1 : pitchClass(midi - (estimate?.tuning ?? 0));
  setText($('note-name'), now < 0 ? '' : PITCH_NAMES[now]);
  turnFrame(frame.t);
}

/**
 * Whole line's Listening, frame by frame (yam, 2026-12-16: "lock itself but 2 secs was just a example. it needs to
 * depend on the song and the time the line starts/ends"): after a count-in, its numbers on the button and the ring
 * kicking on every click; the Turn from where the singer comes in, the ring filling, until it's up and the key locks
 * by itself. The count-in sets the Turn before the mic opens (`countIn`); one without it would start at yam's first
 * note and run as long as the singer's line takes (`turnLength`). Space still locks sooner.
 */
function turnFrame(t) {
  const guess = game.guess;
  const turn = guess.turn;
  if (!turn) {
    const start = turnStart(game.tracker.frames);
    if (start != null) guess.turn = { start, length: turnLength(guess.loaded, guess.span) };
    return;
  }
  if (turn.clicks) {
    let last = null;
    for (const c of turn.clicks) if (c.t <= t) last = c;
    if (last && last !== game.tick) {
      game.tick = last;
      kick($('ring'), 'tick');
      // 1 2 3 4 in the ring, then on from 1 when the singer comes in later in the bar (`turnPlan`'s `say`), then the line
      const say = last.say ?? (last.count ? String(last.count) : '');
      setText($('count'), say);
      $('count').classList.toggle('after', !last.count && !!say); // the count's done, the singer still to come in
      if (say) kick($('count'));
    }
  }
  // the ring (`ringAt`): through the count it loads up to "Sing!" (the count's end, or where the singer comes in later
  // in the bar), full the moment yam comes in; then it fills again over the Turn, to its end
  const ring = ringAt(turn, t);
  $('ring').classList.toggle('load', ring.phase === 'count');
  $('ring').style.setProperty('--p', ring.p.toFixed(3));
  if (ring.phase !== 'turn') return;
  if ($('listening-text').textContent !== TEXT.sing) { // yam's go
    setText($('listening-text'), TEXT.sing);
    kick($('listening-text'));
    kick($('ring'), 'tick'); // full: now
    setText($('count'), ''); // the line now, the count's numbers gone
    $('count').classList.remove('after');
  }
  const p = ring.p;
  if (p >= 1 && !turn.over) {
    turn.over = true;
    if (!lockKey()) game.metronome.stop(); // nothing heard: the click stops; Retry, or sing and lock by hand
    else play(); // the song at once (yam, 2026-12-16: "also lets automatically play the song once the timer is over for the user.")
  }
}

/** The Turn ends at the Lock: when its time is up, or sooner by hand (then it's as long as it ran). */
function endTurn(guess) {
  const start = guess.turn?.start ?? turnStart(game.tracker.frames);
  if (start == null) return;
  guess.turn = { ...guess.turn, start, length: Math.max(0, Math.min(guess.turn?.length ?? turnLength(guess.loaded, guess.span), (game.heard ?? start) - start)) }; // locked during the Count-in: nothing to judge
}

/** Locks the key on the Singing so far; false when there's none to lock. */
function lockKey() {
  if (game.phase !== 'listening') return false;
  const key = game.tracker.lock();
  if (!key) {
    toast(TEXT.notHeard);
    return false;
  }
  endTurn(game.guess);
  stopListening();
  keepTake(game.guess);
  if (SYNTH) {
    game.input?.close();
    game.input = null;
  }
  game.guess.key = key;
  game.guess.checking = check(game.guess).catch(err => { // the Line check, now: the Duet is laid from Play on
    console.warn(`Line check failed: ${err.message}`);
    return null;
  });
  trail.lock(key);
  setText($('note-name'), '');
  $('lock-key').textContent = tonicName(key); // the note, no major or minor (yam: "its the note.")
  setPhase('locked');
  kick($('screen'), 'shake');
  return true;
}

/**
 * Play: the song from its start point, by itself once the Turn's time is up (`turnFrame`; yam, 2026-12-16: "also lets automatically play the song once the timer is over for the user."), by hand after a Lock sooner; Your line over it (the Duet, `layDuet`).
 */
async function play() {
  if (game.phase !== 'locked') return;
  game.player.activate();
  setPhase('playing');
  game.line = -2;
  game.reveal = null;
  try {
    await game.player.start(game.guess.track, startMs(game.guess), layDuet(game.guess)); // the song waits for the Duet
  } catch (err) {
    fail(err.code == null ? err : new Error(REFUSED.includes(err.code) ? TEXT.notEmbedded : TEXT.youtubeFailed(err.code)));
    if (game.phase === 'playing') setPhase('locked');
  }
}

/** Next (its button, Enter or →): the next song; before Play, a Skip. In a Level, not while its song plays: its call's to come. */
function next() {
  if (game.phase === 'judged' && tipNow()) nextTip(); // on past the Scorecard's Tip: seen
  if (game.level) {
    if (['ready', 'listening', 'locked', 'judged'].includes(game.phase)) levelNext();
    return;
  }
  if (['ready', 'listening', 'locked', ...ON].includes(game.phase)) nextGuess();
}

/**
 * The Verdict, once per Guess while the track plays: yam's call (Y / N or the two buttons; yam, 2026-12-15: "bring
 * back the 2 buttons") or the Line check's once the line's sung (`callLine`; yam: "lets put back the miss/win"),
 * whichever comes first. It stamps in; the Points, when the Line check made it, go to the score. In a Level the Line
 * check makes every call (its buttons are off).
 */
function judge(nailed, by = 'yam') {
  if (game.phase !== 'playing' || (by === 'yam' && game.level)) return false;
  game.guess.verdict = nailed;
  setPhase('judged');
  if (by === 'yam') game.card.callBy(nailed, (game.guess.shown?.key ?? game.guess.key)?.tonic ?? 0); // stamped at once; the Line check's tallies first
  return true;
}

/**
 * The Reveal, as the singer comes in: the Line check (`readTurn`) lays the singer's line over yam's Turn, each of the
 * singer's notes turning green or red on the screen as the track sings it, and waits for the line to be sung to call
 * it (`callLine`): the singer's key (`readReveal`: the Offset, read from the two lines' notes, not from key names), the
 * notes hit, the Points. A call yam made first stands, and a line it can't read leaves the buttons to yam. Says it's
 * still looking while the Original isn't in.
 */
async function reveal(guess) {
  const token = (game.reveal = {});
  const pending = guess.checking ?? Promise.resolve(null);
  const ready = await Promise.race([pending.then(() => true), new Promise(resolve => setTimeout(resolve, PATIENCE, false))]);
  if (!ready && game.reveal === token) {
    setText($('lock-diff'), TEXT.finding);
    $('lock-diff').classList.add('wait');
  }
  const checked = await pending;
  if (game.reveal !== token || game.guess !== guess || !ON.includes(game.phase)) return;
  $('lock-diff').classList.remove('wait');
  const { original = null, shown = null, turn = null, points = null } = checked ?? {};
  const voice = `the ${original?.source?.voice ?? 'mix'}`;
  if (!turn) {
    setText($('lock-diff'), TEXT.noOriginal);
    // why, for checking: the lookup failed (the server's log says why), no Turn, or a line it can't judge
    const why = !original ? "no singer's line: its lookup failed (the server's log says why)"
      : !guess.turn ? 'no Turn: no note was sung'
      : `no Line check: the singer's voice (from ${voice}) isn't within a second of the lyric's time (${guess.span.start.toFixed(2)} s), or the line has under 2 notes to judge`;
    console.info(`Reveal, "${guess.track.title}": ${why}`);
    if (game.level && guess.levelAt != null) { // a Level has no buttons to call it: no Points, and on
      game.levelPoints[guess.levelAt] = 0;
      judge(false, 'line');
      renderLevelChips();
    }
    return;
  }
  guess.shown = { line: turn.line, hop: original.hop }; // for the singer's line, alone (L)
  if (shown) console.info(`Reveal, "${guess.track.title}" (from ${voice}): you ${tonicName(guess.key)} (${tonicName(shown.lock)} on the singer's tuning), the singer ${tonicName(shown.key)}, offset ${shown.offset}, r ${shown.r.toFixed(2)}, margin ${shown.margin.toFixed(2)}`);
  // how far off yam was shows with the call, once the line's sung (yam, 2026-12-16: "also still there's the "spot on"
  // text (or other) when the song starts(from the other type of game., the key one.) not good.")
  trail.reveal(turn.line, performance.now() / 1000, turn.notes);
  $('game').classList.add('revealed'); // the screen and the buttons under it
  guess.call = { at: turn.end, nailed: points.nailed, hit: turn.hit, total: turn.total, offset: turn.start?.offset ?? null, key: shown?.key ?? null, lock: shown?.lock ?? guess.key, points };
  const { start, slide, pace } = turn.lay;
  const counted = guess.turn.from != null ? `after the count-in at ${(60 / guess.turn.beat).toFixed(1)} BPM` : 'from your first note';
  const late = turn.notes.map(n => `${n.hit ? '+' : '-'}${n.late >= 0 ? '+' : ''}${Math.round(n.late * 1000)}ms`).join(' ');
  console.info(`Line check, "${guess.track.title}" (from ${voice}): your Turn ${guess.turn.length.toFixed(2)} s ${counted}, against the singer's line from ${start.toFixed(2)} s (the lyric says ${guess.span.start.toFixed(2)}), laid at ${pace}x pace, ${slide.toFixed(2)} s slide: ${turn.hit} of ${turn.total} notes (each hit or not, and how late you sang it: ${late}), the call at ${turn.end.toFixed(1)} s`);
}

/**
 * The Line check, from the Lock (yam, 2026-12-16: "lets automatically play the duet once the song plays."): yam's Singing
 * against the singer's line (`readTurn`) and key (`readReveal`), and the Points, once the Original is in, so the Duet is
 * laid from Play, before the singer comes in; the Reveal shows it as the singer comes in (`reveal`), as before. The
 * Singing as it was at the Lock; a Retry meanwhile makes it nothing (null). The Turn is stored here.
 * @returns {Promise<{ original: object | null, shown: object | null, turn: object | null, points: object | null } | null>}
 */
async function check(guess) {
  const run = (guess.checkRun = {});
  const frames = game.tracker.frames.slice(), mic = game.mic.slice(), key = guess.key; // a Retry clears them
  const original = await (guess.original ?? Promise.resolve(null));
  if (guess.checkRun !== run) return null;
  const shown = readReveal(key, frames, original, guess.span);
  const turn = readTurn(frames, original, guess.span, guess.turn);
  const points = turn && scoreOf(guess, turn, shown);
  storeTurn(guess, { original, shown, result: turn, points, frames, mic });
  return { original, shown, turn, points };
}

/**
 * Keeps a Whole line Turn for checking it together (yam, 2026-12-16: "make sure to store both lines so we can then debug
 * it together."): yam's line (the Tracker's frames the Line check reads, every frame the mic gave, Your line) and the
 * singer's (the Original's pitches), with the Turn, the Lock and the call. On this machine only: the server writes it
 * under out/keygame/turns (turns.mjs: `npm run turn` reads it back note by note). Once a Turn.
 */
async function storeTurn(guess, { original, shown, result, points, frames, mic }) {
  const turn = guess.turn;
  if (!turn || turn.stored || !LOCAL) return; // away from the Mac (the phone): no server to keep it
  turn.stored = true;
  const record = {
    at: new Date().toISOString(), demo: DEMO,
    track: { id: guess.track.id, video: guess.track.video ?? null, title: guess.track.title, artist: guess.track.artist, duration: guess.track.duration },
    lyric: guess.opening, span: guess.span, check: 'line', level: game.level ? { id: game.level.id, song: guess.levelAt } : null,
    turn: { ...turn, stored: undefined }, key: guess.key, reveal: shown && { key: shown.key, offset: shown.offset, r: shown.r, margin: shown.margin },
    result: result && { ...result, line: undefined }, points: points ?? null, original, frames, mic, recording: null,
  };
  try {
    const take = await (guess.recording ?? Promise.resolve(null));
    if (take) record.recording = { type: take.blob.type, started: take.started, data: await base64(take.blob) };
    const res = await fetch('/api/turns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) });
    if (!res.ok) throw new Error(`the server said ${res.status}`);
    console.info(`Turn stored: ${(await res.json()).dir} (npm run turn)`);
  } catch (err) {
    console.warn(`Turn not stored: ${err.message}`);
  }
}

/** A Blob as base64 (Your line, sent as JSON). */
async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/**
 * The Line check's call, once the track has sung the line's last note: the singer's key on the lock, and how many of
 * their notes yam hit when yam started in it (else the key yam started in, which says more), and the Verdict the Points
 * make (score.js `SCORE.pass`), unless yam called it first.
 */
function callLine(guess) {
  const { nailed, offset, key, lock, points } = guess.call;
  guess.call = null;
  const yours = key ? transposeKey(key, -(offset ?? 0)) : lock; // the key yam started in, as the singer's tuning names it
  const first = judge(nailed, 'line'); // a call yam made first stands
  guess.points = points.total; // into the Game's Score (as it lands), and out again at a Retry
  game.points += points.total;
  if (game.level && guess.levelAt != null) { // the Level's song: its Points, its pip
    game.levelPoints[guess.levelAt] = points.total;
    renderLevelChips();
  }
  $('game').classList.add('scored'); // the Duet's on offer
  game.card.show({
    yours: tonicName(yours), theirs: key ? tonicName(key) : '?', apart: offset, points, tonic: (key ?? yours)?.tonic ?? 0,
    called: first ? null : guess.verdict, onScore: renderScore,
  }).then(() => {
    if (game.guess !== guess || game.phase !== 'judged') return; // moved on before it stamped
    game.stamped = guess; // the Scorecard's Tip, once it's all in
    renderTip();
  });
}

/**
 * A Whole line Turn's Points (score.js): the key (yam's start on the singer's key: the Line check's `start`, and how
 * much of yam's singing sits on the singer's scale), the line (the singer's held time on notes hit), the steps (the
 * singer's steps from note to note sung the same size, in any key). Logged part by part, for checking it.
 */
function scoreOf(guess, turn, shown) {
  const start = turn.start, offset = start?.offset ?? null;
  const scale = inScale(turn.yours, shown?.key ?? null, turn.notes), line = lineOf(turn.notes), steps = stepsOf(turn.notes);
  const points = scoreTurn({ offset, scale, notes: turn.notes });
  const began = !start ? 'none of the notes sung' : `you started ${start.cents >= 0 ? '+' : ''}${start.cents} cents off the singer: ${offset ? `${Math.abs(offset)} semitone${Math.abs(offset) === 1 ? '' : 's'} ${offset > 0 ? 'low' : 'high'}` : 'their key'}`;
  console.info(`Points, "${guess.track.title}": ${points.total} = the key ${points.key} of ${SCORE.key} (${began}; ${Math.round(scale * 100)}% of your singing on the singer's scale) + the line ${points.line} of ${SCORE.line} (${line.hit} of ${line.total} notes, ${Math.round(line.share * 100)}% of the singer's held time) + the steps ${points.steps} of ${SCORE.steps} (${steps.right} of ${steps.of} the same size, in any key; ${Math.round(steps.share * 100)}% by length): ${points.nailed ? 'Nailed it' : 'Missed'} (${SCORE.pass} to pass)`);
  return { ...points, scale };
}

/** Back to the Lock as sung (a new guess, the same one sung again, or setup): the Reveal and the Verdict's stamp go. */
function unreveal() {
  game.reveal = null;
  if (game.guess) game.guess.shown = game.guess.call = null;
  if (game.tone.playing) {
    game.tone.stop();
    renderTone();
  }
  $('game').classList.remove('revealed', 'scored');
  if (game.player?.clip) game.player.overlay(null);
  game.card?.clear(); // the Scorecard goes (a Score still flying lands)
  setText($('lock-diff'), '');
  $('lock-diff').classList.remove('wait');
}

/**
 * The singer's line alone (L or its button; yam, 2026-12-15: "can we add a button to play only the melody?"): the
 * track pauses and the line the Reveal found plays as a tone, in yam's octave as drawn, the white line tracing it. It
 * lets yam hear what the game heard. Again while it plays: it stops; Space goes back to the track.
 */
function playLine() {
  if (!ON.includes(game.phase) || !game.guess?.shown) return;
  if (game.tone.playing) {
    game.tone.stop();
    return renderTone();
  }
  endDuet();
  if (game.player.playing) game.player.pause().catch(fail);
  game.tone.play(game.guess.shown.line, game.guess.shown.hop).then(renderTone);
  renderTone();
}

/**
 * Your line (yam, 2026-12-16: "lets also record the user's line to compare with the singers line"): Whole line's Turn
 * as the mic heard it, from just before the singer comes in; the track pauses, as for the singer's line. Again while it
 * plays: it stops.
 */
async function playYours() {
  const guess = game.guess;
  if (!ON.includes(game.phase) || !guess?.recording) return;
  if (game.tone.replaying) {
    game.tone.stop();
    return renderTone();
  }
  const take = await guess.recording;
  if (!take) return toast(TEXT.noRecording);
  guess.clip ??= yourLine(blob => game.tone.decode(blob), take, LINE.alone); // alone: no song to go by
  let clip;
  try {
    clip = await guess.clip;
  } catch (err) {
    guess.clip = null;
    return fail(err);
  }
  if (game.guess !== guess || !ON.includes(game.phase)) return;
  endDuet();
  if (game.player.playing) game.player.pause().catch(fail);
  const from = take.started == null || !guess.turn ? 0 : lineFrom(guess.turn) - placed(take); // yam may come in before the singer
  game.tone.playClip(clip, from).then(renderTone);
  renderTone();
}

/**
 * The Duet (yam, 2026-12-16: "lets add a button(after score is alrewady known) to play both the song and the line from
 * the user. synced."), again by hand: the song from its start point with Your line over it (`duetClip`). It plays by
 * itself with Play (`layDuet`); its button (or D) once the Points are in. Again while it plays: it stops.
 */
async function playDuet() {
  const guess = game.guess;
  if (game.phase !== 'judged' || guess?.points == null || !guess.recording) return;
  if (duetOn()) {
    endDuet();
    return game.player.pause().catch(fail);
  }
  let clip;
  try {
    clip = await duetClip(guess);
  } catch (err) {
    return fail(err);
  }
  if (!clip) return toast(TEXT.noRecording);
  if (game.guess !== guess || game.phase !== 'judged') return;
  if (game.tone.playing || game.tone.replaying) {
    game.tone.stop();
    renderTone();
  }
  game.player.overlay(clip);
  game.line = -2;
  try {
    await game.player.seek(startMs(guess));
    if (!game.player.playing) await game.player.resume();
  } catch (err) {
    fail(err);
  }
}

/**
 * Your line as the Duet lays it over the song: where the Line check laid it (`duetAt`: at yam's own pace, which keeps
 * the voice's pitch, true at the line's middle), from just before yam's Turn. { buffer, gain, from, at }, or null with
 * no Line check or no recording; throws when the recording can't be read.
 */
async function duetClip(guess) {
  const [checked, take, original] = await Promise.all([guess.checking ?? null, guess.recording ?? null, guess.original?.catch(() => null) ?? null]);
  if (!checked?.turn || !take || take.started == null) return null;
  // as loud as the song's line as YouTube plays it (the Original's `loudness`, read with it since 2026-12-18; one read
  // before: where yam's Duets sat)
  guess.duet ??= yourLine(blob => clipOf(game.player.wake(), blob), take, playedLine(original?.loudness) ?? LINE.alone);
  let clip;
  try {
    clip = await guess.duet;
  } catch (err) {
    guess.duet = null;
    throw err;
  }
  const turn = guess.turn, started = placed(take, clip);
  const from = Math.max(0, lineFrom(turn) - started); // Your line's second it starts from
  return { ...clip, from, at: duetAt(checked.turn.lay, turn.start, started, from), lag: take.lag }; // …and the song's then
}

/**
 * The Duet with every Play (yam, 2026-12-16: "lets automatically play the duet once the song plays."): Your line laid
 * over the song before it starts, so the two start together, as the Duet's button lays it before its seek (yam, 2026-12-16: "also again the duet is not working correctly make sure they are in sync like it works with the button perfectly." … "the auto one isnt working well i mean": laid as the song played, it came in late, partway: Your line is due 0.04-0.9 s into
 * the song, before it on some takes, and the recording takes 0.1-0.3 s to stop and decode). Play waits for it, up to
 * DUET_WAIT; not in by then, no Line check or nothing recorded: the song alone. Never throws (the song waits on it).
 */
async function layDuet(guess) {
  const checking = guess.checking;
  let clip;
  try {
    clip = await Promise.race([duetClip(guess), new Promise(resolve => setTimeout(resolve, DUET_WAIT, null))]);
  } catch (err) {
    return console.warn(`Duet not laid: ${err.message}`);
  }
  if (!clip || game.guess !== guess || guess.checking !== checking || !ON.includes(game.phase)) return;
  if (game.tone.playing || game.tone.replaying) return;
  game.player.overlay(clip);
  const lag = clip.lag == null ? `not lined up: laid as a Mac's, ${Math.round(TAKE.lag * 1000)} ms` : `${Math.round(clip.lag * 1000)} ms, laid as a Mac's ${Math.round(TAKE.lag * 1000)}`;
  console.info(`Duet, "${guess.track.title}": your line from its ${clip.from.toFixed(2)} s at the song's ${clip.at.toFixed(2)} s, ${(clip.at - startMs(guess) / 1000).toFixed(2)} s into the play (its recording off its start by ${lag})`);
}

const duetOn = () => !!game.player?.clip && game.player.playing;

/** The song alone again (the Duet's voice off). */
function endDuet() {
  if (game.player?.clip) game.player.overlay(null);
}

/** The tone buttons as the sound is: Your line or the singer's line playing. */
function renderTone() {
  $('your-line').classList.toggle('on', game.tone.replaying);
  $('singer-line').classList.toggle('on', game.tone.playing);
}

/**
 * A track yam doesn't know: on to the next one before Play. No Verdict, no score; it's Seen, so it won't come back.
 * In a Level, the song scores 0.
 */
function skip() {
  if (!['ready', 'listening', 'locked'].includes(game.phase)) return;
  if (game.level) levelNext();
  else nextGuess();
}

async function replay() {
  if (!ON.includes(game.phase)) return;
  if (game.tone.playing || game.tone.replaying) {
    game.tone.stop(); // the track again: the singer's line or Your line stops
    renderTone();
  }
  game.line = -2;
  try {
    await game.player.seek(startMs(game.guess));
    if (!game.player.playing) await game.player.resume();
  } catch (err) {
    fail(err);
  }
}

/**
 * Stop and Play, one button (and P; yam, 2026-12-15: "add a stop and play button(not pause, stop.)"), in the row under
 * the main action with Your note and the singer's line (yam, same day: "lets add the stop/play buttons on the lower
 * part where all the buttons are"): Stop pauses the track and takes it back to the start point, so Play always plays
 * from there. Space still pauses and goes on from where it was.
 */
async function stopPlay() {
  if (!ON.includes(game.phase)) return;
  if (!game.player.playing) return replay(); // stopped, paused, or the singer's line on instead
  game.line = -2;
  endDuet();
  try {
    await game.player.pause();
    await game.player.seek(startMs(game.guess));
  } catch (err) {
    fail(err);
  }
}

/** The button as the track is: a square while it plays (Stop), a triangle once it doesn't (Play). */
function renderStopPlay() {
  $('duet').classList.toggle('on', duetOn());
  const el = $('stop-play');
  const stopped = !game.player?.playing;
  if (el.classList.contains('stopped') === stopped && el.hasAttribute('aria-label')) return;
  el.classList.toggle('stopped', stopped);
  el.setAttribute('aria-label', stopped ? TEXT.playAgain : TEXT.stop);
}

/**
 * Retry (its button, or S; yam, 2026-12-16: "lets add a retry button"): sing the same track again, its Lock, its
 * Reveal and its Verdict undone; back to Ready, the count-in again on its press.
 */
function singAgain() {
  if (!game.guess || !(game.level ? LEVEL_RETRY : ['listening', 'locked', ...ON]).includes(game.phase)) return; // a Level's: before the song plays
  if (game.guess.verdict != null || game.guess.points != null) {
    game.points -= game.guess.points ?? 0; // the Turn's points go with it
    game.guess.verdict = game.guess.points = null;
    renderScore();
  }
  game.guess.key = null;
  game.player.pause().catch(() => {});
  renderLyric(game.guess.opening, 'first');
  kick($('retry'), 'spin');
  getReady();
}

function main() {
  if (game.phase === 'ready') ready();
  else if (game.phase === 'listening') lockKey();
  else if (game.phase === 'locked') play();
  else if (ON.includes(game.phase)) {
    if (game.tone.playing || game.tone.replaying) {
      game.tone.stop(); // the singer's line or Your line gives way to the track
      renderTone();
    }
    game.player.toggle().catch(fail);
  }
}

// ---------- the Cam ----------

/**
 * The Cam, always on (yam, 2026-12-16: "even if rec is not pressed, the cam should just show alawys."): the camera
 * picked in setup (a Mac may have the phone's too), else the browser's own, which also stands in when the picked one
 * isn't there; on load, again at Start when it isn't on yet, and on a new pick. Blocked or no camera at all: a message,
 * and the song's cover stands in.
 */
async function openCamera() {
  closeCamera();
  if (!navigator.mediaDevices?.getUserMedia) return;
  const ask = (game.camAsk = {});
  try {
    const stream = await openPicked(openCam, settings.camId); // the picked camera gone (a phone not about): the browser's own
    if (game.camAsk !== ask) return stream.getTracks().forEach(t => t.stop()); // picked otherwise meanwhile
    game.camAsk = null;
    game.cam = stream;
    const video = $('cam');
    video.srcObject = stream;
    await video.play().catch(() => {});
    video.classList.add('on');
    stage.dataset.cam = 'on';
    renderCams(); // the cameras' names show once one's allowed
  } catch (err) {
    if (game.camAsk !== ask) return;
    game.camAsk = null; // Start asks again
    console.error(err);
    toast(err?.name === 'NotAllowedError' ? TEXT.camBlocked : TEXT.noCam);
    renderCams();
  }
}

function closeCamera() {
  game.camAsk = null;
  $('cam').classList.remove('on'); // it fades on its last frame
  stage.dataset.cam = 'off';
  game.cam?.getTracks().forEach(t => t.stop());
  game.cam = null;
}

function toSetup() {
  bars.pick.stop();
  bars.beat.stop();
  stopListening();
  dropTake();
  drop(game.guess);
  unreveal();
  game.player?.pause().catch(() => {});
  enterLevel(null); // a Level left (or ended): Free play's again till one's picked
  setPhase('setup');
  renderSetup();
}

/** While the track plays, the lyric follows it; until the first line, the opening stays up. */
function karaoke() {
  const g = game.guess;
  const i = lineAt(g.lines, game.player.position() / 1000);
  if (i === game.line) return;
  game.line = i;
  if (i < g.first.index) {
    if ($('lyric').dataset.mode !== 'first') renderLyric(g.opening, 'first');
    return;
  }
  const after = g.lines.slice(i + 1).find(l => l.text)?.text ?? '';
  renderLyric([g.lines[i].text || '♪', after], 'sing');
}

function meter() {
  const rms = micLevel(game.input);
  const at = Math.max(0, Math.min(1, (Math.log10(Math.max(rms, 1e-6)) + 3.3) / 2.3));
  $('level').style.setProperty('--level', at.toFixed(3));
}

function frame(now) {
  game.player?.tick?.(); // YouTube's player: what's laid over the song kept to its time
  // s into the track; while the singer's line plays alone, where it is (the white line traces it)
  const song = game.tone.lineTime() ?? (ON.includes(game.phase) && game.guess ? game.player.position() / 1000 : null);
  if (game.phase !== 'setup') trail.draw(now / 1000, song);
  if (song != null) {
    karaoke();
    if (game.reveal == null && song >= game.guess.span.start) reveal(game.guess); // the singer comes in
    const call = game.guess.call;
    if (call && song >= call.at) callLine(game.guess); // the singer's sung the line's last note
  }
  if (ON.includes(game.phase)) renderStopPlay();
  if (game.phase === 'setup' && game.input && !SYNTH) meter();
  requestAnimationFrame(frame);
}

/**
 * The Volumes (yam, 2026-12-16: "also add volumes for when the song is playing(2, original and user)"): the song's and
 * Your line's, a fader each over the chart while the song plays; kept per browser. Drawn by the page and moved by a
 * press anywhere on one, to where it's pressed, then following (yam, 2026-12-17, on the iPhone: "the volume bars are
 * broken on the phone, too small.": an iPhone drew its own fader there, out of its box, and moves its own only from
 * the knob). The range input in each keeps the level and the keys (Tab, the arrows); a press never hands it the keys.
 */
function bindVolumes() {
  $('volume-song').closest('label').hidden = fixedLevel(navigator); // an iPhone's YouTube keeps its own level: no Song fader (yam, 2026-12-18: "yes hide.")
  for (const [name, el] of [['song', $('volume-song')], ['line', $('volume-line')]]) {
    const label = el.closest('label'), fader = label.querySelector('.fader');
    const draw = () => label.style.setProperty('--v', el.value);
    el.value = settings.volumes[name];
    draw();
    el.addEventListener('input', () => {
      draw();
      settings.volumes = { ...settings.volumes, [name]: Number(el.value) };
      game.player?.setVolume(settings.volumes);
    });
    el.addEventListener('change', () => {
      saveSettings();
      el.blur(); // the keys go back to the game
    });
    label.addEventListener('click', event => event.preventDefault()); // a label's own click would hand the input the keys
    label.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      try {
        label.setPointerCapture(event.pointerId); // it follows off the fader too
      } catch { /* a pointer already gone: it follows while over it */ }
      label.classList.add('held');
      const to = e => {
        const at = faderAt(fader.getBoundingClientRect(), e.clientX, e.clientY);
        if (at == null || at === Number(el.value)) return;
        el.value = at;
        el.dispatchEvent(new Event('input'));
      };
      const done = () => {
        for (const [type, fn] of [['pointermove', to], ['pointerup', done], ['pointercancel', done]]) label.removeEventListener(type, fn);
        label.classList.remove('held');
        el.dispatchEvent(new Event('change'));
      };
      to(event);
      label.addEventListener('pointermove', to);
      label.addEventListener('pointerup', done);
      label.addEventListener('pointercancel', done);
    });
  }
  PORTRAIT.addEventListener('change', dockVolumes);
}

/**
 * The Volumes on a phone held up (a portrait window, YouTube's box under the stage): out of the stage, either side of
 * the box, lying down and as long as the room there lets them (~90-100 px to move along on an iPhone, ~45 on the chart's
 * edge; yam, 2026-12-17: "the volume bars are broken on the phone, too small."). Anywhere else, on the chart's edge.
 */
function dockVolumes() {
  const volumes = $('volumes'), docked = PORTRAIT.matches && !$('youtube').hidden;
  if (docked && volumes.parentElement !== document.body) $('youtube').after(volumes);
  else if (!docked && volumes.parentElement === document.body) $('screen').append(volumes);
}

function bindRound() {
  $('ready').addEventListener('click', ready);
  $('listening').addEventListener('click', lockKey);
  $('play').addEventListener('click', play);
  $('hit').addEventListener('click', () => judge(true));
  $('miss').addEventListener('click', () => judge(false));
  $('stop-play').addEventListener('click', stopPlay);
  $('next').addEventListener('click', next);
  $('skip').addEventListener('click', skip);
  $('your-line').addEventListener('click', playYours);
  $('singer-line').addEventListener('click', playLine);
  $('duet').addEventListener('click', playDuet);
  $('retry').addEventListener('click', singAgain);
  $('to-setup').addEventListener('click', toSetup);
  $('goal').addEventListener('click', hideGoal);
  $('tip').addEventListener('click', nextTip);
  $('end-again').addEventListener('click', () => startLevel(game.level?.id ?? LEVELS[0].id));
  $('end-levels').addEventListener('click', () => {
    settings.tab = 'levels';
    store.set('settings', settings);
    toSetup();
  });
  // A clicked button gives the focus back, so Space never presses it again.
  document.addEventListener('click', e => e.target.closest?.('button')?.blur());
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, select, textarea, [contenteditable]')) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      if (game.phase !== 'setup') toSetup();
      return;
    }
    if (game.phase === 'setup') {
      if (key === 'enter') {
        e.preventDefault();
        if (settings.tab === 'levels') startLevel(levelNow(store.get('levels', {})).id); // the Level to play next
        else start();
      }
      return;
    }
    if (game.phase === 'result') { // a Level's end: Enter takes its big button
      if (key === 'enter') {
        e.preventDefault();
        document.querySelector('#level-end .go')?.click();
      }
      return;
    }
    const action = { ' ': main, enter: next, arrowright: next, y: () => judge(true), n: () => judge(false), p: stopPlay, r: replay, s: singAgain, t: playYours, l: playLine, d: playDuet }[key];
    if (action) {
      e.preventDefault();
      action();
    }
  });
}

async function boot() {
  audioSession('playback'); // an iPhone's silent switch leaves the song, the Duet and the click on (the mic makes it play-and-record)
  applyText();
  game.card = new Scorecard({ card: $('card'), game: $('game'), stage, flash: $('flash'), score: $('score'), burst: new Burst($('burst')), sfx: game.sfx, text: TEXT });
  bindSetup();
  applyTheme();
  bindRound();
  bindVolumes();
  // one zoom on an iPhone: Safari leaves a pinch to the user whatever the viewport says, but lets its gestures be refused
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => e.preventDefault(), { passive: false });
  new ResizeObserver(() => fitLyric()).observe($('game')); // the lyric's row: shown, or the window resized
  document.fonts?.ready.then(() => fitLyric());
  setPhase('setup');
  renderSetup();
  if (!DEMO) openYouTube();
  openCamera();
  prefetchSoon(); // the first Guesses, while yam is on the setup screen
  requestAnimationFrame(frame);
}

if (!MOVING) boot();
