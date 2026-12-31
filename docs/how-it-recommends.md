# How it recommends

[proton-hint](../README.md) · [Installation](../README.md#installation) · **How it recommends** · [In Steam](in-steam.md) · [Development](development.md)

proton-hint checks these in order and stops at the first one that has an answer.

1. **Valve's pick**, when Valve ties the game to a Proton, or rates the game as working and names a Proton for it.
2. **Native**, when Steam runs the game's own Linux version.
3. **ProtonDB reports** otherwise.

With a pick from Valve, the tooltip also says how many reports call the game working. That never changes the pick.

## What the reports have to show

The default is Proton Stable.

| The entry says | When |
| --- | --- |
| **GE-Proton (community)** or **Proton Experimental (community)** | It does at least 20 points better than the default, both have at least 10 reports, and chance doesn't explain the gap. |
| **Default is fine** | No other Proton stands out, and the default works in at least 80% of its reports. |
| **Native, no Proton needed** | Most reports are about the Linux version, and it works in at least 80% of them. |
| **Mostly not working** | No other Proton stands out, and the game works in less than 40% of all reports. |
| **Mixed reports** | There are enough reports, but no clear answer in them. |
| **Not enough data** | Fewer than 10 reports can be compared, or none of them is about the default. |
| **Couldn't check** | Steam's files or the report data couldn't be read. |

## Which reports count

- **The last 12 months**, up to the month in the tooltip.
- **Only the last 60 days**, when they are clearly better or worse than the months before: at least 10 reports on each side, 20 points apart, and less than a 1% chance of that being luck. The one exception: a recommended Proton stays when two months of reports are too few to compare it with the default.
- **Steam Deck reports** count like any other.
- **Reports that don't say which Proton they are about**, about 15% of them, are counted but not used for the recommendation. That is why ProtonDB can show more reports than the plugin compares.

## Slowdowns

The entry adds **slowdowns reported** when at least a quarter of the players who answered that question saw them. It uses reports from your own GPU brand when there are at least 10, otherwise those from all desktops. Steam Deck reports are left out here.

This note never changes the recommendation.

## Planned: a warning

Not built in yet: a warning when you picked a Proton for a game yourself and it is older than the recommended one, or clearly worse in reports. An older Proton that works in at least 80% of its reports, with 5 or more of them, gets a remark instead.
