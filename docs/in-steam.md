# In Steam

[proton-hint](../README.md) · [Installation](../README.md#installation) · [How it recommends](how-it-recommends.md) · **In Steam** · [Development](development.md)

## When the entry is missing or cut short

- **Narrow window:** Steam's row holds one line. The text is shortened first, and when there is no room for the icon either, the entry is hidden.
- **Offline:** Steam leaves this row empty, so the entry is missing too.
- **Big Picture and games from outside Steam:** they get no entry.
- **Gone from every game after a Steam update:** Millennium probably needs an update for that Steam version. Its log then has a line that starts with `proton-hint:`.

## What it costs Steam

- Only the game whose page is open is looked up. The library is never scanned and nothing is polled.
- Reports are processed on GitHub. The plugin looks up one row of a small file and makes no request per game.
- Valve's pick is read from Steam's own files in Millennium's separate backend process, one record at a time, and kept until Steam changes the file.
