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
$('made').textContent = `Measured on ${new Date(data.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} on Kubernetes ${data.kubernetes}. Each copy had one processor core. The test runs again with every change and every week.`;
