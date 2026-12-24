# <img src="assets/logo.svg" width="72" height="72" align="center" alt=""> proton-hint

Shows the recommended Proton version on Steam library pages, and warns when you picked an older or clearly worse one.

> **Early work.** The first version is being tested and there is no release yet.

proton-hint is a [Millennium](https://steambrew.app) plugin for the desktop Steam client on Linux. It adds one more entry to the row beside the Play button, to the right of Achievements.

## How it recommends

1. **Valve's pick**, when Valve ties the game to a Proton, or rates the game as working and names a Proton for it.
2. **Native**, when Steam runs the game's own Linux version.
3. **ProtonDB reports** otherwise. Another Proton is only recommended when it and the default both have at least 10 reports, it does at least 20 points better, and chance doesn't explain the gap.
4. If no other Proton stands out, the default is fine when it works in at least 80% of its reports. A game that works in less than 40% of all reports is shown as mostly not working.
5. When reports are few or split, it says so instead of guessing.

Reports count for 12 months, up to the date in the tooltip. When a game's last 60 days are clearly better or worse than the months before (at least 10 reports on each side, 20 points apart, and less than a 1% chance of that being luck), only those 60 days count. The one exception: a recommended Proton stays when two months of reports are too few to compare it with the default.

With a pick from Valve, the tooltip also says how many reports call the game working. That never changes the pick.

About one in seven doesn't say which Proton it is about. Those are counted, but not used for the recommendation, so ProtonDB can show more reports than the plugin compares.

Slowdowns people report are shown as a note, using reports from your own GPU brand when there are enough. They never change the recommendation. Steam Deck reports count for the recommendation, but not for this note.

## When it warns

Only about a Proton you picked for that very game, under **Properties → Compatibility**. The line gets a warning sign when your pick is

- older than the recommended Proton, or than today's Proton Stable where the default is fine
- GE-Proton or Proton Experimental in a game where players' reports call it clearly worse than the default

An older Proton that works in at least 80% of its reports, with 5 or more of them, gets a remark without a sign. So do newer Protons and a GE-Proton that is up to date. Other custom builds, such as proton-cachyos, are not compared at all.

A click on the entry opens the game's ProtonDB page. While there is a warning it opens a small menu instead, where you can also choose **Don't warn for this game**. The same menu switches the warning back on. Your choice is kept in Millennium's settings.

## What it can't do

- Steam's row holds one line. In a narrow window the text is shortened, and when there is no room for the icon either, the entry is hidden.
- Offline, Steam leaves this row empty, so the entry is missing too.
- If the entry disappears from every game after a Steam update, Millennium probably needs an update for that Steam version. Its log then has a line that starts with `proton-hint:`.

## Data

`data/summary.json` is built from ProtonDB's monthly export by `data/build_summary.py`. A scheduled job looks for a new export every week and refuses one that looks broken.

The plugin comes with a copy of that file and fetches newer ones from here, see [below](#what-it-fetches-from-the-internet).

To build it yourself, download an export from [bdefore/protondb-data](https://github.com/bdefore/protondb-data/tree/master/reports). It takes about 3.5 GB of memory.

```sh
python3 data/build_summary.py reports_nov1_2026.tar.gz data/summary.json
```

- After a change to the script, start **Update report data** by hand under Actions, with "Build again" ticked. Add `--force` to the command above when the change moves so many games that the script refuses its own result.
- The job fails, and GitHub sends a mail, when there has been no new export for 75 days.
- GitHub switches scheduled jobs off after 60 days without a commit. If that happens, switch it on again under Actions.

## What it costs Steam

- Only the game whose page is open is looked up. The library is never scanned and nothing is polled.
- Reports are processed on GitHub. The plugin looks up one row of a small file and makes no request per game.
- Newer report data is fetched in the background, after a game page is drawn. No page waits for it, and nothing extra happens when Steam starts.
- Valve's pick is read from Steam's own files in Millennium's separate backend process, one record at a time, and kept until Steam changes the file. Which Proton is Stable today is in one of the same records.

## What it fetches from the internet

One file, once a week: [`data/summary.json`](data/summary.json) from this repository, at `raw.githubusercontent.com`. It is about 55 KB, and usually nothing has to be downloaded when it hasn't changed. After a failed try the plugin waits a day.

The address is the same for everyone. The plugin sends nothing about you, your games or your computer. As with any download, GitHub sees your IP address and that Steam's browser is asking.

The file is data, not code. It is checked from start to end before it is used, then kept in `~/.cache/proton-hint`. Offline, or when something is wrong with the file, the plugin goes on with the newest good copy it has, at worst the one in its package. The tooltip shows which month the reports go up to. Delete that folder and restart Steam to make the plugin ask again.

## Development

You need [Bun](https://bun.sh), LuaJIT, Python 3 and pytest. On Arch and CachyOS, `sudo pacman -S luajit python-pytest` installs the last three.

```sh
bun install
bun run check          # types, the rule, the play bar entry and the backend
python3 -m pytest      # the data script
bun run build          # build/proton-hint.star
```

## Licence

The code is [MIT](LICENSE). `data/summary.json` is derived from [ProtonDB](https://www.protondb.com) data and is under the [ODbL](data/LICENSE.md). The play bar entry is adapted from [ProtonDB Library Badges](https://github.com/Yohlo/protondb-library-badges) by Yohlo, also MIT, see [THIRD_PARTY.md](THIRD_PARTY.md).

Not affiliated with Valve, ProtonDB or Millennium.
