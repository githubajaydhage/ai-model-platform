import { button, scene } from './scene.mjs';
const $ = id => document.getElementById(id), el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
const svg = (tag, at, text) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); if (text) n.textContent = text; return n; };
const data = await (await fetch('rush.json')).json(), s = x => x < 0.95 ? `${Math.round(x * 1000)} ms` : `${x < 10 ? x.toFixed(1) : Math.round(x)} s`, SLOW = 3;
$('title').textContent = `Six people at once: ${s(data.one.most)} until the first word with one copy, ${s(data.auto.most)} with the autoscaler.`;
const long = Math.max(...data.one.copies.map(c => c[0]), ...data.auto.copies.map(c => c[0])), top = Math.ceil(Math.max(...data.one.asked.map(a => a[1]), ...data.auto.asked.map(a => a[1])) / 5) * 5;
function chart(w) {
  const W = 560, H = 190, x = t => 34 + t / long * (W - 38), y = v => H - v / top * (H - 14), out = svg('svg', { viewBox: `0 0 ${W} ${H + 24}`, role: 'img', 'aria-label': `Each question is a dot. Half of them got the first word within ${s(w.half)}, 95 of 100 within ${s(w.most)}.` });
  w.copies.forEach(([t, c], i) => { const next = w.copies[i + 1]?.[0] ?? t; out.append(svg('rect', { class: 'copies', x: x(t).toFixed(1), y: (H - c * 16).toFixed(1), width: Math.max(0, x(next) - x(t)).toFixed(1), height: c * 16 })); });
  for (const [t, first] of w.asked) out.append(svg('circle', { class: first > SLOW ? 'dot slow' : 'dot', cx: x(t).toFixed(1), cy: y(first).toFixed(1), r: 3.4 }));
  out.append(svg('line', { class: 'base', x1: 34, x2: W, y1: H, y2: H }), svg('text', { x: 0, y: 14 }, `${top} s`), svg('text', { x: 0, y: H }, '0 s'), svg('text', { x: 34, y: H + 18 }, 'start'), svg('text', { x: W, y: H + 18, 'text-anchor': 'end' }, `${Math.round(long / 60 * 10) / 10} minutes`)); return out;
}
const WAYS = [['one', 'One copy'], ['auto', 'With the autoscaler']];
$('ways').append(...WAYS.map(([id, title]) => { const w = data[id], most = Math.max(...w.copies.map(c => c[1])); return el('section', 'plate way', el('h2', '', title), el('b', 'big', s(w.most)), el('p', '', `is how long people waited for the first word during the rush, 95 of 100 of them at most. Alone, it takes ${s(w.alone)}.`), chart(w), el('p', 'key', el('span', '', 'a question'), el('span', 'k2', `more than ${SLOW} s of waiting`), el('span', 'k3', 'copies of the model')), el('p', '', `${w.answers} answers, ${w.failed || 'none'} lost. ${most === 1 ? 'Always one copy.' : `Up to ${most} copies.`}`)); }));
function cost() {
  const price = 0.02 * 500 ** ($('price').value / 100), money = v => `$${v < 0.1 ? v.toFixed(3) : v < 100 ? v.toFixed(2) : Math.round(v)}`; // from 2 cents to 10 dollars an hour
  $('says').textContent = `One copy costs ${money(price)} an hour`;
  $('costs').replaceChildren(...WAYS.map(([id, title]) => { const w = data[id]; return el('div', '', el('b', '', money(w.copySeconds / 3600 * price / w.answers * 1000)), el('p', '', `for 1,000 answers. ${title}, ${Math.round(w.tokens / w.answers)} tokens an answer, question included.`)); }));
}
$('price').oninput = cost; cost();
$('made').textContent = `Measured on ${new Date(data.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} on Kubernetes ${data.kubernetes}. Each copy had one processor core. The test runs again with every change to the code and every week.`;
// A small model of the platform that you can load yourself. It answers as fast as the real one did in the test.
const rush = data.one.copies.filter(c => c[2] > 1).map(c => c[0]), from = rush[0], to = rush.at(-1), real = (to - from) / data.one.asked.filter(a => a[0] >= from && a[0] < to).length, SLOWER = 4;
let people = 1, auto = false, runs = false;
const view = scene($('scene'), 'People ask questions at a door. The door gives each question to a copy of the model that is free. There can be up to three copies.', (m, narrow) => {
  m.size(...(narrow ? [360, 560] : [860, 300]));
  const w = narrow ? { door: m.box(90, 128, 180, 64, 'Door', 'nobody waits'), copies: [250, 336, 422].map((y, i) => m.box(60, y, 240, 66, `Copy ${i + 1}`)), big: m.text(60, 540, '', 'big'), label: m.text(200, 536, 'until the first word', 'small') } : { door: m.box(270, 100, 170, 70, 'Door', 'nobody waits'), copies: [14, 112, 210].map((y, i) => m.box(600, y, 230, 74, `Copy ${i + 1}`)), big: m.text(270, 240, '', 'big'), label: m.text(270, 264, 'until the first word', 'small') };
  w.people = Array.from({ length: 12 }, (_, i) => { const at = narrow ? [30 + i % 6 * 60, 34 + (i / 6 | 0) * 48] : [40 + i % 3 * 62, 44 + (i / 3 | 0) * 70]; return { at, icon: m.icon('person', ...at, 30) }; });
  return w;
});
const live = async (p, w) => {
  const queue = [], waits = [], copies = w.copies.map((box, i) => ({ box, up: i === 0, busy: false })); let inside = 0;
  const paint = () => { copies.forEach(c => { c.box.state(c.up ? c.busy ? 'on' : '' : 'gone'); c.box.sub(c.up ? c.busy ? 'answers …' : 'free' : c.starts ? 'starts …' : 'off'); }); w.door.sub(queue.length ? `${queue.length} waiting` : 'nobody waits'); w.door.state(queue.length > 2 ? 'bad' : ''); w.people.forEach((x, i) => { x.icon.style.opacity = i < people ? 1 : 0.18; }); };
  const next = () => { for (const c of copies) if (c.up && !c.busy && queue.length) { c.busy = true; queue.shift()(c); } paint(); };
  const person = async i => { await p.wait(i * 170); for (;;) {
    if (i >= people) { await p.wait(200); continue; }
    await p.fly([w.people[i].at, w.door.at], 'ask', 450); const start = performance.now(); inside++; const c = await new Promise(r => { queue.push(r); next(); }), waited = (performance.now() - start) / 1000 / SLOWER;
    await p.fly([w.door.at, c.box.at], 'ask', 200); waits.push(waited); if (waits.length > people) waits.shift(); w.big.textContent = s(waits.reduce((a, b) => a + b, 0) / waits.length + data.one.alone);
    await p.wait(real * SLOWER * 1000); c.busy = false; inside--; next(); await p.fly([c.box.at, w.door.at, w.people[i].at], waited > 1 ? 'bad' : 'ok', 600);
  } };
  const scaler = async () => { let calm = 0; for (;;) { await p.wait(1500); const want = auto ? Math.min(3, Math.max(1, Math.ceil(inside / 2))) : 1, off = copies.find((c, i) => i < want && !c.up), idle = copies.findLast((c, i) => i >= want && c.up && !c.busy);
    if (off) { calm = 0; off.starts = true; paint(); await p.wait(2200); off.starts = false; off.up = true; next(); } else if (idle && (!auto || ++calm > 3)) { idle.up = false; paint(); } } };
  paint(); await Promise.all([scaler(), ...w.people.map((_, i) => person(i))]);
};
const change = f => () => { f(); less.disabled = people < 2; more.disabled = people > 11; scale.setAttribute('aria-pressed', auto); scale.textContent = auto ? 'Autoscaler is on' : 'Switch the autoscaler on'; if (!runs) { runs = true; view.run(live); }
  view.note.textContent = `${people === 1 ? 'One person asks' : `${people} people ask`} again and again. ${auto ? 'When more than two questions are inside, another copy starts.' : people > 2 ? 'There is one copy, so they wait for each other.' : 'One copy is enough for that.'} Shown ${SLOWER} times slower than in the test, where an answer took ${s(real)}.`; };
const more = button('One more person', change(() => { people++; }), ''), less = button('One less', change(() => { people--; })), scale = button('Switch the autoscaler on', change(() => { auto = !auto; })), six = button('Six people, as in the test', change(() => { people = 6; }));
$('knobs').append(more, less, six, scale); less.disabled = true; view.note.textContent = 'One person asks, and one copy of the model answers. Add more people and watch the door.';
