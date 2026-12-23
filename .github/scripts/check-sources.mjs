// Checks that the data sources answer from this machine. Reads only; needs no dependencies.
import { appendFileSync } from 'node:fs';

const BASE = 'https://fifaaddict.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const LIST_REQUESTS = 60;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

async function get(url, headers = {}) {
  const started = Date.now();
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...headers },
    signal: AbortSignal.timeout(20000),
  });
  const body = Buffer.from(await res.arrayBuffer());
  return { res, body, text: body.toString('utf8'), ms: Date.now() - started };
}

async function check(name, run) {
  let ok = false;
  let detail = '';
  try {
    ({ ok, detail } = await run());
  } catch (error) {
    detail = `${error.name}: ${error.cause?.code || error.message}`;
  }
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}

function describe({ res, text, ms }) {
  const blocked = res.headers.get('cf-mitigated') || (/just a moment|attention required/i.test(text) ? 'challenge page' : '');
  return `HTTP ${res.status}, ${text.length} bytes, ${ms}ms${blocked ? `, blocked: ${blocked}` : ''}`;
}

let html = '';
await check('FIFAAddict season page', async () => {
  const r = await get(`${BASE}/fo4db`);
  html = r.text;
  const seasons = (html.match(/name="season"/g) || []).length;
  return { ok: r.res.ok && seasons > 100, detail: `${describe(r)}, ${seasons} seasons` };
});

await check('FIFAAddict sprite CSS', async () => {
  const urls = [...new Set([...html.matchAll(/href="([^"]+\/ffaddv2\/[^"]+\.css)"/g)].map((m) => m[1]))];
  let rules = 0;
  for (const url of urls) rules += ((await get(new URL(url, BASE).href)).text.match(/\.badgedss\.y\w+\{/g) || []).length;
  return { ok: rules > 100, detail: `${urls.length} files, ${rules} sprite rules` };
});

await check('Sprite CSS fallback', async () => {
  const r = await get(`${BASE}/fco-upgrade-simulator/assets/images/badged.css`);
  return { ok: r.res.ok && r.text.includes('.badged.y100'), detail: describe(r) };
});

await check('Card background image', async () => {
  const r = await get(`${BASE}/fo4squad/assets/img/fo4cards/c881.png`);
  return { ok: r.res.ok && r.res.headers.get('content-type') === 'image/png', detail: describe(r) };
});

const apiHeaders = { 'X-Requested-With': 'XMLHttpRequest', Referer: `${BASE}/fo4db` };
await check('FIFAAddict API token', async () => {
  const r = await get(`${BASE}/api2?rq=araiwa&t=${Date.now().toString(36)}`, apiHeaders);
  const token = r.text.trim();
  const ok = r.res.ok && /^[\w-]{10,200}$/.test(token);
  if (ok) {
    apiHeaders['X-ARAIWA'] = token;
    apiHeaders.Cookie = r.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  }
  return { ok, detail: `HTTP ${r.res.status}, token ${ok ? 'received' : 'missing'}` };
});

let uid = '';
await check(`Player list, ${LIST_REQUESTS} requests on 3 workers`, async () => {
  const pending = Array.from({ length: LIST_REQUESTS }, (_, i) => 120 - i);
  const statuses = {};
  const cards = new Set();
  const started = Date.now();
  await Promise.all([0, 1, 2].map(async () => {
    while (pending.length) {
      const ovr = pending.shift();
      await sleep(650);
      try {
        const r = await get(`${BASE}/api2?q=fo4db&sv=vn&class=24&locale=vn&spos=ovr_1-${ovr}`, apiHeaders);
        statuses[r.res.status] = (statuses[r.res.status] || 0) + 1;
        if (r.res.ok) for (const row of JSON.parse(r.text).db || []) cards.add(row.uid);
      } catch (error) {
        statuses[error.name] = (statuses[error.name] || 0) + 1;
      }
    }
  }));
  uid = [...cards][0] || '';
  const seconds = (Date.now() - started) / 1000;
  return {
    ok: statuses[200] === LIST_REQUESTS && cards.size > 0,
    detail: `${JSON.stringify(statuses)}, ${cards.size} cards, ${(LIST_REQUESTS / seconds).toFixed(1)} req/s`,
  };
});

await check('Player detail', async () => {
  if (!uid) return { ok: false, detail: 'no card id from the list' };
  const r = await get(`${BASE}/api2?fo4pid=pid${uid}&locale=vn`, apiHeaders);
  const stats = Object.keys(JSON.parse(r.text).attr || {}).length;
  return { ok: stats >= 30, detail: `${describe(r)}, ${stats} stats` };
});

await check('Squadmaker bootstrap (UIC, team color)', async () => {
  const r = await get(`${BASE}/fco-squadmaker/api_bootstrap.php?lang=vn`, { Referer: `${BASE}/fco-squadmaker/` });
  return { ok: r.res.ok && r.text.includes('requestToken'), detail: `HTTP ${r.res.status}` };
});

let eventUrl = '';
await check('Garena event list', async () => {
  const r = await get('https://fconline.garena.vn/tin-tuc/su-kien/');
  const links = [...new Set([...r.text.matchAll(/href="(https:\/\/[^"]*fconline\.garena\.vn\/[^"]*)"/g)].map((m) => m[1]))];
  eventUrl = links.find((url) => /^https:\/\/fconline\.garena\.vn\/[^/]{15,}\/?$/.test(url)) || '';
  return { ok: r.res.ok && links.length > 10, detail: `${describe(r)}, ${links.length} links` };
});

await check('Garena article', async () => {
  if (!eventUrl) return { ok: false, detail: 'no article link found on the list page' };
  const r = await get(eventUrl);
  return { ok: r.res.ok, detail: describe(r) };
});

if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = results.map((r) => `| ${r.ok ? '✅' : '❌'} | ${r.name} | ${r.detail.replaceAll('|', '/')} |`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| | Check | Result |\n|---|---|---|\n${rows.join('\n')}\n`);
}
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
