# DevWorld

**Turn any GitHub username into a multiplayer pixel room you can walk into and share.**

![DevWorld demo showing room generation, project exploration, and the city map](docs/demo.gif)

**Try it**. Enter a GitHub username at `${PUBLIC_ORIGIN}` or visit `${PUBLIC_ORIGIN}/u/octocat`. A room opens directly with a guest avatar. Replace `${PUBLIC_ORIGIN}` with the browser-facing URL of your instance.

## What’s inside

- Public repositories become six interactive display stands. A seeded rectangle, L-shape, or loft holds props for 25 languages. A thousand stars earns gold, a 100-day streak switches on a neon sign, and older activity makes plants wither and lamps dim. GitHub signup year appears on the wall clock plaque.
- Open the city map at `${PUBLIC_ORIGIN}/city` to pan between language districts. Each generated room is a building. Visit open doors or unlock a new room for someone sampled from the first 30 followers and first 30 followed accounts.
- Share a room link with an Open Graph preview, a deadpan roast card, or a cached README badge. Room cards show the city district and the number of generated neighbors in the sampled GitHub connections. The regular preview also shows the room’s top percentile by stars. Export a watermarked PNG or 10-second WebM from **Share room**.
- Open **Room replay** on a generated room or add `?replay=1` to its URL. Play, pause, or scrub from the GitHub signup year through today, then export the full replay as a 10-second WebM.
- Leave a sticky note, wave, send a follow cue, or type `/dance`. Chat is room-wide, and its speech bubbles show up within four tiles. Scripted ghosts visit when you’re solo. Active rooms can get a package delivery when GitHub reports a new public push.
- Play with WASD, arrow keys, or touch controls. Press **E** next to a project or trophy. Room light follows your local time, and sound starts muted.
- Explore the Commons and the Lab, discover recently built rooms, or customize your own guest studio with a theme and your choice of repositories.

## Put your room in your GitHub profile

Add this three-line workflow to `.github/workflows/devworld.yml` on the default branch of your `USERNAME/USERNAME` profile repository. Set the Action owner and ref to a trusted published copy of this project, and set `origin` to your reachable DevWorld instance.

```yaml
name: DevWorld room
'on': {schedule: [{cron: '23 6 * * *'}], workflow_dispatch: {}}
jobs: {room: {runs-on: ubuntu-latest, permissions: {contents: write}, steps: [{uses: actions/checkout@v4}, {uses: OWNER/DevWorld/action@REF, with: {origin: 'https://devworld.example.com'}}]}}
```

Run it once from the **Actions** tab, then link the committed image in your profile README. Replace the example origin and username.

```markdown
[![My animated DevWorld room](./devworld-room.svg)](https://devworld.example.com/u/USERNAME)
```

The workflow checks daily at 06:23 UTC and commits a new image when it changes. The image is self-contained and under 150 KB. Preview it at `${PUBLIC_ORIGIN}/badge/USERNAME/room.svg`. The Action fetches the same SVG from `${PUBLIC_ORIGIN}/api/rooms/USERNAME`. Both URLs cache successful responses for one hour. [Scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Use rooms in Discord

`GET /api/card/:user.json` returns the room title, description, and absolute image and room URLs. Set `PUBLIC_ORIGIN` to an HTTPS origin Discord can reach. See the [Discord /room setup guide](docs/discord.md).

## Run and test

Use Node.js 22.16 or later.

```sh
npm ci
npm run dev
```

Open the frontend URL printed by `npm run dev` as your local `${PUBLIC_ORIGIN}`. Use a private window or separate browser profile to try a second guest identity. For multiplayer across devices, use a hostname reachable by both devices.

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Set `DEVWORLD_BROWSER=chrome` or `DEVWORLD_BROWSER=msedge` to use a local browser. Automated tests use a fixture for GitHub API data. For a production build, run `npm start` and open `${PUBLIC_ORIGIN}` on the host serving Express.

## Architecture

```mermaid
flowchart LR
    Client[React and Canvas room]
    Server[Express and Socket.IO]
    GitHub[Public GitHub API]
    Store[SQLite on one volume]
    Cards[Server-rendered PNG and SVG badges]
    Client -->|Room link and discovery| Server
    Client <-->|Presence, movement, notes and chat| Server
    Server -->|Cached profile and activity reads| GitHub
    Server <-->|Rooms, ownership and studios| Store
    Server --> Cards
```

Room generation ranks the 60 most recently pushed owner repositories, skips forks, and uses seeded props on a connected floor plan. Stars and language rankings reflect that sample. Existing rooms load from SQLite and can refresh in the background once their metadata is ten minutes old. A saved room remains playable during a GitHub outage. The import queue runs three jobs at a time and deduplicates room builds by handle. Share PNGs cache for one day and online-count badges cache for five minutes, with stale responses permitted during revalidation.

Replays date project stands from repository creation dates in the current GitHub sample and introduce language furniture using the earliest dated repository in that sample. The first plant can appear when the public record shows activity. Trophy tiers and additional growth use the annual metrics DevWorld has actually observed. Older years can have sparse rooms. Accounts without a signup date start at the earliest dated sampled project, or show one frame for the current room when neither date is available.

With `GITHUB_TOKEN`, DevWorld uses public repository commit contributions within GitHub’s one-year window. The lookup samples up to 100 repositories and 100 dates per repository. Without a token, it uses recent public push dates and shows a commit count only when GitHub supplies counts in the event data. The public Events API can be delayed, so deliveries are best-effort. [GitHub commit contributions](https://docs.github.com/en/graphql/reference/commits) · [GitHub public events](https://docs.github.com/en/rest/activity/events)

Guest identity is tied to the browser. Sticky notes pass a server-side filter for links, slurs, and repeated spam. Visitors can report a note to hide it from the room. To restore or delete reported notes, open **Guestbook → I own this GitHub profile**, add the single-use code to the public GitHub bio, and verify it. You can remove the code from your bio afterward. An owner-restored note leaves the report queue. Publishing notes, reporting notes, and unlocking doors have visitor and network rate limits.

**Delete my room** removes the room, its guestbook, its replay history, and its server-cached images. A persisted opt-out prevents those URLs from rebuilding it. External caches can keep images until their cache entries expire. Committed copies can be removed from the profile repository.

### Seed the city

With the server running, generate rooms for the 200 maintainers in [data/seed-users.txt](data/seed-users.txt). Set `GITHUB_TOKEN` on the server to use authenticated GitHub quotas. The seed client sends ordinary room requests to DevWorld and keeps the token server-side. Pass a custom list as the second argument if needed.

```sh
npm run seed -- "$PUBLIC_ORIGIN"
```

The seeder saves each result in `.data/seed-progress.json` and resumes by handle when you rerun the same command. It waits for the server’s `Retry-After` on a rate limit. Append `--no-wait` to pause with a checkpoint and retry later. Missing or owner-deleted handles are recorded as unavailable. Keep the checkpoint with the world it belongs to, or set `DEVWORLD_SEED_STATE` to use a separate checkpoint for another instance.

### Migrate and back up

On first launch, an empty database imports `.data/world.json` in one transaction and marks the migration complete. The original file stays on disk. If an existing deployment sets `DEVWORLD_DATA` to a custom JSON filename, leave that setting in place for the first launch to migrate it to its sibling `.sqlite` file. Keep the JSON file until you have verified the migrated rooms.

Run a consistent SQLite backup while DevWorld is running. Use a new output filename for each backup.

```sh
npm run backup -- backups/world.sqlite
```

Pass a custom source database as a second argument or set `DEVWORLD_DATA`. To restore, stop DevWorld and point `DEVWORLD_DATA` at the backup copy. Restart and confirm the rooms are available.

## Self-host

```sh
docker build -t devworld .
docker run --rm -p 3001:3001 -v devworld-data:/app/.data devworld
```

### Fly.io

Run `fly launch --no-deploy`, then update its generated `fly.toml` using [fly.toml.example](fly.toml.example). Keep your unique app name and region. Create a volume using `fly volumes create devworld_data --region REGION --size 1`, then deploy one Machine with `fly deploy --ha=false`. Check the attachment with `fly volumes list`. [Fly volume setup](https://fly.io/docs/launch/volume-storage/)

### Render

Push this project with [render.yaml](render.yaml) at the repository root. Create a Blueprint from that repository. The configuration creates one Docker web service and mounts a persistent disk at `/app/.data`. Render requires a paid web service for a persistent disk. [Render Blueprints](https://render.com/docs/infrastructure-as-code) · [Render persistent disks](https://render.com/docs/disks)

### Server settings

| Variable | Purpose |
|---|---|
| `PORT` | Express port, defaults to `3001` |
| `DEVWORLD_DATA` | SQLite database path, defaults to `.data/world.sqlite` |
| `GITHUB_TOKEN` | Optional API token for a higher request limit and calendar metrics. Keep it on the server. |
| `PUBLIC_ORIGIN` | Browser-facing origin used in social metadata and canonical URLs, for example `https://devworld.example.com` |
| `TRUST_PROXY` | Set to `1` when one trusted proxy sits immediately in front of the server |
| `DEVWORLD_ANALYTICS_PROVIDER` | Optional `plausible` or `umami` |
| `DEVWORLD_ANALYTICS_SCRIPT_URL` | Tracker script URL from your analytics instance |
| `DEVWORLD_UMAMI_WEBSITE_ID` | Website UUID when using Umami |

Analytics starts disabled. With a provider configured, the browser can emit `room_created`, `share_clicked`, and `export_clicked`. Props contain the action type and generalized paths. Automatic pageviews stay off. Use an existing or self-hosted analytics instance. [Plausible script options](https://plausible.io/docs/script-extensions) · [Umami tracker functions](https://docs.umami.is/docs/tracker-functions)

Use one server instance with its SQLite database on a persistent volume. Forward WebSocket upgrades and polling requests on `/socket.io/` to the same service that serves the app. Serve the public app over HTTPS so browser connections use WSS and social scrapers can reach the image and badge URLs. GitHub’s image proxy can cache badge counts for longer than the server’s cache. [Render WebSockets](https://render.com/docs/websocket)

Visit [CONTRIBUTING.md](CONTRIBUTING.md) to add a language prop or pick up a first issue. The project uses the [MIT License](LICENSE).
