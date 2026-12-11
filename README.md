# Agent Office

A pixel-art office where your Claude Code sessions show up as people at work. The main session is the PM, subagents are engineers, Codex runs are the senior engineer, and you are the CEO who signs off on pull requests.

![Agent Office demo](docs/demo.gif)

The characters move only on Claude Code hook events. The model never spends a token on the screen.

[한국어 README](README.ko.md)

## Try the demo

Needs Node.js only. There is nothing to `npm install`.

```sh
npm start
open "http://localhost:8765/?demo=1"   # one session, plays a scripted scenario
open "http://localhost:8765/?demo=2"   # two sessions, two rooms
```

The demo plays example events only. It does not read your hook log, approvals, or session usage.

## Connect it to Claude Code

Add `hooks/office_event.py` to `~/.claude/settings.json` for eight events. Replace `/path/to/agent-office` with your checkout.

```json
{
  "hooks": {
    "SessionStart":     [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "PreToolUse":       [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "SubagentStart":    [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "SubagentStop":     [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "python3 /path/to/agent-office/hooks/office_event.py" }] }]
  }
}
```

Then run `npm start` and open http://localhost:8765. Each Claude Code session gets its own room, named after the session's working directory. A room closes when its session ends or stays quiet for 30 minutes, and up to four rooms are open at once.

The hook always exits 0, so a broken office never blocks a session. When the event log passes 5 MiB, the hook moves it to `events.jsonl.1`, replacing the previous one, and starts a new log. The server reads only the end of the log, at most 1000 lines.

The server listens on 127.0.0.1 only, because approving a card merges a pull request. It answers only requests addressed to localhost, 127.0.0.1, [::1], or `OFFICE_HOST`, and it accepts an approval only as JSON from its own page. To open the office from another machine, set `OFFICE_HOST` to an address of this machine and open the page at that address.

## How it works

```
Claude Code hooks  >  ~/.claude/office/events.jsonl  >  node server (SSE)  >  browser canvas
```

```
hooks/office_event.py   turns hook input into one JSON line and appends it to the log
server/index.js         tails the log, streams it on /events, serves web/. No dependencies
web/js/director.js      maps events to character states using the rules in the config
web/js/rooms.js         one room per session, closed when the session ends or goes idle
web/js/sprites.js       draws characters from the MetroCity sprite sheets and tiles in code
server/usage.js         reads session transcripts for context size and output tokens
server/furniture.js     reads pixel-agents furniture manifests under assets/furniture
web/js/furniture.js     places that furniture where office.config.json says
office.config.json      characters, colors, desks, and the event rules
```

The meter in each room shows the current context and the output so far. Past 80% of the context limit it shows a badge to clear the session. The limit defaults to 1,000,000 tokens. For a 200k model, set `OFFICE_CONTEXT_LIMIT=200000`.

Environment variables:

```
PORT                     server port, default 8765
OFFICE_HOST              address the server listens on, default 127.0.0.1
OFFICE_EVENTS            event log path, default ~/.claude/office/events.jsonl
OFFICE_EVENTS_MAX_BYTES  size at which the hook moves the log to <log>.1, default 5242880
OFFICE_CONTEXT_LIMIT     context size for the meter, default 1000000
```

## Change the characters and rules

Edit `office.config.json` and reload the page.

- `characters`: name, outfit and hair colors, desk tile. A character sits on the tile above its desk, and a visitor stands two tiles to the right.
- `rules`: the first rule whose conditions all match wins. `walk` sends the character to someone, `then` is the state on arrival, and `back` returns it to its desk after reporting.
- `display`: idle timeout, board and event list lengths, frame rate, theme, and character style. `maxRooms` (default 4) and `roomQuietMin` (default 30) set the room limit and how long a quiet room stays open.

## Furniture

Furniture in the [pixel-agents](https://github.com/pixel-agents-hq/pixel-agents) format can be placed in the office. Copy each item folder, with its `manifest.json` and PNG files, into `assets/furniture/`. That folder is in `.gitignore`, so an asset pack is not committed by accident. Then list the placements in `office.config.json` and reload the page.

```json
"furniture": [
  { "id": "SOFA", "x": 22, "y": 15 },
  { "id": "PC", "x": 31, "y": 12, "state": "off" },
  { "id": "CUSHIONED_CHAIR", "x": 10, "y": 9, "orientation": "side", "mirror": true }
]
```

- `id` is a manifest id or the id of one asset in it. For a group, `orientation` picks the member (default `front`), and `state` picks a state such as `on` or `off`.
- `x` and `y` are the top-left tile on the 36 by 18 tile map. Characters cannot walk through the footprint, except the top `backgroundTiles` rows.
- `mirror` flips a side view that the manifest marks with `mirrorSide`.
- Only the first frame of an animation is drawn.
- A placement that names unknown furniture or does not fit the map is skipped with a warning in the browser console. `/api/furniture` lists what was read and which folders were skipped.

## Approvals

The approval inbox puts pull requests in front of the CEO.

```sh
bin/office approval-request --repo <repo> --pr <PR URL> --title "<title>" --note "<what was checked>" [--session <id>]
```

The request belongs to the session given with `--session`. Without it, the request belongs to the Claude Code session it runs in (`CLAUDE_CODE_SESSION_ID`), and outside Claude Code to the session that stopped last.

The request shows up as a card with a box for an optional note. Approve runs `gh pr merge <URL> --merge` in that repo, and reject records the decision. Either way the note is saved with the decision and shown on the card. Both become office events, so the CEO and PM react on screen.

## Codex as the senior engineer

`bin/swe-run` hands a spec file to Codex and returns only the path of its report. Codex tool calls become the senior engineer's actions.

```sh
bin/swe-run codex --spec .pm/spec-001.md --cwd <repo> [--effort high]
bin/swe-run codex --spec .pm/spec-001.md --cwd <repo> --resume --message "<feedback>"
```

It runs with the profile in `codex/swe.config.toml` (copy it to `~/.codex/swe.config.toml`). The profile drops the skill catalog, turns off reasoning summaries, and caps tool output, which makes the fixed prompt about 15% smaller than the default setup. The report has three parts: files changed, test results, and blockers. Session ids are kept in `.pm/sessions/` so you can resume.

## Night runs

`bin/night-run` spends leftover weekly Codex quota on night jobs: reviewing new commits, re-checking recent work branches, looking for work worth doing, and fixing defects that a review found. Only `fix` jobs change files, and they do it in a separate worktree. Every other job runs Codex in the read-only sandbox.

```sh
cp night.config.example.json night.config.json   # then list your jobs
bin/night-run --dry-run                 # show what would run today
bin/night-run                           # run
bin/night-run --only app-review         # run one job
bin/night-run-schedule print            # show the launchd plist
bin/night-run-schedule install 02:00 ~/night.config.json   # run daily at 02:00 (config defaults to this checkout's night.config.json)
bin/night-run-schedule uninstall        # remove the schedule
```

- `review` jobs fetch the base branch's remote, then run only when the base has new commits since the last run.
- `reverify` jobs re-check branches that got commits in the last `sinceHours` hours and are not merged into the base yet. Branches are not checked out, so no tests run.
- `scout` jobs run every `everyDays` days.
- `fix` jobs take up to `limit` defects from the latest report of the review job named in `from`. A defect is tried once.
- Nothing more runs once weekly quota use reaches `quotaStopPercent`. `maxJobsPerNight` caps Codex runs per night and `jobTimeoutMinutes` caps each run.
- Reports go to `reportDir/<date>/<job>.md`, with a `summary.md` for the day. Scout findings pile up in `reportDir/candidates.md`, and the next scout run skips what is already there.
- Per job you can set `limit` (how many findings), `effort`, `firstDays` (how far back the first review looks), `promptFile` (a custom scout prompt, relative to the config file's folder), and `webSearch`.
- `night.config.json` and `night/` are ignored by git, so your job list stays local.

### How a fix is judged

night-run decides whether a fix is real. It does not take Codex's word for it. A fix passes only if all of these hold:

- at most `maxFiles` files (default 8) and `maxLines` changed lines (default 400)
- it touches at least one test file matching `testPaths`
- it modifies at least one non-test file that already exists on the base (a fix that only adds new files is rejected)
- no line of a test file that already exists on the base is removed or changed
- the configured `test` command passes on the fix
- the same command fails in a fresh worktree where every non-test change is reverted to the base

Test commands run inside `codex sandbox`, which allows writes only to the worktree and temp folders and blocks the network. Set `testSandbox` to false to run them without it.

A passing fix is delivered according to `deliver`:

```text
report   keep a local fix/night-<job>-<date>-<n> branch (default)
push     push that branch to the base's remote
pr       push, open a PR with gh pr create, and add it to the approval inbox
```

Branches that do not start with `fix/night-` or that match the `protectedBranches` regex are never pushed, and nothing is force pushed. The report keeps the verdict and test output, and the diff goes to `<job>-<n>.diff` next to it. Branches of rejected fixes are deleted.

launchd does not use your login shell's PATH, so `night-run-schedule` writes the codex, gh, git and python3 paths it finds at install time into the plist. The log is `~/Library/Logs/agent-office-night-run.log`.

## macOS app

`app/` wraps the page in a macOS window with a menu bar item, and starts the server for you. See [app/README.md](app/README.md).

```sh
./app/build.sh --run
```

## Rendering cost

The 576x288 canvas (36x18 tiles of 16 px) scales up by whole numbers. The background is drawn once and copied each frame. Rendering is capped at 30 frames per second and stops while the tab is hidden.

## Tests

```sh
npm test               # rule, room, usage, and approval tests
./scripts/capture.sh   # renders the demo headless and saves a screenshot to .evidence/
```

## License

MIT. The character sprites are the [MetroCity Free Top Down Character Pack](https://jik-a-4.itch.io/metrocity-free-topdown-character-pack) by JIK-A-4, released under CC0. See [assets/metrocity/LICENSE.md](assets/metrocity/LICENSE.md).
