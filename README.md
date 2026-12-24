# Jx CRM

A personal CRM for a job search and the people around it. It replaces a spreadsheet of applications with a short list of what to do next.

Live: https://crm-nu-lemon.vercel.app

The public site starts with sample data. Every company and person in it is made up, and the banner at the top says so. Start your own CRM from that banner, or import a CSV.

## What it does

- **Today**: follow-ups that are overdue (an application with no reply after 11 days), tasks waiting on you, interviews without a date, and people you meant to call. Plus a weekly application goal and a 16-week activity heatmap.
- **Pipeline**: a board from Wishlist to Offer. Drag cards between stages (long-press on a phone), filter, or switch to a sortable table. Every move is logged and can be undone. Table rows open with Enter or Space.
- **People**: recruiters, hiring managers and your network. Pick how often to keep in touch and they come back to Today when it is time. A warmth bar shows who is going cold.
- **Insights**: funnel, applications per week, which kinds of role reply most, and how long rejections take. The page states how each number is counted. Past first step means screening or beyond at any point, not only the current stage.
- **Claude**: in any application or person, Claude writes a follow-up, a thank-you note, a referral ask, interview prep, a company brief, a fit read or a cover letter. Paste a job post or an email and Claude fills in a new record for you to check before it saves.
- **Documents**: log the exact CV and cover letter version sent with each application, with template/design, sent date, tailoring notes, a link, and the file itself attached (stored in this browser's IndexedDB, embedded in backups). The sent CV shows on the pipeline card and table, search finds it, and Insights shows which CV version gets replies.
- **Fit score**: save your profile once (your CV or skills), paste a job post into an application, and see a keyword fit score plus the keywords you match and the ones you are missing. Computed in the browser. Nothing is sent anywhere.
- **Tasks, templates, tags, birthdays**: to-dos with due dates, email templates that fill in from the record and work without AI, tags for people, and birthday reminders a week ahead.
- **Calendar export**: an .ics file with interviews, follow-ups (including computed no-reply follow-ups), tasks, keep-in-touch dates and birthdays. Interviews remind you the day before. The rest remind you at 9am on the day.
- **Command bar**: Cmd+K or / to find anything or run any action. N for a new application, P for a new person, 1 to 4 to switch views, B for board/table on Pipeline, D to cycle the theme, ? for all shortcuts.

## Your data

On the web, your CRM lives in this browser, in localStorage under the key `jxcrm.v2`. There is no account and no server copy. Clearing site data deletes it.

A backup file (Data and sync, then Download a backup) holds every application and person with notes, timelines, tasks, job descriptions and logged documents (CV and cover letter versions, with attached files embedded as base64), plus your profile, email templates, weekly goal and name. It does not hold your theme choice, anything in Gmail or Notion, or AI drafts you have not saved. Restoring merges into what is here. Records with the same id are overwritten. Records only in this browser stay.

The app reminds you when the last backup is 30 days old or missing. If saved data cannot be read, the app keeps a copy of the unreadable data in this browser, says so on screen, and lets you download it from Data and sync. It does not quietly start over. If a save fails, for example because storage is full, the app says so and points you to the backup.

CSV import accepts comma, semicolon (German Excel) and tab separated files up to 2 MB and 2,000 rows, with English or German headers. Rows that match an existing company, role and applied date are skipped as duplicates, and the result says how many were skipped. CSV export is applications only, with CV and cover letter version columns but without timelines, tasks or attached files, so it is not a full backup. CSV import reads cvVersion, cvTemplate and coverLetterVersion columns (also CV version / Resume version / Cover letter headers). Cells starting with =, +, - or @ are prefixed so spreadsheets do not run them as formulas.

## How it is built

Plain HTML, CSS and ES modules. No build step, no framework, no dependencies.

- `index.html`, `styles.css`, `app.js`: the app
- `demo.js`: sample data, with dates relative to today
- `api/ai.js`: one Vercel Function that talks to Vercel AI Gateway

The same code also runs inside Claude as an artifact. There, data sits in the artifact database, and Gmail sync, Gmail drafts and Notion import are available. On the web those three are off.

### The AI endpoint

`POST /api/ai` takes JSON with one `prompt` field. The browser sends the record context needed for the draft you asked for. Nothing is sent unless you use a Claude feature.

Limits, stated plainly. The endpoint is public, so it is capped hard:

- Body at most 64 KB, prompt at most 16,000 characters, JSON only.
- At most 900 output tokens per call.
- 20 calls per IP per 10 minutes, counted in memory in one serverless instance. The counter resets on a cold start and other instances count separately, so it slows casual abuse. It is not a global quota and not a billing guard. A real quota needs shared storage.
- Each gateway attempt times out after 20 seconds. The whole request gives up after 45 seconds.
- An empty model reply is treated as a failure and the next model is tried.
- Rate limited calls return 429 with a Retry-After header.

Auth is the project OIDC token, or `AI_GATEWAY_API_KEY` if set. `AI_MODEL` overrides the model (default `anthropic/claude-haiku-5.5`). If a model is not available on the team plan, the endpoint falls back to the next one (Haiku 4.5, Gemini 2.5 Flash Lite, GPT-4.1 nano, Mistral 5 Nano).

## Run locally

Serve the folder with any static server:

```sh
npx serve .
```

`/api/ai` only runs on Vercel (or `vercel dev`). Without it, everything works except the Claude features.

## Deploy

Import the repo in Vercel. There is nothing to configure and no build step. Claude features use Vercel AI Gateway with the project OIDC token.

## Honest limits

- Web data is one browser only, attached document files included (IndexedDB). No sync, no account, no recovery without a backup file.
- The rate limit is per instance, as described above.
- Fit score is keyword overlap, not a judgement of fit.
- Insights depend on what you log. Rejection timing only counts rejections with a date in the timeline or notes.
- Calendar events are all-day, because applications rarely carry a time. Interview reminders fire the day before.
