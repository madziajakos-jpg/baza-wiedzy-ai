const APP_ORIGINS = ['https://madziajakos-jpg.github.io', 'https://localhost', 'capacitor://localhost'];
const MAX_SOURCES = 12;
const MAX_INPUT_CHARS = 24000;
const MAX_OUTPUT = 2800;
const FREE_MODEL = 'openai/gpt-oss-20b';
const PAID_MODEL = 'gpt-4.1-mini';
const OPENAI_QUOTA = new Set(['insufficient_quota', 'credit_balance_exhausted', 'organization_usage_limit_exceeded', 'project_budget_exceeded', 'billing_hard_limit_reached']);

const KINDS = ['instrukcja', 'lekcja', 'prezentacja'];

// ---------- JSON schemas (Structured Outputs, strict) ----------
const S = {
  str: { type: 'string' },
  arr: (items) => ({ type: 'array', items }),
  obj: (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false }),
};
const SCHEMAS = {
  instrukcja: S.obj({
    title: S.str, intro: S.str,
    steps: S.arr(S.obj({ title: S.str, detail: S.str })),
    tips: S.arr(S.str),
  }),
  lekcja: S.obj({
    title: S.str, intro: S.str,
    sections: S.arr(S.obj({ heading: S.str, content: S.str })),
    questions: S.arr(S.obj({ q: S.str, a: S.str })),
    summary: S.str,
  }),
  prezentacja: S.obj({
    title: S.str, subtitle: S.str,
    slides: S.arr(S.obj({ title: S.str, bullets: S.arr(S.str), note: S.str })),
  }),
};
const KIND_RULES = {
  instrukcja: 'Zrób praktyczną INSTRUKCJĘ krok po kroku: "intro" (1–2 zdania: co osiągniesz), "steps" – 2–8 ponumerowanych kroków w kolejności wykonywania (krótki tytuł + konkretny opis, co kliknąć/napisać/zrobić), "tips" – 0–4 krótkie wskazówki lub ostrzeżenia wynikające z materiału.',
  lekcja: 'Zrób krótką LEKCJĘ: "intro" (po co to umieć), "sections" – 2–5 sekcji z nagłówkiem i treścią (2–5 zdań, prosto, z przykładem z materiału jeśli jest), "questions" – 2–3 konkretne pytania sprawdzające z odpowiedzią w 1–2 zdaniach. Sprawdzaj zrozumienie lub zastosowanie wiedzy, bez pytań o treść danej notatki z nazwy i bez przytaczania całej notatki. Jeśli materiały się uzupełniają, co najmniej jedno pytanie niech łączy informacje z dwóch materiałów. Zachowuj zastrzeżenia źródeł, np. „może” i „nie zawsze”. "summary" – 1–3 zdania podsumowania.',
  prezentacja: 'Zrób PREZENTACJĘ: "subtitle" (1 zdanie), "slides" – 3–7 slajdów, każdy z tytułem, 2–4 krótkimi punktami (max ~12 słów każdy) i "note" – 1 zdanie notatki dla prowadzącej (może być pusta).',
};

function systemPrompt(kind, n) {
  return [
    'Przygotowujesz praktyczne materiały z zatwierdzonych notatek o AI dla początkujących.',
    'ZASADY: 1) Korzystaj WYŁĄCZNIE z treści materiałów podanych przez użytkowniczkę. Nie dodawaj faktów, liczb, nazw ani kroków spoza nich. Jeśli czegoś brakuje – pomiń to, nie zgaduj.',
    '2) Pisz po polsku, prosto i ciepło, bez żargonu (trudne pojęcie wyjaśnij jednym zdaniem). Pisz bezpośrednio do czytelnika.',
    n > 1 ? `3) Dostajesz ${n} materiały – połącz je w JEDNĄ logiczną całość w sensownej kolejności, usuń powtórzenia (to samo powiedziane dwa razy podaj raz).` : '3) Uporządkuj materiał logicznie i usuń powtórzenia.',
    '4) Tekst w polach jest zwykłym tekstem (bez Markdown, bez gwiazdek). "title" – krótki, chwytliwy tytuł.',
    KIND_RULES[kind],
    'Odpowiedz wyłącznie obiektem JSON zgodnym ze schematem.',
  ].join('\n');
}

function response(body, status = 200, origin = '') {
  const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin' };
  if (origin) Object.assign(headers, {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
  });
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}
const fail = (status, code, message, origin) => response({ ok: false, code, message }, status, origin);

async function invitationHash(request, env) {
  const header = request.headers.get('Authorization');
  if (header === null) return null;
  const token = header.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
  const allowed = (env.PAID_INVITE_HASHES ?? env.PAID_LAUNCH_INVITE_HASH ?? '').split(/[,\s]+/).filter(Boolean);
  return allowed.includes(hash) ? hash : '';
}

async function parseInput(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let length = 0, text = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > 180000) { await reader.cancel(); return null; }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch { return null; }
  finally { reader.releaseLock(); }
}
function sourceInput(body) {
  return body.sources.map(row => ({
    title: typeof row?.title === 'string' ? row.title.trim().slice(0, 300) : '',
    text: typeof row?.text === 'string' ? row.text.trim() : '',
  }));
}

const monthKey = () => 'spend:' + new Date().toISOString().slice(0, 7);
const estimate = chars => Math.ceil((chars + 1800) * 0.4 + MAX_OUTPUT * 1.6);
const usedCost = usage => Math.ceil((usage.prompt_tokens || 0) * 0.4 + (usage.completion_tokens || 0) * 1.6);

export class UsageLedger {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }

  async fetch(request) {
    const { action, bucket, month, cost, billed } = await request.json();
    if (action === 'finish') {
      if (billed < cost) await this.storage.transaction(async txn => {
        const used = await txn.get(month);
        if (typeof used === 'number') await txn.put(month, Math.max(0, used - (cost - billed)));
      });
      return Response.json({ ok: true });
    }
    const now = new Date();
    const hour = now.toISOString().slice(0, 13);
    const day = now.toISOString().slice(0, 10);
    const rate = 'hour:' + hour + ':' + bucket;
    const freeCount = 'free:' + day;
    const cap = Math.round(Number(this.env.MONTHLY_BUDGET_USD ?? '1') * 1e6);
    const initial = month ? Number(await this.env.BUDGET?.get(month)) || 0 : 0;
    const outcome = await this.storage.transaction(async txn => {
      const hits = (await txn.get(rate)) || 0;
      if (hits >= (month ? 20 : 6)) return 'rate';
      if (month) {
        const spent = (await txn.get(month)) ?? initial;
        if (!(spent + cost <= cap)) return 'budget';
        await txn.put(month, spent + cost);
      } else {
        const count = (await txn.get(freeCount)) || 0;
        if (count >= 400) return 'rate';
        await txn.put(freeCount, count + 1);
      }
      await txn.put(rate, hits + 1);
      return 'ok';
    });
    if (outcome === 'ok' && await this.storage.getAlarm() === null) {
      await this.storage.setAlarm(Date.now() + 86400000);
    }
    return Response.json({ outcome });
  }

  async alarm() {
    const hourCutoff = new Date(Date.now() - 172800000).toISOString().slice(0, 13);
    const dayCutoff = hourCutoff.slice(0, 10);
    const monthCutoff = new Date(Date.now() - 6912000000).toISOString().slice(0, 7);
    for (const [prefix, cutoff, length] of [['hour:', hourCutoff, 13], ['free:', dayCutoff, 10], ['spend:', monthCutoff, 7]]) {
      const rows = await this.storage.list({ prefix });
      const stale = [...rows.keys()].filter(key => key.slice(prefix.length, prefix.length + length) < cutoff);
      for (let i = 0; i < stale.length; i += 100) await this.storage.delete(stale.slice(i, i + 100));
    }
    await this.storage.setAlarm(Date.now() + 86400000);
  }
}

async function ledger(env, data) {
  const instance = env.USAGE_LEDGER.get(env.USAGE_LEDGER.idFromName('generation'));
  const r = await instance.fetch('https://ledger.internal/usage', { method: 'POST', body: JSON.stringify(data) });
  return r.json();
}

async function generate(request, env, origin, ctx) {
  const invite = await invitationHash(request, env);
  if (invite === '') return fail(403, 'invite_invalid', 'To zaproszenie wygasło. Możesz użyć darmowego modelu.', origin);
  const paid = Boolean(invite);
  const key = paid ? env.OPENAI_API_KEY : env.GROQ_API_KEY;
  if (!key) return paid
    ? fail(503, 'paid_unavailable', 'Płatny model jest teraz niedostępny.', origin)
    : fail(503, 'unavailable', 'Na razie generowanie jest dostępne przez zaproszenie. Wyszukiwarka i zapis materiałów są dostępne dla wszystkich.', origin);

  const body = await parseInput(request);
  if (!KINDS.includes(body?.kind)) return fail(400, 'bad_kind', 'Wybierz rodzaj materiału.', origin);
  if (!Array.isArray(body.sources) || !body.sources.length || body.sources.length > MAX_SOURCES) {
    return fail(400, 'bad_sources', 'Wybierz od 1 do 12 notatek.', origin);
  }
  const sources = sourceInput(body);
  if (sources.some(row => !row.title || !row.text)) return fail(400, 'bad_sources', 'Każda wybrana notatka musi mieć tytuł i treść.', origin);
  const size = sources.reduce((sum, row) => sum + row.title.length + row.text.length, 0);
  if (size > MAX_INPUT_CHARS) return fail(413, 'too_long', 'Zaznacz mniej notatek. Tego tekstu jest za dużo na jeden materiał.', origin);

  const month = paid ? monthKey() : null;
  const cost = paid ? estimate(size) : 0;
  let bucket = invite;
  if (!paid) {
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const data = new TextEncoder().encode(new Date().toISOString().slice(0, 13) + ':' + ip);
    const digest = await crypto.subtle.digest('SHA-256', data);
    bucket = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
  }
  const { outcome } = await ledger(env, { action: 'reserve', bucket, month, cost });
  if (outcome === 'budget') return fail(402, 'budget', 'Miesięczny limit płatnego generowania został wykorzystany.', origin);
  if (outcome !== 'ok') return fail(429, 'rate', paid ? 'Limit prób został wykorzystany. Spróbuj za jakiś czas.' : 'Darmowy limit jest chwilowo wykorzystany. Spróbuj później.', origin);

  const model = paid ? PAID_MODEL : FREE_MODEL;
  const prompt = sources.map((row, i) => `Materiał ${i + 1}: ${row.title}\n${row.text}`).join('\n\n');
  const upstream = paid ? 'https://api.openai.com/v1/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions';
  let provider, payload;
  try {
    provider = await fetch(upstream, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        max_completion_tokens: MAX_OUTPUT,
        ...(paid ? { temperature: 0.4 } : { reasoning_effort: 'low' }),
        messages: [{ role: 'system', content: systemPrompt(body.kind, sources.length) }, { role: 'user', content: prompt }],
        response_format: { type: 'json_schema', json_schema: { name: body.kind, strict: true, schema: SCHEMAS[body.kind] } },
      }),
      signal: AbortSignal.timeout(70000),
    });
    payload = await provider.json();
  } catch {
    return fail(502, 'upstream', 'Nie udało się połączyć z modelem. Spróbuj ponownie.', origin);
  }
  if (paid) {
    const billed = payload.usage ? usedCost(payload.usage) : provider.ok ? cost : 0;
    ctx.waitUntil(ledger(env, { action: 'finish', month, cost, billed }));
  }
  if (!provider.ok) {
    const errors = [payload.error?.code, payload.error?.type];
    if (paid && errors.some(code => OPENAI_QUOTA.has(code))) return fail(402, 'quota', 'Na koncie płatnego modelu skończyły się środki lub limit.', origin);
    if (provider.status === 429) return fail(429, 'rate', paid ? 'Model jest zajęty. Spróbuj za chwilę.' : 'Darmowy limit jest chwilowo wykorzystany. Spróbuj później.', origin);
    if (paid && [401, 403].includes(provider.status)) return fail(503, 'paid_unavailable', 'Płatny model jest teraz niedostępny.', origin);
    return fail(502, 'upstream', 'Model nie ukończył materiału. Spróbuj ponownie.', origin);
  }
  const choice = payload.choices?.[0];
  try {
    const data = JSON.parse(choice?.message?.content);
    if (choice.finish_reason !== 'stop' || typeof data?.title !== 'string') throw new Error('incomplete');
    return response({ ok: true, kind: body.kind, model, data }, 200, origin);
  } catch {
    return fail(502, 'bad_output', 'Materiał wyszedł niekompletny. Spróbuj ponownie albo zaznacz mniej notatek.', origin);
  }
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin');
    const allowed = [...APP_ORIGINS, ...(env.EXTRA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)];
    if (!origin || !allowed.includes(origin)) return fail(403, 'origin', 'Otwórz Bazę wiedzy AI, aby utworzyć materiał.');
    if (request.method === 'OPTIONS') return response(null, 204, origin);
    if (new URL(request.url).pathname !== '/v2/generate' || request.method !== 'POST') {
      return fail(404, 'not_found', 'Odśwież aplikację, aby skorzystać z generowania.', origin);
    }
    try { return await generate(request, env, origin, ctx); }
    catch { return fail(503, 'unavailable', 'Generowanie jest chwilowo niedostępne. Spróbuj później.', origin); }
  },
};
