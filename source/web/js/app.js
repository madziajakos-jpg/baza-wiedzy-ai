import { $, esc, toast, openOverlay, closeOverlay, longPress, sourceURL } from './ui.js';
import { state, loadData, startModel, search } from './search.js';
import { initNotes } from './notes.js';
import { initBackup } from './backup.js';
import { initBadges } from './badges.js';
import { generate, initMaterials, onMaterialsShown, saveResult } from './gen.js';
import { readInvitation, saveInvitation, isNative, isPreview } from './config.js';

const views = ['szukaj', 'notatki', 'autorka', 'materialy', 'pomoc'];
const formats = {
  instrukcja: 'Instrukcja krok po kroku',
  lekcja: 'Interaktywna lekcja',
  prezentacja: 'Prezentacja',
};
const results = $('#results');
const input = $('#q');
let query = '', listed = [], selecting = false, searchVersion = 0;
let ready = false;
const selected = new Map();

function route() {
  const aliases = { pomysly: 'notatki', odznaki: 'autorka' };
  const path = location.hash.slice(1);
  const view = aliases[path] || (views.includes(path) ? path : 'szukaj');
  for (const name of views) $('#view-' + name).hidden = view !== name;
  for (const link of document.querySelectorAll('.nav a')) {
    if (link.dataset.tab === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (view !== 'szukaj') exitSelection();
  if (view === 'materialy') onMaterialsShown();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { readInvitation(); route(); });

const browse = ['Agent AI', 'ChatGPT', 'Grok', 'Prompt'];
function renderResults() {
  const docs = query ? listed : state.docs;
  $('#hero').hidden = !!query;
  results.innerHTML = `
    ${query ? '' : `<div class="quick-search">${browse.map(term => `<button class="hint-chip" data-query="${esc(term)}">${esc(term)}</button>`).join('')}</div>`}
    <div class="result-head">
      <h2>${query ? 'Wyniki wyszukiwania' : 'Przeglądaj notatki'}</h2>
      ${docs.length ? `<button class="link-btn" id="selToggle" type="button" aria-pressed="${selecting}">${selecting ? 'Zakończ wybór' : 'Zaznacz'}</button>` : ''}
    </div>
    ${docs.length ? `<ul class="results-list">${docs.map(doc => `
      <li><button class="result-card" type="button" data-id="${esc(doc.id)}" ${selecting ? `aria-pressed="${selected.has(doc.id)}"` : ''}>
        ${selecting ? '<span class="check" aria-hidden="true"></span>' : '<span class="result-icon" aria-hidden="true">✧</span>'}
        <span>${esc(doc.title)}</span><span class="result-chevron" aria-hidden="true">›</span>
      </button></li>`).join('')}</ul>` : '<p class="empty-state">Nie znalazłem notatki. Spróbuj użyć innych słów.</p>'}
  `;
  updateSelection();
}
async function runSearch(text) {
  const version = ++searchVersion;
  query = text.trim();
  $('#clearQ').hidden = !query;
  if (!ready) return;
  if (query) {
    const found = await search(query);
    if (version !== searchVersion) return;
    listed = found.results.map(item => item.doc);
  }
  renderResults();
}
let debounce;
input.addEventListener('input', () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => runSearch(input.value), 180);
});
$('#searchForm').addEventListener('submit', event => {
  event.preventDefault();
  clearTimeout(debounce);
  runSearch(input.value);
  input.blur();
});
$('#clearQ').addEventListener('click', () => { input.value = ''; runSearch(''); input.focus(); });

function updateSelection() {
  $('#selectBar').hidden = !selecting;
  $('#sbCount').textContent = 'Wybrano: ' + selected.size;
  $('#sbMerge').disabled = !selected.size;
}
function toggle(doc) {
  if (selected.has(doc.id)) selected.delete(doc.id);
  else if (selected.size === 12) return toast('Możesz wybrać do 12 notatek naraz.');
  else selected.set(doc.id, doc);
  results.querySelector('[data-id="' + CSS.escape(doc.id) + '"]')?.setAttribute('aria-pressed', String(selected.has(doc.id)));
  updateSelection();
}
function exitSelection() {
  if (!selecting) return;
  selecting = false;
  selected.clear();
  renderResults();
}
results.addEventListener('click', event => {
  const chip = event.target.closest('[data-query]');
  if (chip) { input.value = chip.dataset.query; runSearch(input.value); return; }
  if (event.target.closest('#selToggle')) {
    if (selecting) exitSelection();
    else { selecting = true; renderResults(); }
    $('#selToggle')?.focus();
    return;
  }
  const card = event.target.closest('[data-id]');
  if (!card) return;
  const doc = state.docs.find(item => item.id === card.dataset.id);
  if (!doc) return;
  if (selecting) toggle(doc);
  else openReader(doc);
});
longPress(results, '.result-card', card => {
  const doc = state.docs.find(item => item.id === card.dataset.id);
  if (!doc) return;
  if (!selecting) {
    selecting = true;
    selected.set(doc.id, doc);
    renderResults();
  } else toggle(doc);
});
$('#sbCancel').addEventListener('click', exitSelection);
$('#sbMerge').addEventListener('click', () => openFormats([...selected.values()]));

function openFormats(docs) {
  if (!docs.length) return;
  $('#sheetTitle').textContent = 'Utwórz materiał';
  $('#sheetActions').innerHTML = Object.entries(formats).map(([id, label]) =>
    `<button type="button" class="sheet-act" data-format="${id}">${label}</button>`).join('');
  $('#sheetActions').onclick = event => {
    const button = event.target.closest('[data-format]');
    if (!button) return;
    closeOverlay();
    generate(button.dataset.format, docs);
  };
  openOverlay('sheet');
}

function formatText(text) {
  const out = [];
  let list = [];
  for (const line of String(text || '').split('\n')) {
    const point = line.trim().match(/^[•–-]\s+(.*)/);
    if (point) { list.push('<li>' + esc(point[1]) + '</li>'); continue; }
    if (list.length) { out.push('<ul>' + list.join('') + '</ul>'); list = []; }
    if (line.trim()) out.push('<p>' + esc(line.trim()) + '</p>');
  }
  if (list.length) out.push('<ul>' + list.join('') + '</ul>');
  return out.join('');
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Skopiowano prompt.');
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.className = 'copy-fallback';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    toast(copied ? 'Skopiowano prompt.' : 'Nie udało się skopiować. Zaznacz tekst ręcznie.');
  }
}
export function openReader(doc, { saved = false } = {}) {
  const orig = $('#readerOrig');
  const url = sourceURL(doc.url);
  orig.removeAttribute('href');
  orig.hidden = !url;
  if (url) orig.href = url;
  orig.textContent = 'Źródło';
  $('#readerKicker').textContent = saved ? 'Zapisana notatka' : 'Baza wiedzy';
  $('#readerBody').innerHTML = `
    <h1 id="readerTitle">${esc(doc.title)}</h1>
    <div class="r-actions">
      <button type="button" class="btn primary" id="readerCreate">Utwórz materiał</button>
      <button type="button" class="btn" id="readerSave" ${saved ? 'disabled' : ''}>${saved ? 'Zapisano' : 'Zapisz na później'}</button>
    </div>
    <div class="txt">${formatText(doc.text || doc.summary)}</div>
    ${doc.prompt ? `<section class="prompt-box"><h2>Prompt do skopiowania</h2><p>${esc(doc.prompt)}</p><button type="button" class="btn primary" id="copyPrompt">Kopiuj prompt</button></section>` : ''}
  `;
  $('#copyPrompt')?.addEventListener('click', () => copyText(doc.prompt));
  $('#readerCreate').onclick = () => { closeOverlay(); openFormats([doc]); };
  $('#readerSave').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await saveResult(doc); button.textContent = 'Zapisano'; toast('Znajdziesz w Materiałach.'); }
    catch { button.disabled = false; toast('Nie udało się zapisać notatki.'); }
  };
  openOverlay('reader');
  $('#reader .reader-sheet').scrollTop = 0;
}

async function boot() {
  readInvitation();
  if (isPreview) {
    const note = document.createElement('p');
    note.className = 'preview-notice';
    note.textContent = 'Podgląd · generowanie pokazuje przykładowe materiały';
    $('.top').after(note);
  }
  route();
  initNotes();
  initMaterials(openReader);
  initBadges();
  initBackup();
  if (isNative) {
    $('#mobileInvitation').hidden = false;
    $('#installApp').closest('details').hidden = true;
    $('#mobileInvitationForm').onsubmit = event => {
      event.preventDefault();
      const input = $('#mobileInvitationInput');
      if (!saveInvitation(input.value)) return toast('Nie udało się zapisać. Wklej cały link lub kod zaproszenia.');
      input.value = '';
      toast('Zaproszenie zapisane.');
    };
  }
  $('#copyCheckPrompt').onclick = () => copyText('Sprawdź swoją poprzednią odpowiedź. Powiedz, czego jesteś pewien, a co trzeba zweryfikować. Podaj oficjalne źródła, na których opierasz odpowiedź.');
  try {
    await loadData();
    ready = true;
    input.value = new URLSearchParams(location.search).get('q') || '';
    await runSearch(input.value);
  } catch {
    results.textContent = 'Nie udało się wczytać bazy. Sprawdź połączenie i odśwież stronę.';
    return;
  }
  if (state.E) {
    startModel().then(() => { if (query) runSearch(query); }).catch(() => {});
  }
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  const button = $('#installApp');
  button.hidden = false;
  button.onclick = () => { event.prompt(); button.hidden = true; };
});
boot();
if ('serviceWorker' in navigator && !isPreview && !isNative) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(registration => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      });
    }).catch(console.warn);
  });
}
