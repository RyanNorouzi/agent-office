export const MAC = !!window.office?.mac, PC = MAC ? 'Mac' : 'PC';
// the five states an agent can be in; colour always comes with a word and a shape
export const ST = {
  working: { label: 'Working', color: '#12b52c', light: [.02, .85, .07], glyph: '▶' }, needs: { label: 'Needs you', color: '#fbb315', light: [1.25, .62, .04], glyph: '!' }, error: { label: 'Stopped with an error', short: 'Error', color: '#e5484d', light: [1.2, .09, .08], glyph: '✕' },
  done: { label: 'Finished', color: '#4a90e2', light: [.10, .38, 1.15], glyph: '✓' }, idle: { label: 'Idle', color: '#9aa2ab', light: [.10, .11, .12], glyph: '–' }, away: { label: 'Not running', color: '#6b737c', light: [0, 0, 0], glyph: '○' },
};
export const ORDER = ['needs', 'error', 'working', 'done', 'idle', 'away'];
export const ago = (t, now = Date.now()) => { if (!t) return ''; const s = Math.max(0, (now - t) / 1000); return s < 50 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + (Math.round(s / 86400) === 1 ? ' day ago' : ' days ago'); };
export const until = (t, now = Date.now()) => { if (!t) return ''; const s = (t - now) / 1000; return s < 0 ? 'due now' : s < 3600 ? 'in ' + Math.max(1, Math.round(s / 60)) + ' min' : s < 86400 ? 'in ' + Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min' : 'in ' + Math.round(s / 86400) + ' days'; };
export const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const KIND = { session: 'Claude session', helper: 'Helper', scheduled: 'Scheduled on this ' + PC, cloud: 'Scheduled in the cloud', local: 'Local AI' };

export const tokens = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : n >= 1000 ? Math.round(n / 1000) + ' thousand' : Math.round(n)) + ' tokens';
