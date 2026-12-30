// What PG1 knows about himself and his Command Centre: his avatar, where
// everything on the screen is, and what is on the operator's screen as he asks.
//
// The prompt budget (lib/promptBudget.mjs) leaves most feature descriptions
// out of an ordinary turn, and PG1 then said he had no avatar and no picture of
// his own app (29 Dec). SELF_MAP is short enough to go with every turn.
// screenBlock() adds the live screen when the message is about it.
//
// The browser sends codes and positions only (public/index.html
// screenReport()), never text from the page: a name on this list is written
// here, so nothing on the screen (a feed line, a message, a pasted note) can
// put words in PG1's instructions.

export const SELF_MAP = `[YOU AND YOUR COMMAND CENTRE]: You have a body the operator can see: your avatar, a robot in a navy and gold suit with a dark visor, a gold crest and the gold "1" shield on your chest. You stand in the middle of the home screen and, small and round, beside the menu button during a chat. Your eyes show what you are really doing: gold while keeping watch or speaking, blue while thinking or working, red when the threat level is high or a deploy or production needs a look. You move for a reason: down at the message box as Gift types, up at the City strip when a new event lands, towards a finger near you, away while thinking, a nod while you speak or when an answer lands. Tapping you shows one line about what you are doing. Say "my avatar", "I", "my eyes"; never say you have no avatar or are only text.
Where things are: top left the menu button, then PG1 (or your small avatar) and the status light; top right the AUTO switch with today's count of your own actions (tap it for the timeline), Save chat, and + for quick commands. Under that the City strip, the latest real event; tapping it opens PG1 City, your live 3D city defended against real events. On the home screen, you, a greeting and four shortcut cards; otherwise the conversation. At the bottom the message box with the paperclip, microphone, conversation mode, "/" commands and the send button. The menu: system status, notifications, Living lab, Autonomous timeline, Session threads, Vision matrix, Export transcript, Clear chat, hand-offs, voice settings and Appearance. The + menu: Threat radar, System status, Commerce, Vault, Vault sync, Voice profiles, All commands, Help and Error log. /sandbox opens Pg1-Universe.
Asked about yourself, your avatar or where something is, answer from this straight away, in your own words and without introducing yourself. Otherwise leave it out: never open a reply with your eyes, mood or suit, even if an earlier reply of yours did.`;

// Small talk keeps its small prompt (lib/promptBudget.mjs): the body only.
export const SELF_SHORT = '[YOU]: You have a body Gift can see: your avatar, a robot in navy and gold with a dark visor and the gold "1" shield on your chest, in the middle of the home screen and beside the menu button in a chat. Never say you have no avatar or are only text.';
export const selfMap = (smallTalk) => (smallTalk ? SELF_SHORT : SELF_MAP);

// code -> the name PG1 uses. The browser may only send these codes.
export const SCREEN_PARTS = Object.freeze({
  menu: 'the menu button', mini: 'your small avatar', light: 'the status light', auto: 'the AUTO switch', count: "today's count of your actions", save: 'Save chat', plus: 'the + quick commands button',
  strip: 'the City strip', avatar: 'your avatar', cards: 'the shortcut cards', box: 'the message box', clip: 'the paperclip', mic: 'the microphone', talk: 'conversation mode', slash: 'the / commands button', send: 'the send button'
});
export const SCREEN_VIEWS = Object.freeze({ home: 'the home screen', chat: 'this conversation', city: 'PG1 City', lab: 'the Living lab', radar: 'the Threat radar', sandbox: 'Pg1-Universe', menu: 'the menu', plus: 'the + menu', threads: 'Session threads', timeline: 'the Autonomous timeline', commands: 'the command list', vision: 'the Vision matrix', errors: 'the Error log' });
const MOODS = Object.freeze({ idle: 'keeping watch, eyes gold', thinking: 'thinking, eyes blue', working: 'working, eyes blue', speaking: 'speaking, eyes gold', alert: 'on alert, eyes red' });
const LEVELS = Object.freeze({ calm: 'calm', watch: 'watch', storm: 'high' });
const own = (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);

const ABOUT_SCREEN_RE = /\bavatar\b|\bscreen\b|\byour(?:self|\s+(?:body|face|eyes|look|suit))\b|\bsee\b|\blook(?:s|ing)?\b|\bwhere(?:'?s)?\b|\bfind\b|\bbutton|\bmenu\b|\btap\b|\bpress\b|\bopen\b|\bcity\b|\bstrip\b|\btop\b|\bbottom\b|\bleft\b|\bright\b|\bcorner\b|command\s+cent|\bapp\b|\baware\b|\bswitch\b|\bicon/i;
export const asksAboutScreen = (text) => ABOUT_SCREEN_RE.test(String(text || ''));

// A place in words from its middle, in hundredths of the screen.
function place(x, y) {
  const v = y < 18 ? 'top' : y > 82 ? 'bottom' : y < 42 ? 'upper part' : y > 60 ? 'lower part' : 'middle';
  const h = x < 34 ? 'left' : x > 66 ? 'right' : 'centre';
  return v === 'middle' && h === 'centre' ? 'middle' : `${v}, ${h}`;
}

// screen: { view, mood, level, auto, count, dark, parts: [[code, x, y], ...] }
export function screenBlock(screen, text = '') {
  if (!screen || typeof screen !== 'object' || Array.isArray(screen) || !asksAboutScreen(text)) return '';
  const lines = [];
  const view = own(SCREEN_VIEWS, screen.view); if (view) lines.push(`Open: ${view}`);
  const mood = own(MOODS, screen.mood); if (mood) lines.push(`Your avatar: ${mood} (as the message was sent)`);
  const level = own(LEVELS, screen.level); if (level) lines.push(`Threat level on the strip: ${level}`);
  if (typeof screen.auto === 'boolean') lines.push(`AUTO is ${screen.auto ? 'on' : 'off'}${Number.isInteger(screen.count) && screen.count >= 0 && screen.count < 100000 ? `, count today ${screen.count}` : ''}`);
  if (typeof screen.dark === 'boolean') lines.push(`Appearance: ${screen.dark ? 'dark' : 'light'}`);
  const seen = new Set(); const parts = [];
  for (const p of Array.isArray(screen.parts) ? screen.parts.slice(0, 24) : []) {
    if (!Array.isArray(p)) continue; const name = own(SCREEN_PARTS, p[0]);
    if (!name || seen.has(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2]) || p[1] < 0 || p[1] > 100 || p[2] < 0 || p[2] > 100) continue;
    seen.add(p[0]); parts.push(`${name} (${place(p[1], p[2])})`);
  }
  if (parts.length) lines.push(`On screen now: ${parts.join('; ')}`);
  if (!lines.length) return '';
  return `\n\n[YOUR SCREEN RIGHT NOW (reported by the operator's browser)]:\n${lines.map((l) => `- ${l}`).join('\n')}\nThis is your live view of the Command Centre. You do not see the words in the feed or what is behind another window here.`;
}
