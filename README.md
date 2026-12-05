# Baza wiedzy AI

Polska aplikacja z pomocą dla osób korzystających z ChatGPT, Gemini i Groka. Wyszukiwanie po słowach i po znaczeniu działa w przeglądarce. Notatki i materiały użytkownika pozostają na urządzeniu, z możliwością wyeksportowania kopii JSON z zakładki Pomoc.

## Baza i aktualizacje

Robocze Google Docsy pozostają w Dysku. Do bazy trafiają zatwierdzone wpisy. Nagłówek 2 rozpoczyna nową notatkę. Przygotuj plik JSON z pełnym zestawem aktualnych rekordów w kolejności dokumentów. Każdy rekord ma pola `title` i `text`, a opcjonalnie `prompt`, `src` oraz `url` z publicznym źródłem HTTPS. Identyfikator wylicza się z tytułu, więc kolejność i zmiany w treści nie tworzą nowego zapisanego wyniku.

```sh
cd tools
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
node build-data.mjs --records /sciezka/zatwierdzone-notatki.json
```

Skrypt generuje teksty, embeddingi i wersję cache. Przed wypuszczeniem aktualizacji sprawdź liczbę rekordów, kolejność i źródła na prywatnym podglądzie. Produkcja pozostaje na GitHub Pages w tym samym repozytorium i pod tym samym adresem.

## Generowanie

Z poziomu wyniku lub z zaznaczenia do 12 wyników można utworzyć lekcję, instrukcję i prezentację. Cloudflare Worker przyjmuje je pod `POST /v2/generate`. Skonfiguruj sekrety w istniejącym Workerze:

- `GROQ_API_KEY` z organizacji na darmowym planie, bez włączonych opłat. Dla zwykłych użytkowników używany jest wyłącznie ten klucz.
- `OPENAI_API_KEY` z wybranego konta API. Można zachować dotychczasowy sekret do końca przedpłaconego salda.
- `PAID_INVITE_HASHES` z rozdzieloną przecinkami listą skrótów SHA-256 indywidualnych zaproszeń. Wygeneruj każde zaproszenie z 32 losowych bajtów w formacie Base64URL bez dopełnienia. Dodaj jego skrót SHA-256 zapisany jako 64 znaki szesnastkowe do sekretu i przekaż wybranej osobie link do produkcji zakończony `#zaproszenie=TOKEN`. Usunięcie skrótu z sekretu odwołuje dostęp. Przy pierwszym wydaniu pojedyncze zaproszenie właścicielki jest włączone przez skrót w zmiennej `PAID_LAUNCH_INVITE_HASH`. Ustawienie sekretu `PAID_INVITE_HASHES` zastępuje ten skrót.

Worker zachowuje limit 1 USD miesięcznie dla zaproszeń i zlicza równoczesne żądania za pomocą Durable Object. Najpierw przetestuj oba modele na środowisku testowym. Wdrożenie Workera produkcyjnego i publikacja zmienionej strony następują w tym samym oknie po akceptacji podglądu.

W prywatnym podglądzie opcje generowania pokazują oznaczone przykłady oparte na zaznaczonych rekordach. Pozwala to sprawdzić interakcje i zapis bez rozliczania żądań API.
