# proton-hint

Shows the recommended Proton version on Steam library pages and warns when a game uses a different one.

> **Early work.** The first version is being tested and there is no release yet.

proton-hint is a [Millennium](https://steambrew.app) plugin for the desktop Steam client on Linux. It adds one more entry to the row beside the Play button, to the right of Achievements.

## How it recommends

1. **Valve's pick**, when Valve rates the game as working and names a Proton for it.
2. **ProtonDB reports** otherwise. Another Proton is only recommended when it and the default both have at least 10 reports in the last 12 months, it does at least 20 points better, and chance doesn't explain the gap.
3. When reports are few or split, it says so instead of guessing.

Slowdowns people report are shown as a note, using reports from your own GPU brand when there are enough. They never change the recommendation.

The warning appears when you picked a Proton for a game yourself and it is older than the recommended one, or clearly worse in reports. Custom builds such as proton-cachyos are left alone.

## Data

`data/summary.json` is built from ProtonDB's monthly export by `data/build_summary.py`. A scheduled job looks for a new export every week.

```sh
python3 data/build_summary.py reports_nov1_2026.tar.gz data/summary.json
```

## What it costs Steam

- Only the game whose page is open is looked up. The library is never scanned and nothing is polled.
- Reports are processed on GitHub. The plugin looks up one row of a small file and makes no request per game.
- Valve's pick is read from Steam's own files in Millennium's separate backend process, one record at a time, and kept until Steam changes the file.

## Development

You need [Bun](https://bun.sh) and LuaJIT.

```sh
bun install
bun run check          # types, the rule, the play bar entry and the backend
python3 -m pytest      # the data script
bun run build          # build/proton-hint.star
```

## Licence

The code is [MIT](LICENSE). `data/summary.json` is derived from [ProtonDB](https://www.protondb.com) data and is under the [ODbL](data/LICENSE.md).

Not affiliated with Valve, ProtonDB or Millennium.
