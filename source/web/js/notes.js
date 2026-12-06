import { $, esc, toast, confirmDialog } from './ui.js';

const KEY = 'baza.notatki.v1';
const LEGACY = 'baza.pomysly.v1';
let editing = null;

function read(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}
export function readNotes() { return read(KEY); }
export function validNote(note) {
  return typeof note?.id === 'string' && note.id.length <= 160 &&
    typeof note.text === 'string' && note.text.trim() && note.text.length <= 12000 &&
    Number.isFinite(note.createdAt);
}
export function importNotes(incoming) {
  const names = new Set(readNotes().map(note => note.id));
  const additions = incoming.filter(note => !names.has(note.id) && names.add(note.id));
  if (additions.length) {
    localStorage.setItem(KEY, JSON.stringify([...readNotes(), ...additions]));
    renderNotes();
  }
  return additions.length;
}
function migrate() {
  if (localStorage.getItem(KEY) !== null) return;
  const legacy = read(LEGACY).filter(item => typeof item?.title === 'string' && item.title.trim());
  localStorage.setItem(KEY, JSON.stringify(legacy.map((item, index) => ({
    id: 'legacy-' + (item.id || index), text: item.title,
    createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
    ...(Number.isFinite(item.progress) ? { legacyProgress: item.progress } : {}),
  }))));
}
function renderNotes() {
  const notes = readNotes().sort((a, b) => b.createdAt - a.createdAt);
  $('#notesList').innerHTML = notes.length ? notes.map(note => `
    <article class="local-note" data-note="${esc(note.id)}">
      <p>${esc(note.text)}</p>
      ${Number.isFinite(note.legacyProgress) ? `<small>Dotychczasowy postęp: ${esc(note.legacyProgress)}%</small>` : ''}
      <div class="note-actions"><button class="btn" type="button" data-edit>Edytuj</button>
      <button class="btn" type="button" data-remove>Usuń</button></div>
    </article>`).join('') : '<p class="empty-state">Tu zapiszesz własne notatki.</p>';
}
function finishEdit() {
  editing = null;
  $('#noteForm').reset();
  $('#noteSubmit').textContent = 'Dodaj notatkę';
  $('#noteCancel').hidden = true;
}
export function initNotes() {
  try { migrate(); } catch { toast('Nie udało się przenieść wcześniejszych notatek.'); }
  renderNotes();
  $('#noteCancel').onclick = finishEdit;
  $('#noteForm').onsubmit = event => {
    event.preventDefault();
    const text = $('#noteInput').value.trim();
    if (!text) return;
    const notes = readNotes();
    const old = notes.find(note => note.id === editing);
    const entry = old ? { ...old, text } : { id: crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join(''), text, createdAt: Date.now() };
    try { localStorage.setItem(KEY, JSON.stringify([entry, ...notes.filter(note => note.id !== entry.id)])); }
    catch { toast('Nie udało się zapisać notatki.'); return; }
    finishEdit();
    renderNotes();
    toast('Notatka zapisana.');
  };
  $('#notesList').onclick = async event => {
    const row = event.target.closest('[data-note]');
    if (!row) return;
    const note = readNotes().find(item => item.id === row.dataset.note);
    if (!note) return;
    if (event.target.closest('[data-edit]')) {
      editing = note.id;
      $('#noteInput').value = note.text;
      $('#noteSubmit').textContent = 'Zapisz zmiany';
      $('#noteCancel').hidden = false;
      $('#noteInput').focus();
    }
    if (event.target.closest('[data-remove]') && await confirmDialog('Usunąć notatkę?', 'Notatka zostanie usunięta z tego urządzenia.')) {
      try { localStorage.setItem(KEY, JSON.stringify(readNotes().filter(item => item.id !== note.id))); }
      catch { toast('Nie udało się usunąć notatki.'); return; }
      if (editing === note.id) finishEdit();
      renderNotes();
    }
  };
}
