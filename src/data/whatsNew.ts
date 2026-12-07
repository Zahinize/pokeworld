/** The release notes behind the wordmark's Beta tag — newest first, one line of body each. Keep to the last six or so. */
export interface WhatsNewEntry { date: string; title: string; body: string }
export const WHATS_NEW: WhatsNewEntry[] = [
  { date: '2026-12-07', title: 'Reef Festival', body: 'Until 6 January every reef celebrates: snow over the waves by day and most nights, the aurora after dark, Santa hats on the ice crew resting together on two big ice floes the sky flock raids (watch them fight back), harsh blizzards day and night that blow the sky flock off course and pile thick ice on the floes until the sun melts it, festive Chinchou lights and gifts on the sea floor on every level — and on the landing page a snowy night with Articuno circling the moon, Lapras ferrying hatted Spheal and Seel, and a carol medley.' },
  { date: '2026-12-04', title: 'Primal Kyogre', body: 'On half of Level 4 dives Kyogre takes back its true form at half HP: it drains the reef, grows to 9.5 m and brings the Primordial Sea — rain, lightning, whirlpools.' },
  { date: '2026-12-03', title: 'Boss signature moves', body: 'Origin Pulse, Water Spout and Wave Crash: every boss now fights with its own move from the games, telegraphed so you can read it.' },
  { date: '2026-12-03', title: 'Lighter on memory', body: 'A third less memory and an adaptive resolution with a battery saver, so the reef runs on more phones.' },
  { date: '2026-12-02', title: 'Whirlpool and Dive', body: 'Two new moves on the reef: a funnel that whirls its victim and a vanishing act that bursts up from below.' },
  { date: '2026-11-28', title: 'Leaderboards', body: 'Seven global boards and four per level, tracked from the dive to the server. Accounts climb them; guests can join any time.' },
];
