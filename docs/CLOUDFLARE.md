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

Wynik podaje adres, np. `https://astrix-closer.<twoja-subdomena>.workers.dev`. Do kroku 4 strona pokazuje się, ale `/api/*` odpowiada „Logowanie nie jest skonfigurowane” (serwer domyślnie odmawia).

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

## 5. Gmail: projekt w Google Cloud [Kacper]

Uprawnienie do szkiców (`gmail.compose`) Google zalicza do „ograniczonych”. Żeby nie przechodzić weryfikacji aplikacji i żeby połączenie nie wygasało co 7 dni:

1. https://console.cloud.google.com → **nowy projekt** (np. „Astrix Closer”). Nie używaj starego projektu ze starego komputera.
2. **APIs & Services → Library → Gmail API → Enable**.
3. **Google Auth Platform → Branding / Audience**: przy typie użytkowników wybierz **Personal** (aplikacja tylko dla Twojego konta, bez ekranu „niezweryfikowana aplikacja” i bez wygasania po 7 dniach). Ten wybór jest jednorazowy dla projektu. Jeśli opcji Personal nie ma: wybierz **External**, dodaj się jako użytkownika testowego, potem **Publish app** (status „In production”). Przy łączeniu zobaczysz ostrzeżenie o niezweryfikowanej aplikacji, kliknij „Advanced → Go to …”. W trybie „Testing” połączenie wygasa po 7 dniach.
4. **Data Access → Add scopes**: `https://www.googleapis.com/auth/gmail.compose`.
5. **Clients → Create client → Web application**. Authorized redirect URI: `https://astrix-closer.<twoja-subdomena>.workers.dev/api/gmail/callback`
6. Client ID i Client secret do Bitwardena, potem:

```powershell
npx.cmd wrangler secret put GOOGLE_CLIENT_ID
```

```powershell
npx.cmd wrangler secret put GOOGLE_CLIENT_SECRET
```

7. W apce: pasek u góry → **Połącz Gmaila** → zgoda Google. Od teraz w zakładce „Pakiet startowy” jest przycisk **Utwórz szkic w Gmailu**.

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

Plan Free Workers: 100 000 zapytań dziennie. D1 Free: 5 GB, 5 mln odczytów i 100 tys. zapisów wierszy dziennie. Zero Trust Free: do 50 osób. Ta apka zużyje ułamek procenta. Cloudflare pisze, że adres `workers.dev` jest przeznaczony dla projektów osobistych i hobbystycznych, a dla produkcji poleca własną domenę. Dla narzędzia jednej osoby wystarczy, a własną domenę można podpiąć później.
