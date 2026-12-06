# Baza wiedzy AI

Polska aplikacja z pomocą dla osób korzystających z ChatGPT, Gemini i Groka. Wyszukiwanie po słowach i po znaczeniu działa w przeglądarce. Notatki i materiały użytkownika pozostają na urządzeniu, z możliwością wyeksportowania kopii JSON z zakładki Pomoc.

## Układ projektu i build

- `source/web/` zawiera całą aplikację przeglądarkową, zatwierdzone dane, grafiki i pliki modelu wyszukiwarki.
- `source/worker/` zawiera generator uruchamiany przez Cloudflare. Konfiguracja wdrożenia jest w `worker/wrangler.toml`, zgodnie z katalogiem `worker` ustawionym w Cloudflare.
- `source/tools/` zawiera skrypty do budowania aplikacji i bazy.

`npm run build` kopiuje zasoby aplikacji do `dist/`. Ten sam katalog służy GitHub Pages i Capacitorowi. Przy pierwszej publikacji po przeniesieniu źródeł w ustawieniach GitHuba wybierz **Settings → Pages → Source → GitHub Actions**, a w **Actions → GitHub Pages** uruchom workflow dla `main`, jeśli nie wystartował sam. Adres aplikacji pozostaje ten sam.

## APK z Visual Studio Code

Otwórz folder projektu w Visual Studio Code. W terminalu wpisz:

```sh
npm run apk
```

Ten sam build uruchomisz przez **Ctrl+Shift+B** (**⌘+Shift+B** na macOS), wybierając zadanie **Zbuduj APK**. Wymagany jest Node.js 22 lub nowszy oraz Android Studio ze skonfigurowanym Android SDK i JDK. Przy pierwszym uruchomieniu komenda doinstaluje zależności npm i utworzy projekt Androida. Jeśli `android/` już istnieje, komenda zsynchronizuje go z aktualną bazą i zasobami.

Gotowy plik testowy jest w `android/app/build/outputs/apk/debug/app-debug.apk`. Przy aktualizowaniu aplikacji już zainstalowanej na telefonach zachowaj dotychczasowy identyfikator pakietu i ten sam klucz podpisujący. Jeśli poprzednią wersję zbudowano jako podpisane wydanie `release`, skorzystaj z dotychczasowej konfiguracji podpisywania w Android Studio.

## Capacitor

Na macOS z Xcode użyj `npm ci`, `npm run build`, `npx cap add ios` i `npx cap open ios`. Polecenie `cap add` uruchamia się raz dla danej platformy. Po zmianach źródeł polecenie `npm run mobile:sync` odświeża zasoby zainstalowanych platform. Katalogi `android/`, `ios/` i `dist/` są generowane lokalnie. Identyfikator pakietu w konfiguracji to `pl.bazawiedzyai.app`.

Aplikacja natywna ładuje widoki i bazę z paczki, a generowanie korzysta z istniejącego Workera przez internet. Na telefonie zaproszenie można wkleić w **Pomoc → Zaproszenie do generowania**. Dane zapisane w przeglądarce można przenieść przez kopię JSON.

## Baza i aktualizacje

Robocze Google Docsy pozostają w Dysku. Do bazy trafiają zatwierdzone wpisy. Nagłówek 2 rozpoczyna nową notatkę. Przygotuj plik JSON z pełnym zestawem aktualnych rekordów w kolejności dokumentów. Każdy rekord ma pola `title` i `text`, a opcjonalnie `prompt`, `src` oraz `url` z publicznym źródłem HTTPS. Identyfikator wylicza się z tytułu, więc kolejność i zmiany w treści nie tworzą nowego zapisanego wyniku.

```sh
cd source/tools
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
