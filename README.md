# Krikbuzz Live

**Live app: https://krikbuzz-live-73dl.onrender.com** (free hosting: the first visit after a quiet spell can take about a minute)

A real-time cricket match centre: live score, ball-by-ball feed with AI commentary, over predictions with a leaderboard, moderated fan chat and "Ask the match". An endless simulated match (`demo`) is always on.

Built with Node, Express, `ws` and Postgres. The web client is plain HTML, CSS and JavaScript with no build step.

## Tech stack

| Part | What we used | What it does here |
| --- | --- | --- |
| Runtime | Node.js 22.9 or newer | runs the server |
| Web server | Express 5 | the HTTP API and static files |
| Live updates | WebSockets (`ws`) | pushes each ball to every fan |
| Database | PostgreSQL (`pg`), hosted on Neon | users, balls, predictions, chat, summaries, push subscriptions |
| Local database | PGlite | Postgres inside Node, so local runs and tests need no setup |
| AI | Groq: `openai/gpt-oss-20b`, then `openai/gpt-oss-120b` and `qwen/qwen3.8-27b` when a limit is reached | commentary, Ask the match, chat moderation, innings summary |
| AI alternative | Google Gemini, model `gemini-3.5-flash-lite` | used when only a Gemini key is set |
| Login | JSON Web Tokens (`jsonwebtoken`), scrypt password hashing | sign up, log in, fan and admin roles |
| Push alerts | Web Push (`web-push`) | wicket notifications |
| Scaling (optional) | Redis pub/sub (`ioredis`) | shares balls between several instances |
| Web client | HTML, CSS and JavaScript, no framework or build step | the mobile-first screens |
| Offline and install | Service worker and web app manifest | installable app, last scorecard offline |
| Voice | Web Speech API | spoken questions |
| Tests | Node's built-in test runner, a load test script | unit, contract and load tests |
| Hosting | Render, Singapore region | runs the app |

## Run it

```
npm install
cp .env.example .env    # optional: every setting has a local default
npm start               # http://localhost:3000
npm test                # unit and contract tests
```

With no `DATABASE_URL` it uses PGlite (Postgres inside Node) in `./data`. With no AI key, commentary uses templates, chat uses a word list and Ask uses keyword matching.

## Put it online (Render and Neon, both have free plans)

1. Create a Postgres database at neon.tech and copy its connection string (we use the Singapore region, next to the app).
2. Push this repository to GitHub, then in Render choose **New, Blueprint** and pick it (`render.yaml`).
3. Fill in `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `GROQ_API_KEY` (from console.groq.com) or `GEMINI_API_KEY`.
4. Check `/api/health`, then run `node scripts/load-test.js https://your-app.onrender.com 50 30`.

A free Render service sleeps when idle. Point an uptime monitor at `/api/health` while it is being judged.

## Checked on the live app (26 December 2026)

| Check | Result |
| --- | --- |
| `GET /api/health` | `{"status":"ok"}` |
| Reconnect after 10 seconds offline | 24 balls in a row received, none missing, none repeated |
| 50 fans at once, from one computer (`scripts/load-test.js`, 20 s) | all 8 balls reached every fan, 9 ms worst spread, no failed connections |
| AI commentary | 15 of 25 balls written by the model, the rest by the built-in template |
| Offline, in Chrome | the last score still shows after a reload with no network |

## Phone and desktop layouts

| Screen | Layout |
| --- | --- |
| Phone | score on top, one section at a time, tab bar at the bottom within thumb reach |
| Tablet | live feed always on screen, the other sections switch beside it |
| Desktop | scorecard, live feed and leaderboard, chat and Ask in three columns under a wide scoreboard |

Motion marks what changed: the score ticks, the current over's bar grows, new balls slide in, and a four, six or wicket takes over the scoreboard for a moment. It is turned off or reduced for people who ask their device for less motion.

Controls answer touch too:

- the tab highlight glides to the chosen section, and main buttons lean toward the mouse
- a button turns into a progress bar while its request runs, and grey lines stand in until content arrives
- wicket alerts are a switch; the account menu grows from its button, and logging out needs a press and hold (a keyboard press works at once)
- the search icon opens into a filter for recent balls, and the scoreboard tilts with a quick swipe
- a heart on each four and six saves it on this device only

## API

| Request | Who | Notes |
| --- | --- | --- |
| `GET /api/health` | anyone | `{"status":"ok"}` |
| `POST /api/auth/signup`, `/api/auth/login` | anyone | returns `{token, user}`; send `Authorization: Bearer <token>` |
| `GET /api/matches`, `/api/matches/demo` | anyone | score, open over, scorecard |
| `GET /api/matches/demo/balls?since=<seq>` | anyone | every ball after `seq` |
| `WS /ws?matchId=demo&since=<seq>` | anyone | missed balls first, then live |
| `POST /api/matches/demo/predictions` | fan | `{innings, over, bucket}`; 409 if closed or already picked |
| `GET /api/matches/demo/leaderboard` | anyone | |
| `POST /api/matches/demo/chat` | fan | 429 over 5 in 10 s, 422 if abusive |
| `POST /api/matches/demo/ask` | fan | `{question}` gives `{answer}` |
| `POST /api/matches/demo/simulate` | admin | bowls one ball |

Signup always creates a fan. The only admin comes from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## How it works

```
simulator -> engine -> database (saved first) -> hub -> every fan
                          |                       |
                          |                       +-- Redis pub/sub between instances (optional)
                          +-> then, separately: scoring picks, AI commentary, summary, wicket alerts
```

| Folder | What is in it |
| --- | --- |
| `server/match/` | scoring rules, simulator, prediction points, the engine |
| `server/ai/` | provider calls, commentary, ask, moderation, summary |
| `server/` | API, WebSocket hub, login, database, push |
| `public/` | the web app, including the offline service worker |

**How does a reconnecting fan get missed balls?** Each ball has an increasing `seq` and is saved before it is sent. The client reconnects with the last `seq` it saw. The hub first adds the socket to its list with live messages held in a queue, then sends the saved balls after `seq`, then the queue without duplicates. Joining before reading means no ball can slip between the two.

**How is the AI stopped from inventing numbers?** In Ask, the model only picks which question was asked from a fixed list. The code builds the answer from stored balls, and refuses anything else. Commentary and summaries are given only the facts of that ball or innings, and any line containing a number that was not given is thrown away.

**What breaks first at 100,000 fans?** One Node process holding all the sockets. Add instances behind a load balancer with `REDIS_URL` set, with `RUN_SIMULATOR=true` on exactly one. Next is the burst of reconnect queries after a network drop, which should be served from a cache of recent balls. Then the chat and login rate limits, which are kept per instance and should move to Redis.

## Predictions

The over that has not started yet is open. The database refuses a pick once that over has a ball, and allows one per fan per over. After the over: 10 points for the right range, 3 for a neighbouring range.

## Extras

- Wicket push alerts (Ranks tab). The keys are generated on first start.
- Installable app that shows the last scorecard offline.
- Voice questions in browsers with speech recognition.

## Limits

- Balls from the last 20 matches are kept.
- Groq's free plan allows 100 requests a day for each model. So commentary does not call the model on every ball: it writes up to four lines for each kind of delivery, keeps them in the database and reuses them with the players' names filled in. A model that is over its limit is skipped, and when all are, the built-in fallbacks take over.

## License

[MIT](LICENSE)
