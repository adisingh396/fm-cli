# FM Observatory web dashboard

This directory is a **static, dependency-free frontend**. The Rust backend also
serves it directly when run in API mode (`cargo run --release -- serve`).

## Run it with the Rust backend

```bash
cargo run --release -- serve
# open http://127.0.0.1:8080
```

The API listens on `0.0.0.0:8080` by default. Override with:

```bash
PORT=3000 cargo run --release -- serve
```

## Deploy the frontend on Vercel

1. Deploy this `web` directory as a static site.
2. In the dashboard, set the API base to the Rust service (a Box host or any
   public URL you run the Rust backend at), or add `?api=https://your-api.example`
   to the homepage URL.
3. The browser request is cross-origin; the Rust API already returns permissive
   CORS headers (`Access-Control-Allow-Origin: *`).

No npm/Vite build is required: `index.html`, `app.js`, `editorial.js`, and `styles.css` are
plain static files.

## Season profiles and newspaper

`/awards/ballon` has season write-ups for all 30 ranked players. The top three
are expanded; every other profile can be opened. These describe the selected
season's recorded club and country appearances, including minutes, goals,
assists, xG, shooting, passing, dribbling, chance creation, defending, discipline,
goalkeeping and team honours. Award scores are not displayed. First load reads
the complete retained match archive with bounded concurrency and a progress
indicator; subsequent visits reuse an in-memory edition cache. Totals must
reconcile with that season's history, otherwise detailed prose is unavailable.
The writer never substitutes a player's current-season counters.

`/newspaper` publishes a separate issue for each simulated week, with previous/
next issue navigation and a summer transfer issue. The editor selects at most ten
stories, with one lead, supporting features and briefs, instead of printing every
qualifying event. Selection balances significance, scenario variety, repeated
players/fixtures and roughly 20% major news outside Europe when available. Sparse
issues are not padded. International tournaments have a separate neutral region.

Section tabs, region, linked competition/team/player filters and search narrow
the issue. Removable filter chips show the active constraints. Season, week and
filters are saved in the URL. Even filtered desks remain editorial selections,
not unbounded feeds. Headlines open full articles with a match-file table and
links to the evidence. Layout uses newspaper typography, not invented photos.

The reader checks every retained report for the selected week, including 0-0
games, rather than sampling 160 high-scoring matches from the entire season.
Articles cover late winners/equalisers, creators, comebacks, hat-tricks, knockout
consequences, goalkeeper performances, injuries, poor form, title races, transfers
and honours. Earlier results provide context, but later results/final tables must
not leak into older weekly issues. Historic injury estimates do
not imply a player remains injured today. Every story links to its match report,
table, transfer log or awards archive. Drawn finals use an archived winner when
available without inventing a shootout score. An unplayed table cannot generate
a title-race headline. After rollover the last completed season is the default;
the new season and its transfer wire remain selectable.

Both features use `editorial.js`, with no model service or external news feed.
The new read-only `/api/editorial/reports?season=2026&week=25&offset=0&limit=64`
endpoint serves compact pages with a maximum of 64 ledgers. New builds use it;
older running builds fall back to bounded individual report requests. Changing
filters reads local issue data; Refresh issue checks the API again.
The cache includes API base, world seed,
start marker, engine build, season, week and match count, and discards a read if
the world advances while it is loading. Only retained simulated evidence is
available, not a player's real-world career or deleted historical reports.

Successful reports survive failed requests in the page session. Transient reads
retry automatically; permanent failures expose a Retry control that resumes
missing reads. Awards remain withheld until the full season reconciles. Weekly
newspapers can show partial coverage with an explicit missing-report count.

Run the dependency-free editorial checks:

```bash
node --test scripts/test-editorial.cjs
node --check web/editorial.js
node --check web/app.js
```

## Run that backend on a Box / cloud computer

A Box (or any clean Linux host) only needs this repo and a Rust toolchain:

```bash
git clone <your fm-cli remote> fm-cli
cd fm-cli
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
. "$HOME/.cargo/env"
bash scripts/start-box.sh
```

That leaves the Rust API+dashboard listening on port 8080 (set `PORT=3000 bash
scripts/start-box.sh` to change it).

Then, back on Vercel, set the frontend's **API endpoint** to your Box host
(e.g. `https://api.example.com`) — either in the dashboard's left panel or via
the `?api=https://api.example.com` query parameter. The Rust backend already
returns permissive CORS headers. If you'd rather keep everything on one host,
the same Rust process serves the dashboard too at the API URL.

## Player database endpoints

The player laboratory merges two different universes:

* the **live world pool** (players actually selected into the season world,
  including fully generated world-only players); and
* the **full `data/players.csv` roster** (every source player, including
  full-database players never promoted into this world's active pool).

```text
GET /api/players
GET /api/players?scope=all&sort=ovr&limit=250
GET /api/players?scope=database&sort=ovr&limit=250
GET /api/players?scope=world&sort=goals&limit=250
GET /api/player/db:{PlayerId}
GET /api/player/db/{PlayerId}
GET /api/player/wp:{world-index}
GET /api/player/world/{world-index}
```

`scope=all` defaults to a deduplicated merge: a source player that is also in
the live world appears once as the live profile, with the original contract,
personality, foot, traits and market value attached as `profile` and
`source_attrs`. `scope=database` returns every matching source row, including
source-only prospect records; `scope=world` returns the live generated and
database-backed world players. Filters include `q`/`search`, `nation`,
`league`, `position`, and `min_ovr`; sort options include `goals`, `assists`,
`rating`, `apps`, `ovr`, `future`, `created`, `kp`, `tackles`, and `name`.
