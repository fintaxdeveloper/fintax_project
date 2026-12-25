# Google Calendar – two-way sync (setup)

Each staff member connects **their own** Google Calendar in FinTax → Calendar → "Connect Google Calendar".

## What is synced

| Direction | What happens |
|---|---|
| FinTax → Google | New / changed / deleted appointments go to the Google Calendar of every connected person in "People". Client requests show as "⏳ … (tentative)". |
| Google → FinTax (every 3 min) | A FinTax appointment moved in Google gets the new time in FinTax. Deleted in Google → the person leaves the appointment (nobody left → deleted). |
| Google → FinTax | The person's own Google events appear in FinTax as private blocks: other staff see "Busy", and the times are no longer offered to clients in the app. Events marked "Free" in Google are ignored. |

Privacy (DSGVO): by default Google gets only the title + client number (`Steuerberatung · KdNr 555`), no client names, place or notes. `GOOGLE_CALENDAR_TITLE_MODE=full` also sends names, place and note – only with Google Workspace and a signed data processing agreement.

Google tokens are stored encrypted (AES-256-GCM) in `<storage>/google_calendar_sync.json`.

## 1. Google Cloud (once)

1. https://console.cloud.google.com → create project "FinTax".
2. APIs & Services → Library → **Google Calendar API** → Enable.
3. APIs & Services → OAuth consent screen:
   - User type: **Internal** (Google Workspace – only your company accounts) or External (then add the staff e-mails as test users, or publish the app).
   - App name FinTax, support e-mail, authorised domain `westpointtrading.com`.
   - Scopes: `openid`, `email`, `https://www.googleapis.com/auth/calendar.events`.
4. APIs & Services → Credentials → Create credentials → **OAuth client ID**:
   - Application type: **Web application**
   - Authorised redirect URI: `https://fintax.westpointtrading.com/api/gcal/callback`
   - Copy **Client ID** and **Client secret**.

## 2. Server – backend/.env

```
GOOGLE_CALENDAR_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
GOOGLE_CALENDAR_CLIENT_SECRET=xxxxxxxx
GOOGLE_CALENDAR_REDIRECT_URI=https://fintax.westpointtrading.com/api/gcal/callback
GOOGLE_CALENDAR_TOKEN_KEY=<random, e.g. output of: openssl rand -hex 32>
# optional
GOOGLE_CALENDAR_SYNC_MINUTES=3
GOOGLE_CALENDAR_TITLE_MODE=minimal
```

Then `pm2 restart fintax-backend --update-env`. The log shows `[Google Calendar] on – Google -> FinTax every 3 min.`

Do not change `GOOGLE_CALENDAR_TOKEN_KEY` later – stored tokens could not be read any more (everyone would have to connect again).

## 3. Each staff member

FinTax → Calendar → **Connect Google Calendar** → choose the Google account → Allow. The upcoming FinTax appointments are written to Google at once.

Disconnect: the ⛓ button next to the green Google chip. Appointments stay in both calendars; the imported "Busy" blocks are removed from FinTax.

The person is matched by name: the FinTax user name must be the name used in "People" of the appointments (it is, when appointments are made in FinTax).
