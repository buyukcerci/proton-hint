# Development

[proton-hint](../README.md) · [Installation](../README.md#installation) · [How it recommends](how-it-recommends.md) · [In Steam](in-steam.md) · **Development**

## Build

You need [Bun](https://bun.sh).

```sh
git clone https://github.com/buyukcerci/proton-hint.git
cd proton-hint
bun install
bun run build          # build/proton-hint.star
```

To try it in Steam, follow [Installation](../README.md#installation) from step 3.

## Test

The tests also need LuaJIT, Python 3 and pytest. On Arch and CachyOS, `sudo pacman -S luajit python-pytest` installs them.

```sh
bun run check          # types, the rule, the play bar entry and the backend
python3 -m pytest      # the data script
```

## Report data

[`data/summary.json`](../data/summary.json) is built from ProtonDB's monthly export by [`data/build_summary.py`](../data/build_summary.py). A scheduled job looks for a new export every week and refuses one that looks broken.

### Build it yourself

Download an export from [bdefore/protondb-data](https://github.com/bdefore/protondb-data/tree/master/reports). The script takes about 3.5 GB of memory.

```sh
python3 data/build_summary.py reports_nov1_2026.tar.gz data/summary.json
```

### After a change to the script

Start **Update report data** by hand under Actions, with "Build again" ticked. When the change moves so many games that the script refuses its own result, build the file yourself with `--force`:

```sh
python3 data/build_summary.py --force reports_nov1_2026.tar.gz data/summary.json
```

### When the weekly job stops

- **It fails, and GitHub sends a mail,** when there has been no new export for 75 days.
- **GitHub switches it off** after 60 days without a commit. Switch it on again under Actions.
