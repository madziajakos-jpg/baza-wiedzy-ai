import { $ } from './ui.js';
import { readNotes, validNote, importNotes } from './notes.js';
import { readMaterials, importMaterials, validMaterial } from './gen.js';

function status(message) {
  const area = $('#backupStatus');
  area.hidden = false;
  area.textContent = message;
}
export function initBackup() {
  $('#exportBackup').onclick = async () => {
    try {
      const backup = { version: 1, notes: readNotes(), materials: await readMaterials() };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'baza-wiedzy-ai-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      status('Kopia zapasowa jest gotowa do zapisania.');
    } catch { status('Nie udało się zapisać kopii zapasowej.'); }
  };
  $('#importBackup').onclick = () => $('#backupFile').click();
  $('#backupFile').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return status('Ten plik jest za duży. Wybierz kopię o wielkości do 25 MB.');
    let backup;
    try {
      backup = JSON.parse(await file.text());
      if (backup?.version !== 1 || !Array.isArray(backup.notes) || !Array.isArray(backup.materials) ||
          !backup.notes.every(validNote) || !backup.materials.every(validMaterial)) throw new Error('Invalid backup');
    } catch {
      return status('Nie można odczytać tego pliku. Wybierz kopię JSON zapisaną w Bazie wiedzy AI.');
    }
    try {
      const notes = importNotes(backup.notes);
      const materials = await importMaterials(backup.materials);
      status(`Dodano notatki: ${notes}. Dodano materiały: ${materials}. Dotychczasowe wpisy są nadal dostępne.`);
    } catch { status('Kopia nie została wczytana w całości. Możesz bezpiecznie spróbować ponownie.'); }
  };
}
