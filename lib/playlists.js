// The Playlist's list (yam, 2026-12-16: "can we send another agent to add some playlists so users can choose from more
// easily?(for example top indie hits 2015 etc. but not made up, things that youtube music already has)"): real YouTube
// Music playlists, each read on YouTube Music through the game's own yt-dlp lookup on the day it says, never made up:
// its id, its title as YouTube Music shows it, whose it is, and how many songs it had then; the decade it's for is ours. Picked (or its title typed)
// in setup, its songs are the Catalog; any other name typed goes to YouTube Music's own search (youtube.mjs
// `findPlaylist`).

import { norm } from './tracks.js';

export const READ_ON = '2026-12-16';

/** A YouTube Music playlist's id: its own (RDCLAK5uy_…), an album's (OLAK5uy_…), people's (PL…). */
export const PLAYLIST_ID = /^(RDCLAK5uy_|OLAK5uy_|PL)[\w-]{10,60}$/;

/**
 * By decade (`decade`: the one it's for, as its title names it, or its songs' for Britpop and disco; null: any), the
 * oldest first, then the ones for any decade. More oldies since yam, 2026-12-16: "add more oldies playlists. 60's 70's
 * 80's". YouTube Music's own (RDCLAK5uy_…) give no views; people's and labels' do (views then). Read and left out:
 * another country's scene (the searches' noise): Bollywood Workout, '10s Bollywood Dance, The Hits: 10s K-Pop, The
 * Turkish Hits: 10s, Asha Bhosle: 60s Hits, Old Hindi Romantic Songs; nothing to sing: INDIE FOLK - SUMMER 2015 (long
 * mixes), '60s Surf Rock (mostly instrumentals); Classic Soul Christmas; Funk & Soul Power (no one decade); a title
 * already listed, so typing it picks one (The Hits: 60s, a second '70s Rock, a second '80s Dance); and lists one here
 * has the same of: 80s Pop Party, Top 100 songs of 2015 & 2016 by Tir Key, 2000s Pop Punk Hits, 60s Soul Music Hits
 * Playlist, 70s Rock Essentials, 70s Soft Rock Music Hits Playlist, 70s Disco Songs, Late 70s Soul, Funk & Disco Music.
 * @type {{ id: string, title: string, by: string, count: number, views?: number, decade: number | null }[]}
 */
export const PLAYLISTS = [
  { id: "RDCLAK5uy_nK5Gc1RXC3Qj5f6q2q8yKSNHP9bc-5td0", title: "The Hits: '60s", by: "YouTube Music", count: 126, decade: 1960 },
  { id: "RDCLAK5uy_mMhdDBWLYGoXD0Bm-Hf2wnugbZzcNSw6A", title: "Motown in the '60s", by: "YouTube Music", count: 55, decade: 1960 },
  { id: "RDCLAK5uy_lGEZwG4gR8OEKC55Ofj-bLT0IDkr8b6BY", title: "'60s R&B + Soul", by: "YouTube Music", count: 114, decade: 1960 },
  { id: "RDCLAK5uy_kI6GIjGYJRkOWHZe86i1fAqaAhzg06Zf4", title: "'60s Folk Rock", by: "YouTube Music", count: 105, decade: 1960 },
  { id: "RDCLAK5uy_lUKYhPW866fkDAQtEn3z8hXryUTppYTeQ", title: "'60s Sunshine Pop", by: "YouTube Music", count: 53, decade: 1960 },
  { id: "PLGBuKfnErZlCkRRgt06em8nbXvcV5Sae7", title: "60s Hits - Sixties Greatest Music Hits (Best 60's Songs Playlist)", by: "Redlist Decades", count: 100, views: 66413592, decade: 1960 },
  { id: "PL7971024A1ED55A4A", title: "MUSIC - 1960's BRITISH INVASION", by: "SouthBayRick", count: 114, views: 2948783, decade: 1960 },
  { id: "RDCLAK5uy_l9zGPtwEeIpwVXtBZ216yRhklsre5bbOM", title: "The Hits: '70s", by: "YouTube Music", count: 145, decade: 1970 },
  { id: "RDCLAK5uy_msHfP2FblzN2Od67unOFIbavqlNIvTII4", title: "Number 1s of the 70s", by: "YouTube Music", count: 76, decade: 1970 },
  { id: "RDCLAK5uy_m8tb7ahoXoyC82BkVgvWpJo2TUw8VnrlI", title: "'70s Rock", by: "YouTube Music", count: 89, decade: 1970 },
  { id: "RDCLAK5uy_maC8_YA458CPC-VeeLpyPPJbj2mA9Y6lY", title: "'70s Lite Hits", by: "YouTube Music", count: 98, decade: 1970 },
  { id: "RDCLAK5uy_lwXnxGJ28lRP8WzewNcEpQKoSkysytWfU", title: "Classic Disco Hits", by: "YouTube Music", count: 79, decade: 1970 },
  { id: "PLLFWrh68-XMRGLYQUafmGbi48uT7uOrRU", title: "70's songs you may have forgotten", by: "Liz S", count: 275, views: 22087975, decade: 1970 },
  { id: "RDCLAK5uy_k0l94lEKnWoV7TFPCbdtubvekIRsNAlyE", title: "The Hits: '80s", by: "YouTube Music", count: 97, decade: 1980 },
  { id: "RDCLAK5uy_k1Wu8QbZASiGVqr1wmie9NIYo38aBqscQ", title: "'80s Pop", by: "YouTube Music", count: 101, decade: 1980 },
  { id: "RDCLAK5uy_nKfNEHo6Yu1lao4pamzirHgatT0liBhzY", title: "Feelin' Good in the '80s", by: "YouTube Music", count: 100, decade: 1980 },
  { id: "RDCLAK5uy_lvHI2Z7dSfpD5g8wvmePjWPfYwq5IgkLo", title: "'80s Rock", by: "YouTube Music", count: 121, decade: 1980 },
  { id: "RDCLAK5uy_maCVamCosYLtz7MRW_uNPyqCdMwZ1FTLs", title: "'80s Rock Ballads", by: "YouTube Music", count: 70, decade: 1980 },
  { id: "RDCLAK5uy_l6kL_b50WBydgZr18yRk1axaBan0R6hAk", title: "'80s Dance", by: "YouTube Music", count: 80, decade: 1980 },
  { id: "PLmXxqSJJq-yWTswOPWtZVTrs5ZAAjFB_j", title: "80s Alternative Music | 80s Alternative Playlist: New Wave, Post-Punk, Power Pop", by: "RHINO", count: 101, views: 12372146, decade: 1980 },
  { id: "RDCLAK5uy_m_h-nx7OCFaq9AlyXv78lG0AuloqW_NUA", title: "'90s Alternative", by: "YouTube Music", count: 126, decade: 1990 },
  { id: "RDCLAK5uy_nDr_XE0yMia3wba_v4QN4OlDUoOVxwsGY", title: "'90s Indie + Alternative", by: "YouTube Music", count: 67, decade: 1990 },
  { id: "PLJIN4yerwBlFOjuxrHfLtSYe3Fzm1pl7x", title: "100 Best Britpop Songs", by: "Andreas Reinecker", count: 100, views: 7215510, decade: 1990 },
  { id: "RDCLAK5uy_l0pAECrSAnyfXn-bgZ6XveIzAjDixOiX0", title: "'90s Hip Hop", by: "YouTube Music", count: 75, decade: 1990 },
  { id: "RDCLAK5uy_kPjcoqujX4nTKs3YhCKNIZtS67cICOsYc", title: "'90s Pop-Punk", by: "YouTube Music", count: 84, decade: 1990 },
  { id: "RDCLAK5uy_l2pHac-aawJYLcesgTf67gaKU-B9ekk1o", title: "The Hits: '00s", by: "YouTube Music", count: 165, decade: 2000 },
  { id: "RDCLAK5uy_kUJkmMyOVjf-PScW63_apL17vbrYUNVeA", title: "'00s Alternative", by: "YouTube Music", count: 136, decade: 2000 },
  { id: "RDCLAK5uy_mDjgFurKZ7-JQgQUoNVU0Ydwb_g6oqMvI", title: "'00s Indie", by: "YouTube Music", count: 124, decade: 2000 },
  { id: "RDCLAK5uy_lrVou0QkVsl1rqAqEwRYeEVfzqBgZtWnI", title: "'00s Indie + Alternative", by: "YouTube Music", count: 101, decade: 2000 },
  { id: "RDCLAK5uy_lnCm_XtFBPLTWRpMKfqiemrdBkBM7OtPc", title: "'00s Pop-Punk", by: "YouTube Music", count: 82, decade: 2000 },
  { id: "PLauce8rqVbYzfKsCa2C2Fmyvs95k7L-Ye", title: "2000's Emo", by: "Tyler Brua", count: 96, views: 14121968, decade: 2000 },
  { id: "RDCLAK5uy_n4g8XbXdlPTtik7Fwl4RU3Gij-63HBsmo", title: "'00s Hip Hop", by: "YouTube Music", count: 200, decade: 2000 },
  { id: "RDCLAK5uy_kBx-sjelcdmAxRchYQcbAMna5ZWfz3qw8", title: "'00s R&B", by: "YouTube Music", count: 96, decade: 2000 },
  { id: "RDCLAK5uy_mxtFfheklLrGa6G273CV86EhAG9yZiElc", title: "Dip It Low: '00s R&B Party", by: "YouTube Music", count: 75, decade: 2000 },
  { id: "RDCLAK5uy_k6FEgr-_4EVPoITSfmGGCMt1M6WtLBLbU", title: "Y2K Pop Party", by: "YouTube Music", count: 36, decade: 2000 },
  { id: "RDCLAK5uy_mGYde2Wyx9INZd6GbPcMWkxDOu6Utmedw", title: "The Hits: '10s", by: "YouTube Music", count: 101, decade: 2010 },
  { id: "RDCLAK5uy_nxuz8sV0R7aWiLsbDv5W9_Bvp0X9PxFjY", title: "'10s Pop", by: "YouTube Music", count: 105, decade: 2010 },
  { id: "RDCLAK5uy_mQd1cVWZlHMFwVbmerTgLJUdS3ZQFL5xk", title: "'10s Alternative", by: "YouTube Music", count: 106, decade: 2010 },
  { id: "PLkDKrvB3BwsDRkU1KSqPV71ieycPRzkhh", title: "TOP 100 Songs of 2015 & 2016 | Billboard Playlist", by: "Michael T", count: 346, views: 21150471, decade: 2010 },
  { id: "RDCLAK5uy_m9Rw_g5eCJtMhuRgP1eqU3H-XW7UL6uWQ", title: "Indie Anthems", by: "YouTube Music", count: 110, decade: null },
  { id: "RDCLAK5uy_ktv79aJ_zAi049KdFWFaAZEfgnm5jNZpk", title: "Indie Heatwave", by: "YouTube Music", count: 81, decade: null },
  { id: "PLOhV0FrFphUfHqxfhIBju7zu_2CTqG01F", title: "Best Indie Rock Songs/ Alternative Playlist", by: "Music & Trends", count: 180, views: 22223245, decade: null },
  { id: "RDCLAK5uy_l3PeyHeqJh1dR78WjfsMJwRHJx9ofMvvc", title: "Modern Rock Hits", by: "YouTube Music", count: 224, decade: null },
  { id: "RDCLAK5uy_mPqT1su7A0jeg2kTWdhj7I6JyDfwD4O-4", title: "Rage Rock", by: "YouTube Music", count: 99, decade: null },
  { id: "RDCLAK5uy_lWy02cQBnTVTlwuRauaGKeUDH3L6PXNxI", title: "Feel-Good Classic Rock", by: "YouTube Music", count: 96, decade: null },
  { id: "RDCLAK5uy_kP2172rQNb3KFXz880xp6M98R_ME5CIKA", title: "Hip-Hop Classics", by: "YouTube Music", count: 90, decade: null },
  { id: "RDCLAK5uy_lioDBH5_01phR1xiypkAx0t4u5AsJobFg", title: "Motown Dance Party", by: "YouTube Music", count: 63, decade: null },
  { id: "RDCLAK5uy_mAS17Kus0n-4lqR-KhwQBCy5vM1rPwfWo", title: "Dancing to the Oldies", by: "YouTube Music", count: 101, decade: null },
];

/**
 * What the Playlist field asks the server for: a listed playlist's id when its title is typed (any case or
 * punctuation), a playlist's id from a pasted YouTube Music link, else the name as typed ('' = no Playlist).
 */
export function playlistAsked(text) {
  const typed = String(text ?? '').trim();
  if (!typed) return '';
  const linked = typed.match(/[?&]list=([\w-]+)/);
  if (linked) return linked[1];
  const listed = PLAYLISTS.find(p => norm(p.title) === norm(typed));
  return listed ? listed.id : typed;
}

/** A listed playlist by its id (null: not one of the list). */
export const listedPlaylist = id => PLAYLISTS.find(p => p.id === id) ?? null;
