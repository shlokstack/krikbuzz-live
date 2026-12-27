# Commit log

What each commit added and who authored it.

## Committed

| # | Commit | Author | Message | What it added | Files |
| --- | --- | --- | --- | --- | --- |
| 1 | `4afc0a6` | shlokstack | Set up the project and its dependencies | Project setup: package list, locked versions, ignored files and a sample settings file with no secrets | `.gitignore`, `package.json`, `package-lock.json`, `.env.example` |
| 2 | `f10620c` | shlokstack | Add the commit log | This log of what each commit adds and who authored it | `Commits.md` |
| 3 | `443a044` | shlokstack | Add cricket scoring rules and match simulator | Runs, wickets, overs, run rate, strike rotation and results; prediction points; the next ball of the demo match | `server/match/score.js`, `predict.js`, `simulator.js` |
| 4 | `304a025` | shlokstack | Add the MIT license | Licence terms for the code | `LICENSE` |
| 5 | `f9ee135` | shlokstack | Add the README | What the app does, how to run and deploy it, the API and how it works | `README.md` |
| 6 | `f98e060` | shlokstack | Remove dates from the commit log | A shorter log without the date column | `Commits.md` |
| 7 | `8ca883e` | shlokstack | Add database, login and settings | Postgres tables, sign up and log in, hashed passwords, fan and admin roles, settings from the environment | `server/db.js`, `auth.js`, `config.js` |
| 8 | `b9edc73` | shlokstack | Add AI features, chat moderation and wicket alerts | Ball commentary, Ask the match, chat moderation and rate limit, innings summary, push alerts for wickets | `server/ai/`, `server/push.js` |
| 9 | `ebb79d5` | shlokstack | Add the API and live feed | API, WebSocket hub with missed-ball replay, match engine, predictions, server start | `server/routes.js`, `hub.js`, `app.js`, `index.js`, `match/engine.js` |
| 10 | `ad19414` | shlokstack | Add the web app | Mobile screens, live updates, offline scorecard, installable app, icons | `public/`, `scripts/make-icons.py` |
| 11 | `f781f8b` | shlokstack | Add unit, contract and load tests | Checks for scoring rules, the API contract and many fans at once | `test/`, `scripts/load-test.js` |
| 12 | `86347f4` | shlokstack | Add the deploy settings | Render service settings; secrets are entered on the host, not stored here | `render.yaml` |
| 13 | `136ea3e` | shlokstack | Run the app in Singapore | Hosting region close to users in India and next to the database | `render.yaml` |
| 14 | `1566524` | shlokstack | Document the tech stack and the live app | Live link, services and libraries used, results of the checks on the live app | `README.md` |
| 15 | `711e09b` | shlokstack | Add a desktop layout and animations | Three columns on desktop, two on tablet, bottom tab bar on phones, motion for score changes, new balls, boundaries and wickets | `public/`, `README.md` |
| 16 | `2e244d2` | shlokstack | Add a close button to the login box | A cross at the top right closes the box and keeps the match on screen | `public/` |
| 17 | `29d80ed` | shlokstack | Keep six balls in place | The close button shared a style name with the six chip, which moved every six to the corner | `public/` |
| 18 | `4cd2427` | shlokstack | Add touch and motion effects | Longer boundary flash, sliding tab highlight, loading placeholders, progress buttons, alert switch, account menu with hold to log out, ball search, saved hearts | `public/`, `README.md` |
| 19 | `11542cd` | shlokstack | Stay inside the free AI limits | AI lines are saved and reused with new names; another model or provider takes over when one is full | `server/`, `test/`, `README.md` |
| 20 | filled in next commit | shlokstack | Document the API keys and the uptime monitor | Which keys are used and where they are set, and how the free server is kept awake | `README.md` |

## Still to commit

Nothing. Every part is committed.

## Keeping this up to date

With each commit, move its part to the first table. A commit cannot contain its own ID, so the ID is filled in with the next commit.
