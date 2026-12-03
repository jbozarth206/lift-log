/* Merge data/food-import.json into a food log. Pure aside from the object you pass in.
   Contract: FOOD_PHOTO_CONTRACT.md. Idempotent by photo_id. */
(function (root) {
  'use strict';
  const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const MAX_ITEMS = 25;

  function stamp(iso) {
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : NaN;
  }
  function clip(x, n) {
    return x == null ? '' : String(x).trim().slice(0, n);
  }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  function safeId(x) {
    const s = clip(x, 80);
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(s) ? s : '';
  }
  function safeName(x) {
    const base = String(x || '').split('/').pop();
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(base) ? base : '';
  }
  function macro(x, hi) {
    if (x === null || x === undefined || x === '') return null;
    const n = +x;
    if (!Number.isFinite(n) || n < 0 || n > hi) return null;
    return Math.round(n * 10) / 10;
  }
  function cleanItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = clip(raw.name, 80);
    if (!name) return null;
    const p = macro(raw.p, 1000) || 0, c = macro(raw.c, 2000) || 0, f = macro(raw.f, 1000) || 0;
    let kcal = macro(raw.kcal, 10000);
    kcal = kcal == null ? Math.round(4 * p + 4 * c + 9 * f) : Math.round(kcal);
    let confidence = null;
    if (raw.confidence != null && raw.confidence !== '' && Number.isFinite(+raw.confidence)) {
      confidence = Math.round(Math.min(1, Math.max(0, +raw.confidence)) * 100) / 100;
    }
    return {name, serving: clip(raw.serving, 40), p, c, f, kcal, confidence};
  }
  function inboxPaths(photoId, date, snap, extra) {
    const base = 'food-inbox/' + date + '/';
    const names = [];
    const add = n => { const s = safeName(n); if (s && !names.includes(s)) names.push(s); };
    if (snap && Array.isArray(snap.photos)) snap.photos.forEach(add);
    if (Array.isArray(extra)) extra.forEach(add);
    if (!names.length) add(photoId + '.jpg');
    return [base + photoId + '.json'].concat(names.map(n => base + n)).filter(p => /^food-inbox\/\d{4}-\d{2}-\d{2}\/[A-Za-z0-9._-]+$/.test(p));
  }

  /**
   * Merge one food-import file into `food` (db.food).
   * A photo_id already in food.coachApplied, or already on a logged entry, is never logged again.
   * needs_info does not log items and does not count as applied, so a later entry with the same photo_id can.
   * Returns {applied, added, needsInfo, skipped, error?, remove, dates}.
   */
  function applyFoodImport(food, file, opts) {
    const empty = {applied: false, added: 0, needsInfo: 0, skipped: 0, remove: [], dates: []};
    if (!food || typeof food !== 'object' || !file || typeof file !== 'object' || !Array.isArray(file.entries) || !file.updated || !Number.isFinite(stamp(file.updated))) {
      return Object.assign({error: 'invalid'}, empty);
    }
    if (!Array.isArray(food.entries)) food.entries = [];
    if (!Array.isArray(food.snaps)) food.snaps = [];
    if (!Array.isArray(food.coachApplied)) food.coachApplied = [];
    const prev = food.coachImport && food.coachImport.updated;
    if (prev && stamp(file.updated) <= stamp(prev)) return empty;
    const applied = new Set(food.coachApplied.map(String));
    for (const e of food.entries) if (e && e.coach && e.coach.photoId) applied.add(String(e.coach.photoId));
    const idFn = opts && opts.id || (() => 'fi' + Math.random().toString(36).slice(2, 10));
    const now = opts && opts.now || new Date().toISOString();
    let added = 0, needsInfo = 0, skipped = 0;
    const remove = [], dates = [];
    for (const raw of file.entries) {
      if (!raw || typeof raw !== 'object') { skipped++; continue; }
      const photoId = safeId(raw.photo_id);
      if (!photoId || !validDate(raw.date)) { skipped++; continue; }
      if (applied.has(photoId)) { skipped++; continue; }
      const snap = food.snaps.find(s => s && s.id === photoId);
      const meal = MEALS.includes(raw.meal) ? raw.meal : (snap && MEALS.includes(snap.meal) ? snap.meal : 'snack');
      if (raw.needs_info === true) {
        needsInfo++;
        const question = clip(raw.question, 300) || 'Coach needs a clearer photo or a note.';
        if (snap) { snap.status = 'needs_info'; snap.question = question; }
        else food.snaps.push({id: photoId, date: raw.date, time: '', meal, note: '', photos: [], status: 'needs_info', question, at: now});
        if (!dates.includes(raw.date)) dates.push(raw.date);
        continue;
      }
      const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
      if (!items.length) { skipped++; continue; }
      const note = clip(raw.coach_note, 300);
      items.forEach((it, i) => {
        const coach = {photoId, confidence: it.confidence};
        if (i === 0 && note) coach.note = note;
        food.entries.push({id: idFn(), date: raw.date, meal, name: it.name, qty: it.serving, kcal: it.kcal, p: it.p, c: it.c, f: it.f, coach});
        added++;
      });
      applied.add(photoId);
      if (!food.coachApplied.includes(photoId)) food.coachApplied.push(photoId);
      remove.push.apply(remove, inboxPaths(photoId, raw.date, snap, raw.photos));
      food.snaps = food.snaps.filter(s => !s || s.id !== photoId);
      if (!dates.includes(raw.date)) dates.push(raw.date);
    }
    food.coachImport = {updated: file.updated, importedAt: now, added, needsInfo};
    return {applied: true, added, needsInfo, skipped, remove, dates};
  }

  root.applyFoodImport = applyFoodImport;
})(typeof globalThis !== 'undefined' ? globalThis : this);
