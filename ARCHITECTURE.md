# Architecture

One Node.js process serves the web app, the HTTP API and the WebSocket hub, and runs the ball simulator. Data lives in PostgreSQL.

```mermaid
flowchart LR
  subgraph Browser
    UI[Web app]
    SW[Service worker]
  end
  subgraph Server["Node.js server (Render)"]
    API[HTTP API]
    HUB[WebSocket hub]
    SIM[Simulator]
    ENG[Match engine]
    AI[AI module]
  end
  DB[(PostgreSQL on Neon)]
  LLM[Groq, then Gemini]
  PUSH[Browser push services]
  R[(Redis, optional)]

  UI -- HTTP --> API
  HUB -- live balls, chat --> UI
  SW -. offline copy, wicket alerts .- UI
  SIM --> ENG
  ENG --> DB
  ENG --> HUB
  ENG --> AI
  API --> ENG
  API --> DB
  API --> AI
  AI --> LLM
  ENG --> PUSH
  PUSH --> SW
  HUB <-.-> R
```

## Parts

| File | Job |
| --- | --- |
| `server/match/simulator.js` | invents the next delivery from fixed odds |
| `server/match/score.js`, `predict.js` | scoring rules and prediction points |
| `server/match/engine.js` | bowls one ball at a time: save, send, then the slow work |
| `server/hub.js` | WebSocket fan-out, replay on reconnect, heartbeat, Redis |
| `server/routes.js` | HTTP API, roles, rate limits |
| `server/auth.js` | scrypt password hashes, signed login tokens |
| `server/ai/` | provider calls, commentary, Ask, moderation, summary |
| `server/db.js` | one `query()` over PostgreSQL or PGlite |
| `server/push.js` | wicket alerts |
| `public/` | the web app: HTML, CSS and JavaScript with no build step |

## The life of a ball

```mermaid
sequenceDiagram
  participant S as Simulator
  participant E as Engine
  participant D as Database
  participant H as Hub
  participant F as Fans
  S->>E: next delivery
  E->>D: save with the next seq
  E->>H: publish
  H->>F: ball
  E->>D: score predictions, if the over ended
  E-->>E: commentary, summary, alerts (not awaited)
  E->>D: save the commentary
  H->>F: commentary for that seq
```

- A ball is **saved before it is sent**, so any ball a fan has seen can be replayed.
- Balls are bowled strictly one after another, so `seq` has no gaps or repeats.
- AI and push run **after** the ball is out, so a slow provider cannot delay the feed.
- The default is one ball every 2.5 seconds (`BALL_MS`). The match loops forever, and the last 20 matches are kept.
- After 15 minutes with no connected fan and no API call, bowling pauses so the free database can sleep. It resumes from the same ball. `IDLE_PAUSE_MINUTES=0` turns this off, and it is always off with Redis.

## Reconnecting

The client connects to `/ws?matchId=demo&since=<last seq>`.

1. The hub adds the socket first, holding live messages in a queue for it.
2. It reads and sends every saved ball after `since`.
3. It sends the queue, skipping balls already sent, then goes live.

Joining before reading means no ball can fall between the two. A ping every 15 seconds drops dead connections.

## Data

| Table | Holds | Key rule |
| --- | --- | --- |
| `users` | email, name, password hash, role | unique email |
| `balls` | each delivery and its commentary | key `(match_id, seq)` |
| `predictions` | one pick and its points | one per fan per over |
| `chat` | accepted messages | |
| `summaries` | innings summaries | one per innings |
| `ai_lines` | commentary lines the AI has written | reused between restarts |
| `push_subs` | wicket alert subscriptions | |
| `settings` | keys the app generates itself | |

A prediction is written only if that over has no ball yet; the database checks this in the same statement as the insert.

## Login and roles

A login returns a signed token valid for 7 days. The user and role are read from the database on each request. Signup always creates a fan; the one admin comes from environment variables.

## AI

| Feature | How it stays grounded | If the AI is unavailable |
| --- | --- | --- |
| Commentary | the model sees only the outcome, with `BATTER` and `BOWLER` as names; a line with an unknown number is thrown away | saved lines, then a template |
| Ask the match | the model only picks a question type; code builds the answer from stored balls | keyword matching |
| Moderation | a local word list, then the model | the word list alone |
| Innings summary | code picks the three highlights; the model writes one sentence | a sentence built by code |

**Free limits.** Groq's free plan allows 100 requests a day per model, so the AI does not write a new line for every ball. It writes up to four for each kind of delivery and reuses them. A model over its limit is paused and the next is tried. Commentary calls are made only while someone is connected.

## Deployment

A push to `main` redeploys on Render (`render.yaml`, Singapore). The database is on Neon. An UptimeRobot monitor calls `/api/health` every 5 minutes so the free server does not sleep. Secrets are set in Render, never in the repository.

## Trade-offs

| Choice | Why | What it costs |
| --- | --- | --- |
| One process for web, API, hub and simulator | simple to deploy on one free server | one point of failure |
| Plain WebSockets (`ws`), not Socket.IO | the contract asks for `/ws`; replay by `seq` is a few lines | we wrote the heartbeat and reconnect ourselves |
| No front-end framework | nothing to build, small to load on a phone | screen updates are written by hand |
| PostgreSQL, with PGlite locally | the database enforces one pick per over; no local setup | a hosted database is a network hop away |
| Reused AI lines | fits 100 requests a day per model | commentary repeats and is less specific |
| Ask: model picks the question, code answers | no invented numbers | only a fixed set of questions |
| Rate limits kept in memory | no extra service | not shared between instances |
| Pausing the match when nobody is there | the free database has monthly running limits | no wicket alerts while paused |
| Free hosting and an uptime monitor | no cost | limited capacity, and depends on the monitor to stay awake |

## Scaling and limits

With `REDIS_URL` set, every message goes through Redis, so fans on any instance receive it. Run the simulator on exactly one instance (`RUN_SIMULATOR=true`); the others ask it to bowl.

At about 100,000 fans, in the order things would break:

1. **One process holding all the sockets.** Add instances behind a load balancer, with Redis.
2. **Everyone reconnecting at once** after a network drop, each querying the database. Serve recent balls from a cache.
3. **Chat and login rate limits** are kept per instance. Move them to Redis.

Known limits of the current build:

- The two-instance Redis setup has not been load tested.
- With several instances, commentary calls depend on fans being connected to the simulator's instance.
- Only one match, `demo`, exists.
