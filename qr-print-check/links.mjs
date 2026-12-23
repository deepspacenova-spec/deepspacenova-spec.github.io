// Link checks for the codes found in a PDF. Pure functions: no DOM, no network, nothing is opened.
const DOUBLED = /^https?:\/*\s*https?:/i;
export const isWeb = t => { if (DOUBLED.test(t) || /\s/.test(t)) return false; try { const u = new URL(t); return /^https?:$/.test(u.protocol) && /\.[^.]+$/.test(u.hostname); } catch { return false; } };

// What is wrong with the link itself. Contact cards, Wi-Fi, phone numbers and so on are left alone.
export function linkFault(t) {
  if (DOUBLED.test(t)) return { k: 'doubled', t: 'The start of the link (https://) appears twice.' };
  if (/^\s*https?:/i.test(t)) {
    if (/\s/.test(t)) return { k: 'space', t: 'There is a space in the link.' };
    return isWeb(t) ? null : { k: 'broken', t: 'This is not a complete web address.' };
  }
  if (/^([a-z0-9-]+\.)+[a-z]{2,}([/?#]\S*)?$/i.test(t)) return { k: 'no-scheme', t: 'There is no https:// at the start. Some phones will show this as text instead of opening it.' };
  return null;
}

// Scheme and domain are not case sensitive; everything after them can be.
export const norm = t => t.trim().replace(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)/i, (m, a, b) => a.toLowerCase() + b.toLowerCase()).replace(/^(https?:\/\/[^/?#]+)\/?$/, '$1/');
const loose = t => norm(t).toLowerCase().replace(/^(https?:\/*\s*)+/, '').replace(/^www\./, '').replace(/\/(?=$|[?#])/, '');

export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); low = Math.min(low, c[j]); }
    if (low > max) return max + 1;
    p = c;
  }
  return p[b.length];
}

export const parseList = s => [...new Set(s.split(/[\r\n\t]+/).map(x => x.trim().replace(/^"|"$/g, '')).filter(Boolean))];

// codes: [{ text }]. Returns a label for each code, and the listed links that no code uses.
export function compare(codes, expected) {
  const want = new Map(expected.map(e => [norm(e), e]));
  const used = new Set(codes.filter(c => c.text).map(c => norm(c.text)).filter(n => want.has(n)));
  const free = [...want].filter(([n]) => !used.has(n)), near = new Set();
  const labels = codes.map(c => {
    if (!c.text) return { k: 'unread' };
    const n = norm(c.text);
    if (want.has(n)) return { k: 'match' };
    let best = null;
    for (const [m, e] of free) { const d = loose(m) === loose(n) ? 0 : distance(n, m, 2); if (d <= 2 && (!best || d < best.d)) best = { d, m, e }; }
    if (best) { near.add(best.m); return { k: 'near', like: best.e, t: `Not on your list, but almost the same as ${best.e}` }; }
    return { k: 'unlisted', t: 'Not on your list.' };
  });
  return { labels, missing: free.filter(([n]) => !near.has(n)).map(([, e]) => e) };
}

// Groups of positions that share one link. Often intended, so this is information, not a fault.
export function repeats(codes) {
  const by = new Map();
  codes.forEach((c, i) => { if (c.text) { const n = norm(c.text); by.set(n, [...(by.get(n) || []), i]); } });
  return [...by.values()].filter(v => v.length > 1);
}

// A leading = + - @ would run as a formula in a spreadsheet, so it is kept as text.
const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export const csv = rows => '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
