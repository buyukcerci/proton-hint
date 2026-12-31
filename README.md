# <img src="assets/logo.svg" width="72" height="72" align="center" alt=""> proton-hint

Shows the recommended Proton version on Steam library pages.

[Installation](#installation) · [How it recommends](docs/how-it-recommends.md) · [In Steam](docs/in-steam.md) · [Development](docs/development.md)

> **Early work.** The first version is being tested and there is no release yet.

proton-hint is a [Millennium](https://steambrew.app) plugin for the desktop Steam client on Linux. It adds one more entry to the row beside the Play button, to the right of Achievements. Point at it for the reasons, click it to open the game on ProtonDB.

## What it tells you

- **Which Proton to use:** Valve's pick when there is one, otherwise what players' ProtonDB reports support.
- **How sure that is:** how many reports there are and how many call the game working. When they are few or split, it says so instead of guessing.
- **Slowdowns:** a note when many players report them, from your own GPU brand when there are enough reports.

Only the game whose page is open is looked up. Your library is never scanned.

## Installation

There is nothing to download yet. Until the first release you can build the plugin and try it:

1. [Install Millennium](https://docs.steambrew.app/users/getting-started/installation). It doesn't support Steam from Flatpak or Snap.
2. [Build proton-hint](docs/development.md#build).
3. Copy it to Millennium's plugin folder:

   ```sh
   install -Dm644 build/proton-hint.star ~/.local/share/millennium/plugins/proton-hint.star
   ```

4. Restart Steam, open **Steam → Millennium → Plugins**, switch proton-hint on and save.

## Read more

- [How it recommends](docs/how-it-recommends.md): where a recommendation comes from and what each line means
- [In Steam](docs/in-steam.md): why the entry can be missing, and what the plugin costs Steam
- [Development](docs/development.md): build and test the plugin, update the report data

## Licence

The code is [MIT](LICENSE). `data/summary.json` is derived from [ProtonDB](https://www.protondb.com) data and is under the [ODbL](data/LICENSE.md). The play bar entry is adapted from [ProtonDB Library Badges](https://github.com/Yohlo/protondb-library-badges) by Yohlo, also MIT, see [THIRD_PARTY.md](THIRD_PARTY.md).

Not affiliated with Valve, ProtonDB or Millennium.
