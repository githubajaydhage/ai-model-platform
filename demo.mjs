// The same rush twice: once with one copy of the model, once with the autoscaler.
// Usage: node demo.mjs (needs a cluster with KEDA and the images door:demo and model:demo)
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const PLAN = '1:30,6:150,1:30', sleep = ms => new Promise(r => setTimeout(r, ms)), file = name => new URL(`k8s/${name}.yaml`, import.meta.url).pathname;
const k = (...args) => { const r = spawnSync('kubectl', args, { encoding: 'utf8', maxBuffer: 1e9 }); if (r.status !== 0) throw new Error(`kubectl ${args.join(' ')}: ${r.stderr.slice(0, 600)}`); return r.stdout.trim(); };
const get = path => k('get', '--raw', `/api/v1/namespaces/ai/services/door:80/proxy/${path}`);

async function rush(auto) {
  k('delete', '-f', file('autoscaler'), '--ignore-not-found'); k('scale', 'deploy/model', '-n', 'ai', '--replicas=1'); k('rollout', 'status', 'deploy/model', '-n', 'ai', '--timeout=300s');
  if (auto) { k('apply', '-f', file('autoscaler')); k('wait', '-n', 'ai', '--for=condition=Ready', 'scaledobject/model', '--timeout=90s'); }
  for (let i = 0; JSON.parse(get('queue')).copies !== 1; i++) { if (i > 90) throw new Error('there is not exactly one copy'); await sleep(1000); }
  let out = '', start = 0; const copies = [];
  const people = spawn('kubectl', ['run', 'people', '-n', 'ai', '--rm', '-i', '--quiet', '--restart=Never', '--image=docker.io/library/door:demo', '--image-pull-policy=IfNotPresent', '--', 'ask', 'http://door/v1/chat/completions', PLAN]);
  people.stdout.on('data', d => { out += d; }); const done = new Promise(r => people.on('close', r));
  while (people.exitCode === null) {
    const q = JSON.parse(get('queue')); if (!start && q.questions) start = Date.now();
    if (start) copies.push([Math.round((Date.now() - start) / 1000), q.copies, q.questions]);
    await sleep(2000);
  }
  await done;
  const asked = JSON.parse(out.slice(out.indexOf('['))).map(a => ({ ...a, at: +a.at.toFixed(1), first: +a.first.toFixed(2), took: +a.took.toFixed(2) })).sort((a, b) => a.at - b.at);
  const good = asked.filter(a => a.status === 200 && a.first), busy = good.filter(a => a.at > 30 && a.at < 180).map(a => a.first).sort((a, b) => a - b), at = q => busy[Math.floor(q * (busy.length - 1))];
  let copySeconds = 0; copies.forEach(([t, c], i) => { copySeconds += c * ((copies[i + 1]?.[0] ?? t) - t); });
  const alone = good.filter(a => a.at < 30).map(a => a.first).sort((a, b) => a - b);
  const result = { answers: good.length, failed: asked.length - good.length, alone: alone[alone.length >> 1], half: at(0.5), most: at(0.95), tokens: good.reduce((n, a) => n + a.tokens, 0), copySeconds, asked: asked.map(a => [a.at, a.first, a.status]), copies };
  console.log(auto ? 'autoscaler' : 'one copy', JSON.stringify({ ...result, asked: undefined, copies: undefined })); return result;
}
k('apply', '-f', file('platform')); k('rollout', 'status', 'deploy/door', '-n', 'ai', '--timeout=300s');
const one = await rush(false), auto = await rush(true);
writeFileSync(new URL('web/rush.json', import.meta.url), JSON.stringify({ date: new Date().toISOString().slice(0, 10), kubernetes: JSON.parse(k('version', '-o', 'json')).serverVersion.gitVersion, model: 'Qwen3 0.6B', people: 6, one, auto }) + '\n');
if (one.failed || auto.failed || auto.most >= one.most) { console.error('The autoscaler did not help, or answers were lost.'); process.exit(1); }
