# Astrix Closer na Cloudflare: konta i uruchomienie

Cel: apka pod jednym adresem, dostępna tylko po zalogowaniu, z tą samą historią na telefonie i komputerze, numeracją AW/RRRRMMDD/NN bez duplikatów i szkicami w Gmailu z PDF-ami. Wszystko na darmowych planach.

Jak to działa:
- **Worker** (Cloudflare Workers, plan darmowy) serwuje stronę i obsługuje `/api/*`.
- **Cloudflare Access** (Zero Trust, plan darmowy do 50 osób) wpuszcza na stronę tylko Twój adres e-mail. Worker dodatkowo sprawdza podpis logowania przy każdym zapytaniu do `/api/*`, więc nawet źle ustawione Access nie otworzy danych.
- **D1** (baza SQL Cloudflare) trzyma klientów, Twoje dane i ustawienia, nadane numery i zaszyfrowany token Gmaila.
- **Gmail**: tylko uprawnienie `gmail.compose` (szkice). Apka nigdy nie wysyła maila sama, tworzy szkic, a Ty go sprawdzasz i wysyłasz.
- **NIP**: Wykaz podatników VAT Ministerstwa Finansów, bez klucza, zapytanie idzie prosto z przeglądarki.

Kroki oznaczone **[Kacper]** robisz Ty (konta, hasła, zgody). Resztę może zrobić Claude Code w tym repo.

Polecenia wpisujesz w PowerShellu, w folderze `C:\Users\kacper\Documents\astrix-closer`.

## 1. Konto Cloudflare [Kacper]

1. Załóż konto na https://dash.cloudflare.com/sign-up (plan Free). Hasło do Bitwardena, włącz weryfikację dwuetapową.
2. Zaloguj wranglera (otworzy się przeglądarka, kliknij „Allow”):

```powershell
npx.cmd wrangler login
```

## 2. Baza i pierwsze wdrożenie [Claude Code]

```powershell
npx.cmd wrangler d1 create astrix-closer
```

Identyfikator `database_id` z wyniku trafia do `wrangler.jsonc` (to nie jest sekret). Potem:

```powershell
npm run deploy
```

Wynik podaje adres, np. `https://astrix-closer.astrix-closer.workers.dev`. Do kroku 4 strona pokazuje się, ale `/api/*` odpowiada „Logowanie nie jest skonfigurowane” (serwer domyślnie odmawia).

## 3. Logowanie: Cloudflare Access [Kacper]

1. W panelu Cloudflare otwórz **Zero Trust**. Przy pierwszym wejściu wybierz nazwę zespołu (np. `astrix`) i plan **Free**. Jeśli panel poprosi o kartę płatniczą, zatrzymaj się i daj znać, nic nie wpisuj.
2. **Workers & Pages → astrix-closer → Settings → Domains & Routes**: przy adresie `workers.dev` włącz **Cloudflare Access**. Dokumentacja: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
3. W aplikacji Access, która powstała, ustaw regułę: **Allow**, **Include → Emails →** Twój adres. Metoda logowania: domyślny kod jednorazowy na maila (One-time PIN) wystarczy. Google możesz dodać później.
4. Zapisz dwie wartości: **Team domain** (`https://<zespół>.cloudflareaccess.com`) i **Application Audience (AUD) Tag** (Zero Trust → Access → Applications → astrix-closer → Additional settings).

## 4. Sekrety Workera [Kacper wpisuje wartości]

Każde polecenie pyta o wartość. Wartości nie lądują w repo ani w logach.

```powershell
npx.cmd wrangler secret put ACCESS_TEAM_DOMAIN
```

```powershell
npx.cmd wrangler secret put ACCESS_AUD
```

```powershell
npx.cmd wrangler secret put ALLOWED_EMAILS
```

Klucz do szyfrowania tokenu Gmaila: losowy, nikt go nie zobaczy, nie trzeba go nigdzie zapisywać (po jego zmianie wystarczy ponownie połączyć Gmaila):

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | npx.cmd wrangler secret put TOKEN_KEY
```

Sprawdzenie: otwórz adres z kroku 2. Najpierw pojawi się logowanie Cloudflare, po nim apka z paskiem „Zalogowano: …”.

## 5. Gmail: 7 skrzynek jednej organizacji Workspace [Kacper]

Apka łączy każdą skrzynkę osobno i trzyma osobny, zaszyfrowany token dla każdej. Po wpisaniu maila klienta szuka rozmowy we wszystkich skrzynkach naraz i tworzy szkic odpowiedzi w tym wątku, z tej skrzynki, z oboma PDF-ami. Nigdy nic nie wysyła.

Uprawnienia: `gmail.readonly` (szukanie wątku, tylko nagłówki: od, do, temat, data; treści maili apka nie czyta ani nie zapisuje; też podpis skrzynki) i `gmail.compose` (tworzenie szkiców). Oba Google zalicza do „ograniczonych”, ale aplikacja typu **Internal** w Twojej organizacji nie wymaga weryfikacji ani ekranu ostrzeżenia, a połączenie nie wygasa po 7 dniach.

Typ **Personal** (poprzedni projekt) działa tylko dla jednego konta, a typu nie da się zmienić, dlatego potrzebny jest nowy projekt.

1. Zaloguj się do https://console.cloud.google.com **kontem administratora Workspace** (tym, w którym zarządzasz 7 skrzynkami).
2. **Nowy projekt** (np. „Astrix Closer Mail”). W polu **Organizacja / Lokalizacja** wybierz swoją domenę, nie „Brak organizacji”. Bez tego opcja Internal się nie pojawi.
3. **APIs & Services → Library → Gmail API → Enable**.
4. **Google Auth Platform → Get started**: nazwa aplikacji „Astrix Closer”, mail pomocy, przy **Audience** wybierz **Internal**.
5. **Data Access → Add or remove scopes**: zaznacz `https://www.googleapis.com/auth/gmail.readonly` i `https://www.googleapis.com/auth/gmail.compose` → Update → Save.
6. **Clients → Create client → Web application**. Authorized redirect URI: `https://astrix-closer.astrix-closer.workers.dev/api/gmail/callback`
7. Client ID i Client secret do Bitwardena, potem nadpisz stare sekrety (te same nazwy):

```powershell
npx.cmd wrangler secret put GOOGLE_CLIENT_ID
```

```powershell
npx.cmd wrangler secret put GOOGLE_CLIENT_SECRET
```

8. Jeśli w konsoli administratora (admin.google.com) masz ograniczony dostęp aplikacji do danych: **Security → Access and data control → API controls → Manage app access → Configure new app**, wpisz Client ID, wybierz całą organizację, ustaw **Trusted**. Bez ograniczeń ten krok możesz pominąć; wróć do niego, jeśli Google przy łączeniu pokaże, że aplikacja jest zablokowana.
9. W apce: pasek u góry → **Dodaj skrzynkę** → wybierz konto → zaznacz oba uprawnienia → zgoda. Powtórz dla każdej z 7 skrzynek. Lista w pasku pokazuje stan każdej.
10. Stary projekt Personal możesz usunąć w Google Cloud (Settings → Shut down). Po podmianie sekretów apka go nie używa.

**Przy zamykaniu klienta:** wpisz mail klienta → apka sama znajdzie rozmowę (najpierw po dokładnym adresie, potem po domenie firmy, ale nigdy po darmowych domenach typu gmail.com czy wp.pl) i pokaże, w której skrzynce ją znalazła → zakładka „Pakiet startowy” → **Przygotuj pakiet** → **Szkic odpowiedzi w wątku** → otwórz szkic, sprawdź, wyślij sam. Jeśli pasuje kilka rozmów, wybierasz z listy. Jeśli rozmowy nie ma, wybierasz skrzynkę dla nowej wiadomości. Kolejne maile (rozpoczęcie prac, rozliczenie z rachunkiem PDF) mają przycisk **Szkic w Gmailu** i trafiają do tego samego wątku.

**Do wiedzy:**
- Temat szkicu to temat wątku („Re: …”), bo Gmail łączy wiadomości w wątek tylko przy tym samym temacie.
- Podpis skrzynki z ustawień Gmaila dokleja się do szkicu sam.
- Apka znajdzie maile wysłane przez Instantly tylko wtedy, gdy Instantly wysyła przez skrzynkę Gmail (wtedy są w „Wysłanych”). Odpowiedzi klientów są w skrzynce odbiorczej zawsze.
- Jeśli któraś z 7 skrzynek to alias (dodatkowy adres jednego użytkownika), a nie osobny użytkownik, szkic powstanie z adresu głównego. Wtedy daj znać, dopiszę wybór aliasu.
- Token skrzynki przestaje działać po zmianie hasła tego konta albo po 6 miesiącach nieużywania. Apka oznaczy wtedy skrzynkę na czerwono, a „Połącz ponownie” załatwia sprawę.

## 6. Przeprowadzka z GitHub Pages [Kacper + Claude Code]

1. Otwórz nowy adres na komputerze, na którym masz dane. Przy pierwszym wejściu apka wysyła na serwer Twoje dane i bieżącego klienta z tej przeglądarki.
2. Otwórz nowy adres na telefonie i dodaj go do ekranu głównego. Twoje dane pobiorą się z serwera.
3. Claude Code przepina skrót „Generator zamkniecia” na pulpicie na nowy adres.
4. Repo `astrix-closer` przechodzi na prywatne (`gh repo edit --visibility private`). Na darmowym GitHubie strona na GitHub Pages wtedy znika. To dobrze: znika też z publicznej historii Twój adres.

## Lokalny test (bez kont)

```powershell
npm install
```

```powershell
npm run dev
```

Plik `.dev.vars` (nie trafia do repo) z linijkami `DEV_EMAIL=test@example.com` i `TOKEN_KEY=...` wpuszcza bez logowania, ale tylko na `localhost`. Baza lokalna jest w `.wrangler/`. Testy: `npm test`.

## Koszty i limity

Dane firmy ze strony sklepu: Worker tylko pobiera strony i pyta rejestry, a analiza HTML działa w przeglądarce, bo plan Free daje 10 ms procesora na zapytanie (analiza dużej strony trwa 5 do 50 ms). Biała lista VAT i KRS są darmowe i bez klucza. CEIDG wymaga rejestracji i klucza API Hurtowni danych (dane.biznes.gov.pl), na razie nie jest podłączony.


Plan Free Workers: 100 000 zapytań dziennie. D1 Free: 5 GB, 5 mln odczytów i 100 tys. zapisów wierszy dziennie. Zero Trust Free: do 50 osób. Ta apka zużyje ułamek procenta. Cloudflare pisze, że adres `workers.dev` jest przeznaczony dla projektów osobistych i hobbystycznych, a dla produkcji poleca własną domenę. Dla narzędzia jednej osoby wystarczy, a własną domenę można podpiąć później.
