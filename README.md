# Jx CRM

A personal CRM for a job search and the people around it. Built to replace a spreadsheet of applications with something that tells you what to do next.

**What it does**

- **Today**: what needs you right now. Follow-ups that are overdue (an application with no reply after 11 days), tasks waiting on you, interviews without a date, and people you meant to call. Plus a weekly application goal and a 16-week activity heatmap.
- **Pipeline**: a board from Wishlist to Offer. Drag cards between stages (long-press on a phone), filter, or switch to a sortable table. Every move is logged and can be undone.
- **People**: recruiters, hiring managers and your network. Pick how often to keep in touch and they come back to Today when it's time. A warmth bar shows who's going cold.
- **Insights**: your funnel, applications per week, which kinds of role reply most, and how long rejections take.
- **Claude**: in any application or person, Claude writes a follow-up, a thank-you note, a referral ask, interview prep, a company brief, a fit read or a cover letter. Paste a job post or an email and Claude fills in a new record for you.
- **Fit score**: save your profile once (your CV or skills), paste a job post into an application, and see a keyword fit score on the card plus the keywords you match and the ones you're missing. Computed in the browser, nothing is sent anywhere. Inspired by Teal and Simplify.
- **Tasks**: to-dos with due dates on any application or person ("send portfolio", "prepare case study"). Due tasks show up on Today and tick off with one click. Inspired by Huntr.
- **Email templates**: follow-up, thank-you, referral and coffee-chat templates that fill in the name, company, role and date from the record. Editable, and they work without AI. Inspired by Folk.
- **Tags and birthdays**: tag people (berlin, founders, alumni) and filter by tag. Add a birthday and it comes up a week ahead in Keep in touch. Inspired by Dex.
- **Calendar export**: download interviews, follow-ups and tasks as an .ics file, or add one interview straight to your calendar.
- **Excitement and streaks**: rate how much you want each job (1 to 5) and sort by it, and see your daily activity streak.
- **Command bar**: <kbd>⌘K</kbd> or <kbd>/</kbd> to find anything or run any action. <kbd>N</kbd> new application, <kbd>P</kbd> new person, <kbd>1</kbd>–<kbd>4</kbd> to switch views, <kbd>?</kbd> for all shortcuts.
- **Your data**: import a CSV (Notion, Huntr, Teal or any spreadsheet with a Company column), restore a backup, export JSON or CSV.

**Two ways to run it, same code**

| | On the web (Vercel) | Inside Claude (artifact) |
|---|---|---|
| Data | This browser (localStorage) | Your Claude account (artifact database) |
| Starts with | Made-up sample data | Your own data |
| Claude | `/api/ai` through Vercel AI Gateway | Claude in the page |
| Extras | | Gmail sync, Gmail drafts, Notion import |

All sample companies and people in `demo.js` are fictional.

## Design

The look follows the GTM Copilot brand and UI guidelines: the system font stack, one indigo accent, squircle surfaces with hairline borders instead of shadows, KPI tiles, segmented controls and amber (never red) for anything overdue. All colours are CSS tokens in `styles.css`. Light, dark and system themes are built in, with a toggle in the sidebar and in Data and sync.

Motion follows Apple's Human Interface Guidelines: purposeful, brief, interruptible and optional. Sheets and dialogs spring in, a dropped card glides to its new column while the others make room (View Transitions), views settle in panel by panel, the goal ring and bars fill to their values, and ticking a task draws the check. Turn on Reduce motion in your system settings and all of it switches off.

## Run locally

No build step. Serve the folder with any static server:

```sh
npx serve .
```

`/api/ai` only runs on Vercel (or `vercel dev`). Without it, everything works except the Claude features.

## Deploy

Import the repo in Vercel; there is nothing to configure. Claude features use [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) and authenticate with the project's OIDC token. To use a key instead, set `AI_GATEWAY_API_KEY`. `AI_MODEL` overrides the model (default `anthropic/claude-haiku-5.5`). On the AI Gateway free tier, where that model needs credits, it falls back to the next available model (Haiku 4.5, Gemini 2.5 Flash Lite, GPT-4.1 nano, Mistral 5 Nano). The endpoint caps each visitor at 20 calls per 10 minutes and 900 output tokens per call.

## Files

- `index.html`, `styles.css`, `app.js`: the app (plain ES modules)
- `demo.js`: sample data, dates relative to today
- `api/ai.js`: Vercel Function that talks to AI Gateway
