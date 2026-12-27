# Commit log

What each commit added and who authored it, followed by the problems we hit and how each was fixed.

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
| 20 | `c1fd2ef` | shlokstack | Document the API keys and the uptime monitor | Which keys are used and where they are set, and how the free server is kept awake | `README.md` |
| 21 | `a2af0c1` | shlokstack | Log the problems and their fixes | Every commit so far, and what went wrong along the way | `Commits.md` |
| 22 | `b60cb64` | shlokstack | Add the logo and a green live dot | A ball with a stitched seam on the app icons, browser tab and header | `public/`, `scripts/make-icons.py` |
| 23 | `94c2191` | shlokstack | Shorten the README | Phone, tablet and desktop layouts first, then features, setup, API and checks | `README.md` |
| 24 | `92c926d` | shlokstack | Keep the ball speed within the rule | Docs say 2.7 seconds a ball, and why it must stay under 3 | `README.md`, `Commits.md` |
| 25 | `f5d1c2c` | shlokstack | Add the architecture document | How the parts fit, the path of a ball, reconnect, data, AI and scaling | `ARCHITECTURE.md`, `README.md` |
| 26 | `8526031` | shlokstack | Label the saved score when offline | The header says Offline, last saved score, and returns to Live | `public/`, `Commits.md` |
| 27 | `9d1d7de` | shlokstack | Complete the submission documents | Test logins, feature status, AI usage log and trade-offs | `README.md`, `ARCHITECTURE.md` |
| 28 | `6478e32` | shlokstack | Clarify contributions in the README | Edited on GitHub | `README.md` |
| 29 | `23af71f` | shlokstack | Add LinkedIn and GitHub links | Edited on GitHub | `README.md` |
| 30 | `e4f4fb6` | shlokstack | Update README | Edited on GitHub | `README.md` |
| 31 | `cdc59f4` | shlokstack | Update README | Edited on GitHub | `README.md` |
| 32 | this commit | shlokstack | Pause the match when nobody is there | Spares the free database; resumes on a visit; IDLE_PAUSE_MINUTES=0 turns it off | `server/`, `test/`, `render.yaml`, docs |

## Problems and how we fixed them

| Problem | Cause | Fix | Where |
| --- | --- | --- | --- |
| Web push did not load | the library was imported the wrong way | changed the import | before commit 8 |
| A reconnecting screen could skip missed balls | reloading the match moved the last ball number forward | the number is set only on first load; after that only the live feed moves it | before commit 10 |
| An innings summary disappeared too quickly | the query did not keep the latest summaries across matches | the two newest summaries are always returned | before commit 9 |
| First deploy failed: `password authentication failed` | the masked `********` password was copied by selecting the text | used Neon's **Copy connection string** button and updated `DATABASE_URL` | Render setting |
| The region first suggested was far from users | the server should sit near India and the database | moved to Singapore | `136ea3e` |
| Phone layout opened on Chat after the screen was widened | the wide layout's tab choice was carried over | the fan's own choice is remembered separately | `711e09b` |
| Login box could only be closed by the link at the bottom | there was no close button | added a cross at the top right | `2e244d2` |
| Every six circle jumped to the corner of the screen | the close button and the six circle shared the style name `x` | renamed the button's style | `29d80ed` |
| New ball animations were cut off | the whole feed was redrawn after every ball | the feed is drawn once, then balls are added one by one | `4cd2427` |
| AI commentary turned into the built-in lines (status 429) | Groq's free plan allows 100 requests a day per model, and the app asked on every ball | lines are saved and reused, and another model takes over when one is full | `11542cd` |
| A Gemini key was ignored while a Groq key was set | only one provider was used | Gemini now backs up Groq | `11542cd` |
| The free server slept when nobody visited | Render stops idle free services | UptimeRobot calls `/api/health` every 5 minutes | monitor setting |
| The uptime monitor watched the wrong address | it pointed at UptimeRobot's own dashboard | changed it to the app's health address | monitor setting |
| Slowing the balls broke a requirement | `BALL_MS` was set to `6000`, but a ball is needed at least every 3 seconds | set it to `2700` | Render setting |

One message is still seen and needs no fix: `could not bowl: duplicate key` appears for a few seconds during a deploy, while the old and new versions both run.

## Still to commit

Nothing. Every part is committed.

## Keeping this up to date

With each commit, move its part to the first table. A commit cannot contain its own ID, so the ID is filled in with the next commit.
