#!/usr/bin/env node
/** Idempotent merge of data/food-import.json. See FOOD_PHOTO_CONTRACT.md. */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {fileURLToPath} from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {globalThis: {}, console};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'food-import.js'), 'utf8'), ctx);

const apply = ctx.applyFoodImport;
let failed = 0;
const fail = msg => { console.error('FAIL ' + msg); failed++; };
const clone = x => JSON.parse(JSON.stringify(x));

function ids(food){ return food.entries.map(e => e.coach && e.coach.photoId); }
let n = 0;
const nextId = () => 'id' + (++n);

function blank(){
  return {entries: [{id: 'hand', date: '2026-12-01', meal: 'snack', name: 'Apple', qty: '1', kcal: 95, p: 0, c: 25, f: 0}],
    snaps: [{id: 'pic-1', date: '2026-12-03', time: '12:10', meal: 'lunch', note: 'ate half', photos: ['pic-1.jpg', 'pic-1-2.jpg'], status: 'pending', question: ''}],
    coachApplied: [], coachImport: null, inboxTrash: []};
}

const file1 = {
  updated: '2026-12-03T18:00:00.000Z',
  entries: [{
    photo_id: 'pic-1', date: '2026-12-03', meal: 'lunch',
    coach_note: 'Half the fries.',
    photos: ['pic-1.jpg'],
    items: [
      {name: 'Cheese pizza', serving: '2 slices', p: 20, c: 56, f: 18, kcal: 460, confidence: 0.72},
      {name: 'French fries', serving: 'half a small carton', p: 2, c: 22, f: 8, kcal: 170, confidence: 0.4}
    ]
  }]
};

const food = blank();
const first = apply(food, file1, {id: nextId, now: '2026-12-03T18:05:00.000Z'});
if (!first.applied || first.added !== 2) fail('first import should add 2 items, got ' + JSON.stringify(first));
if (food.entries.length !== 3) fail('hand entry must stay, got ' + food.entries.length);
const logged = food.entries.filter(e => e.coach && e.coach.photoId === 'pic-1');
if (logged.length !== 2) fail('expected 2 coach rows');
if (logged[0].name !== 'Cheese pizza' || logged[0].qty !== '2 slices' || logged[0].meal !== 'lunch' || logged[0].kcal !== 460) fail('first item fields ' + JSON.stringify(logged[0]));
if (logged[0].coach.note !== 'Half the fries.' || logged[1].coach.note) fail('coach note belongs on the first item only');
if (logged[0].coach.confidence !== 0.72) fail('confidence');
if (food.snaps.length !== 0) fail('pending snap should be replaced');
if (!food.coachApplied.includes('pic-1')) fail('photo id not recorded');
if (!first.remove.includes('food-inbox/2026-12-03/pic-1.json')) fail('sidecar not queued for delete: ' + first.remove);
if (!first.remove.includes('food-inbox/2026-12-03/pic-1.jpg') || !first.remove.includes('food-inbox/2026-12-03/pic-1-2.jpg')) fail('both photos should be deleted: ' + first.remove);
if (first.remove.some(p => p.includes('..') || !p.startsWith('food-inbox/'))) fail('delete path escaped the inbox');

const snap = clone(food);
const again = apply(food, file1, {id: nextId, now: '2026-12-03T19:00:00.000Z'});
if (again.applied || again.added) fail('same updated timestamp must not re-apply');
if (JSON.stringify(food.entries) !== JSON.stringify(snap.entries)) fail('re-import changed entries');

const edited = clone(file1);
edited.updated = '2026-12-04T12:00:00.000Z';
edited.entries[0].items[0].kcal = 999;
edited.entries[0].items.push({name: 'Soda', serving: '1 can', p: 0, c: 39, f: 0, kcal: 150, confidence: 0.9});
const editRes = apply(food, edited, {id: nextId});
if (!editRes.applied || editRes.added !== 0) fail('newer file must apply without adding a known photo, got ' + JSON.stringify(editRes));
if (food.entries.filter(e => e.coach && e.coach.photoId === 'pic-1').length !== 2) fail('known photo was logged again');
if (food.entries.some(e => e.kcal === 999 || e.name === 'Soda')) fail('edited coach items must not overwrite or append');

edited.entries.push({
  photo_id: 'pic-2', date: '2026-12-04', meal: 'dinner',
  items: [{name: 'Chicken breast', serving: '6 oz', p: 52, c: 0, f: 6, kcal: 280, confidence: 0.81}]
});
edited.updated = '2026-12-04T13:00:00.000Z';
const second = apply(food, edited, {id: nextId});
if (second.added !== 1) fail('new photo should add one item, got ' + second.added);
if (ids(food).filter(x => x === 'pic-1').length !== 2) fail('pic-1 duplicated when pic-2 arrived');
if (!food.coachApplied.includes('pic-2')) fail('pic-2 not recorded');

food.entries = food.entries.filter(e => !(e.coach && e.coach.photoId === 'pic-1'));
edited.updated = '2026-12-04T14:00:00.000Z';
const afterDelete = apply(food, edited, {id: nextId});
if (afterDelete.added !== 0) fail('deleting coach rows must not re-log that photo');
if (food.entries.some(e => e.coach && e.coach.photoId === 'pic-1')) fail('pic-1 came back after delete');

const askFood = blank();
const askFile = {
  updated: '2026-12-03T20:00:00.000Z',
  entries: [{photo_id: 'pic-1', date: '2026-12-03', meal: 'lunch', needs_info: true, question: 'Was this a large or a personal?', items: [{name: 'Should not log', serving: '1', p: 1, c: 1, f: 1, kcal: 10, confidence: 1}]}]
};
const asked = apply(askFood, askFile, {id: nextId, now: '2026-12-03T20:01:00.000Z'});
if (!asked.applied || asked.added !== 0 || asked.needsInfo !== 1) fail('needs_info should not log items: ' + JSON.stringify(asked));
if (asked.remove.length) fail('needs_info must keep the inbox photos');
if (askFood.coachApplied.includes('pic-1')) fail('unresolved photo must stay eligible');
const card = askFood.snaps.find(s => s.id === 'pic-1');
if (!card || card.status !== 'needs_info' || card.question !== 'Was this a large or a personal?') fail('question not stored on the snap');
if (askFood.entries.some(e => e.name === 'Should not log')) fail('needs_info items were logged');

const resolved = clone(askFile);
resolved.updated = '2026-12-03T21:00:00.000Z';
resolved.entries = askFile.entries.concat([{
  photo_id: 'pic-1', date: '2026-12-03', meal: 'lunch', needs_info: false,
  items: [{name: 'Personal pizza', serving: '1', p: 12, c: 30, f: 10, kcal: 260, confidence: 0.66}]
}]);
const got = apply(askFood, resolved, {id: nextId});
if (got.added !== 1) fail('resolving needs_info should log once, got ' + got.added);
if (askFood.snaps.some(s => s.id === 'pic-1')) fail('resolved snap should leave the pending list');
const twice = clone(resolved);
twice.updated = '2026-12-03T22:00:00.000Z';
if (apply(askFood, twice, {id: nextId}).added !== 0) fail('resolved photo logged twice');

const order = blank();
apply(order, {
  updated: '2026-12-05T00:00:00.000Z',
  entries: [
    {photo_id: 'pic-9', date: '2026-12-05', meal: 'snack', items: [{name: 'Yogurt', serving: '1 cup', p: 17, c: 8, f: 0, kcal: 100, confidence: 0.5}]},
    {photo_id: 'pic-9', date: '2026-12-05', meal: 'snack', needs_info: true, question: 'too late'}
  ]
}, {id: nextId});
if (order.entries.filter(e => e.coach && e.coach.photoId === 'pic-9').length !== 1) fail('items then needs_info should keep the log');
if (order.snaps.some(s => s.id === 'pic-9' && s.status === 'needs_info')) fail('needs_info must not resurrect a logged photo');

const calc = {entries: [], snaps: [], coachApplied: [], coachImport: null};
apply(calc, {
  updated: '2026-12-06T00:00:00.000Z',
  entries: [{photo_id: 'pic-k', date: '2026-12-06', meal: 'brunch', items: [{name: 'Oats', serving: '1 cup', p: 10, c: 50, f: 5}]}]
}, {id: nextId});
const oats = calc.entries[0];
if (!oats || oats.meal !== 'snack' || oats.kcal !== Math.round(4 * 10 + 4 * 50 + 9 * 5)) fail('bad meal and missing kcal: ' + JSON.stringify(oats));
if (calc.coachImport.updated !== '2026-12-06T00:00:00.000Z') fail('updated stamp not stored');

const bad = blank();
const before = JSON.stringify(bad);
const invalid = apply(bad, {entries: []}, {id: nextId});
if (!invalid.error || JSON.stringify(bad) !== before) fail('invalid file must not mutate');

const example = JSON.parse(fs.readFileSync(path.join(root, 'food-import.example.json'), 'utf8'));
const ex = {entries: [], snaps: [], coachApplied: [], coachImport: null};
const ex1 = apply(ex, example, {id: nextId, now: '2026-12-03T16:00:00.000Z'});
if (!ex1.applied || ex1.added < 1 || ex1.needsInfo < 1) fail('example file did not import: ' + JSON.stringify(ex1));
const exCount = ex.entries.length;
if (apply(ex, example, {id: nextId}).applied) fail('example file was not idempotent');
if (ex.entries.length !== exCount) fail('example re-import changed the log');

const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!sw.includes("'liftlog-v8-6'")) fail('service worker cache should be liftlog-v8-6');
if (!sw.includes('./food-import.js')) fail('food-import.js is not precached');
if (!html.includes('food-import.js')) fail('index.html does not load food-import.js');

if (failed) process.exit(1);
console.log('OK food-import');
