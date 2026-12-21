// Every word the game shows, in one place: tune the copy here, never in the code.

export const TEXT = {
  title: 'Imperfect Pitch',

  // setup
  playlist: 'Playlist', // a YouTube Music playlist: its songs in place of the filters below
  playlistNone: 'none',
  playlistOption: ({ by, count, views }) => [by, `${count} songs`, views ? `${new Intl.NumberFormat('en', { notation: 'compact' }).format(views)} views` : ''].filter(Boolean).join(' · '), // beside a listed one's title
  playlistUsed: (title, count) => `${title} · ${count} songs`, // the one it's using (a name typed: YouTube Music's)
  playlistLooking: 'Looking on YouTube Music…',
  noPlaylist: 'No YouTube Music playlist by that name',
  years: 'Years',
  genre: 'Genre',
  artist: 'Artist',
  pool: 'Pool',
  pools: { hits: 'Hits', known: 'Known', deep: 'Deep cuts' },
  preroll: 'Pre-roll',
  mic: 'Mic',
  defaultMic: 'Default mic',
  camera: 'Camera', // the Cam: you, on the top half
  defaultCam: 'Default camera',
  gate: 'Mic gate',
  any: 'any',
  demo: 'Demo mode',
  theme: 'Theme', // the look (yam, 2026-12-19: "maybe we can add theme dropdown so i can switch on phone to see which is better")
  themes: { classic: 'Classic', candy: 'Candy', device: 'Device' },
  start: 'Start',
  forget: n => `Forget seen songs (${n})`,

  // the Levels (yam, 2026-12-20: "ok lets do some gamification. i want a short ftue where we explain how the game
  // works. then lets do a couple of levels ..."; this copy pitched that day, then "good go")
  levels: 'Levels', // setup's first tab, and the way back to it from a Level's end
  freePlay: 'Free play', // setup's other tab: the filters and Start, as before
  levelName: (n, name) => `Level ${n} · ${name}`,
  levelNames: { 1: 'Classics' },
  levelAbout: (songs, pass) => `${songs} songs · pass ${pass}`,
  levelBest: n => `Best ${n}`,
  levelSoon: n => `Level ${n} · coming soon`, // the one after the last so far
  howTo: 'How to play', // the Tips again, on Level 1
  levelGoal: (n, songs) => `Level ${n} · ${songs} songs`, // as a Level starts
  levelGoalPass: pass => `Score ${pass} to pass`,
  levelMark: pass => `/${pass}`, // beside the Score in a Level
  levelPassed: 'Level passed!',
  levelNotYet: 'Not yet',
  levelScore: (n, of) => `${n} / ${of}`,
  levelNeeded: pass => `You needed ${pass}`,
  tryAgain: 'Try again',
  // the Tips: the first song anyone plays, one at a time, each on what it's about
  tips: {
    line: "Sing this line in the singer's key, from memory. You'll hear them right after.",
    ready: 'Tap Ready. Four clicks count you in, then sing on Sing!',
    card: 'Key counts most: did you start on their note? Notes and Steps score the rest of the tune.',
  },
  help: ['Space ready / lock / play / pause', 'Y nailed it', 'N missed', 'P stop / play', 'Enter skip / next', 'T your line', 'L singer\'s line', 'D duet', 'R replay', 'S retry', 'Esc setup'],

  // a guess
  loading: 'Picking a song…',
  ready: 'Ready', // the song on screen: the count starts on its press
  adFirst: "YouTube's ad first", // on Ready while YouTube plays an ad before the song (to pitch to yam)
  tapYouTube: 'Tap play on YouTube', // a phone won't let YouTube's player start by itself (to pitch to yam)
  getReady: 'Get ready', // through the count
  sing: 'Sing!', // the count's done, the Turn's on
  findingBeat: 'Finding the beat…',
  sangIn: 'You sang in',
  play: 'Play the song',
  hit: 'Nailed it',
  miss: 'Missed',
  next: 'Next song',
  stop: 'Stop',
  playAgain: 'Play from the start',
  skip: 'Skip',
  retry: 'Retry',
  yourLine: 'Your line',
  duet: 'Duet', // the song with Your line over it, synced (once the Points are in)
  song: 'Song', // the Volumes, over the chart: the song's… (Your line's: `you`)
  volumeSong: 'Song volume',
  volumeLine: 'Your line volume',

  // the Reveal
  spotOn: 'Spot on',
  low: 'low',
  high: 'high',
  finding: "Finding the singer's line…",
  singerLine: "Singer's line",
  noOriginal: "Couldn't find the singer's line",
  points: n => `${n}`, // a Whole line Turn's Points (beside the call), and the Game's Score, their sum (the top bar)
  parts: { key: 'Key', line: 'Notes', steps: 'Steps' }, // the Scorecard's parts, in its order
  partOf: of => `/${of}`,

  // the Scorecard
  you: 'You', // under yam's key…
  singer: 'Singer', // …and the singer's
  versus: 'vs',
  apart: (n, way) => `${n} semitone${n === 1 ? '' : 's'} ${way}`, // how far yam started from the singer's key
  grades: { perfect: 'Perfect', great: 'Nailed it', good: 'Got it', close: 'So close', missed: 'Missed', way: 'Way off' }, // the call, by its Grade

  // messages
  notHeard: "Didn't hear any singing yet",
  noRecording: "Couldn't record your line",
  noTracks: 'No songs with timed lyrics for these filters',
  noNewTracks: 'No new songs left for these filters',
  micBlocked: 'The mic is blocked: allow it in the address bar',
  camBlocked: 'The camera is blocked: allow it in the address bar',
  noCam: "Couldn't open the camera",
  songsDown: "Couldn't reach YouTube Music",
  youtubeDown: "Couldn't load YouTube's player", // the song plays in it (the Embed)
  notEmbedded: "YouTube won't play this song here: Skip it", // its owner won't have it played outside YouTube
  youtubeFailed: code => `YouTube couldn't play this song (error ${code})`,
  blocked: 'YouTube is blocking songs on this network for now', // its bot check (the server's log says more)
  offline: "New songs can't be read right now: playing songs read before", // no Reader (the Mac off): the Store's songs
  resting: 'Enough new songs read for today: playing songs read before', // the Reader's cap for the day
};
