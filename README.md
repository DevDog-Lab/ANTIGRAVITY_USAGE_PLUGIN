# Antigravity Usage

An independent [Orca](https://github.com/stablyai/orca) plugin that displays your Google Antigravity CLI quota usage directly in the Orca status bar using Antigravity's official Status Line.

![Antigravity Usage Orca status bar preview showing default Gemini layout and optional Claude/GPT layout with square usage bars using illustrative synthetic values](docs/usage-preview.svg)

*The preview above uses illustrative synthetic values to demonstrate the layout, window ordering, reset countdowns, and refresh button.*

## Features

- **5-hour and weekly quota at a glance**. Displays Gemini quota in the Orca status bar with the 5-hour window first, a separator (`｜`), and the weekly window second (for example, `AGY ━╾── 35% 3h42m ｜ 18% 5d14h`).
- **Optional shared Claude / GPT display**. Can add a second status bar item (`Claude/GPT`) backed by Antigravity's shared third-party quota buckets (`3p-5h` and `3p-weekly`). When enabled, the Gemini label automatically expands from `AGY` to `AGY Gemini`.
- **Configurable usage bars**. Switch between a 4-cell thin line bar (`━`, `╾`, `─`) and 4-cell squares (`■`, `□`), and toggle bars independently for the 5-hour and weekly windows.
- **Usage thresholds**. Usage percentage is calculated as `(1 − remaining_fraction) × 100`. Each status bar item automatically highlights in **warning** tone at `≥ 80%` used and **danger** tone at `≥ 90%` used (based on the higher of its 5-hour and weekly usage).
- **Reset countdowns & tooltips**. Shows `HhMm` countdowns for 5-hour windows and `DdHh` (or `<1h`) for weekly windows (`—` when unavailable or elapsed). Tooltips list each bucket's remaining percentage, reset time and countdown, and the last time a snapshot was received.
- **Automatic and manual refresh**. Refreshes quota on plugin startup, every **15 minutes**, and on demand via the status bar refresh icon.

## Plugin Settings

In Orca, open **Settings → Plugins → Antigravity Usage → Settings**.

| Setting Label | Key | Type | Default | Description |
| --- | --- | --- | --- | --- |
| **Usage Bar Style** | `barStyle` | `string` | `"line"` (**Thin Line**) | Choose `Thin Line` (`line`) or `Squares (■ / □)` (`squares`). |
| **Show 5-Hour Usage Bar** | `showFiveHourBar` | `boolean` | `true` | Show a bar next to the 5-hour usage percentage. |
| **Show Weekly Usage Bar** | `showWeeklyBar` | `boolean` | `false` | Show a bar next to the weekly usage percentage. |
| **Show Claude / GPT Usage** | `showClaudeUsage` | `boolean` | `false` | Display the shared Claude and GPT quota from Antigravity. |

Setting changes are picked up automatically by the plugin worker's 15-second polling cycle.

## Quota Buckets & Ordering

Each status bar item displays the **5-hour window first** and the **weekly window second**, separated by `｜`:

| Status Bar Item | Label | 5-Hour Bucket | Weekly Bucket | Visibility |
| --- | --- | --- | --- | --- |
| Gemini | `AGY` (or `AGY Gemini` when Claude / GPT is enabled) | `gemini-5h` | `gemini-weekly` | Always shown |
| Claude / GPT (shared) | `Claude/GPT` | `3p-5h` | `3p-weekly` | Shown when **Show Claude / GPT Usage** is enabled |

Antigravity reports Claude and GPT under shared third-party buckets (`3p-5h` and `3p-weekly`), so a single `Claude/GPT` item represents that shared quota pool.

## Automatic & Manual Refresh

The plugin keeps quota data fresh using Antigravity's interactive slash command.

- **When refresh runs**. On plugin startup, every **15 minutes** while active, and whenever you click the **refresh button** in the status bar (or invoke the `refresh-quota` command).
- **How refresh works**. The worker runs `refresh.py` with Python 3 to open a short-lived local interactive `agy` session in a PTY, executes the official `/usage` command, waits for the Quota panel to finish loading, and then starts a fresh interactive `agy` session so the official Status Line captures the updated snapshot into an isolated temporary directory before atomically replacing `~/.local/share/antigravity-usage/quota.json`.
- **Progress and errors**. While refreshing, the refresh button switches to an activity indicator. Hover its tooltip to see completion or error details (such as missing `python3` or `agy`, folder trust required, `/usage` timeout, or missing Status Line output).
- **Manual `/usage` in your own terminal**. Running `/usage` in an interactive `agy` session updates quota inside the CLI; Orca's status bar reflects the new values as soon as the CLI emits them to the Status Line.

## Permissions & Privacy

- **Plugin settings-only Orca permission**. `orca-plugin.json` declares only the `settings:own` capability so the worker can read its own four settings (in addition to updating its own contributed status bar items and command). It does not request workspace, terminal, or other Orca API permissions.
- **Execution model**. The plugin uses Orca's `trusted-worker` execution mode and runs locally under your current user account privileges.
- **Official Status Line only**. Quota data is received solely through Antigravity CLI's official Status Line and `/usage` command—there are no unofficial API calls, background network beacons, or external trackers.
- **Minimal local storage**. `receive.mjs` strips account identifiers (`email`) and session paths (`transcript_path`) before writing snapshots atomically to `~/.local/share/antigravity-usage/quota.json` with `0600` file permissions inside a `0700` directory.

## Prerequisites

- **macOS** (automatic/manual PTY refresh uses POSIX `pty`/`termios` and is verified on macOS)
- **Orca `>= 1.4.248`**
- **Google Antigravity CLI (`agy`)** with the English TUI, signed in
- **Node.js**
- **Python 3**

## Installation

Keep this repository in a permanent directory that you will not move while the plugin is active, because both Orca's dev loader and Antigravity's `statusLine.command` reference files inside this folder.

1. **Validate and load the plugin in Orca** from the repository root.

   ```sh
   orca plugin validate .
   orca plugin types .
   orca plugin dev load . --environment local
   ```

   Review the permissions (`settings:own`), execution mode (`trusted-worker`), and fingerprint shown by Orca, then re-run with the `--approve` flag Orca provides if you want to enable it.

2. **Connect Antigravity CLI's official Status Line** in `~/.gemini/antigravity-cli/settings.json`.

   - **If you already have a `statusLine.command` configured**

     ```sh
     python3 configure.py preview
     python3 configure.py install
     ```

     `configure.py` updates only the `statusLine.command` string, wraps your existing command through `receive.mjs` (forwarding `stdin` and preserving `stdout`, `stderr`, and exit status), and stores the original command with `0600` permissions in `~/.gemini/antigravity-cli/antigravity-usage-command-backup.json`.

   - **If you do not have a Status Line configured yet**

     Add `statusLine` to `~/.gemini/antigravity-cli/settings.json` following the [official Antigravity Status Line guide](https://antigravity.google/docs/cli/statusline/), using absolute paths for both `node` and `receive.mjs`:

     ```json
     {
       "statusLine": {
         "type": "command",
         "command": "'/path/to/node' '/path/to/receive.mjs'"
       }
     }
     ```

3. **Verify trust and initial snapshot**

   Start a new interactive `agy` session inside this plugin directory once. Complete any first-run login or folder-trust prompt so both interactive updates and the plugin's refresh button can run cleanly.

### Official Documentation

- [Google Antigravity CLI — Status Line](https://antigravity.google/docs/cli/statusline/)
- [Google Antigravity CLI — `/usage` Command](https://antigravity.google/docs/cli/commands/usage)
- [Orca Plugin Authoring Guide](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md)

## Disable, Restore & Uninstall

1. **Disable or unload the plugin in Orca**
   - To disable temporarily, toggle **Antigravity Usage** off in Orca Settings.
   - To unload the development plugin completely:

     ```sh
     orca plugin dev unload . --environment local
     ```

2. **Restore Antigravity CLI's Status Line configuration**
   - If you installed with `configure.py`:

     ```sh
     python3 configure.py restore
     ```

     If `statusLine.command` was edited manually after installation, `restore` stops without modifying `settings.json` so you can compare `~/.gemini/antigravity-cli/settings.json` and `~/.gemini/antigravity-cli/antigravity-usage-command-backup.json` yourself.
   - If you edited `~/.gemini/antigravity-cli/settings.json` manually, remove the `statusLine` keys you added.

3. **Restart active `agy` sessions** so the CLI stops invoking `receive.mjs`.

4. **Optional cleanup**. Remove `~/.local/share/antigravity-usage/quota.json` (or the `~/.local/share/antigravity-usage/` directory) if you no longer need the saved snapshot.

## Limitations & Troubleshooting

- **TUI dependency for automatic/manual refresh**. `refresh.py` drives interactive `agy` over a local PTY and matches English TUI text (`idle (shift+tab to cycle)`, `/usage`, and the `Weekly` / `Five Hour Limit Remaining` quota panel). Changes to CLI TUI text, non-English CLI locales, an unauthenticated CLI, or an untrusted plugin directory can cause refresh to fail.
- **No server fetch timestamp**. Antigravity's official Status Line payload does not include a server-side fetch timestamp. Tooltips display only the local time when the snapshot was received.
- **Multi-session snapshots**. `~/.local/share/antigravity-usage/quota.json` is replaced atomically per update. If multiple interactive `agy` sessions are open, whichever writes last wins, and older sessions may re-emit cached values. Close previous CLI sessions when switching accounts to prevent stale overwrites.
- **Elapsed reset windows**. Once a bucket's reset time passes, its countdown displays as `—`, while the last received usage percentage remains visible until a new snapshot arrives.
- **Non-interactive / ACP paths**. On the tested Mac, interactive `agy` sessions produced Status Line snapshots. Orca’s `agy acp` session did not produce a snapshot during testing.
- **Unknown `remaining_amount` units**. Buckets that report `remaining_amount` without a documented unit in the public spec are not converted into percentages and are noted in the tooltip as having an unknown unit.
- **Tooltip and status message language**. While the four Orca plugin settings are in English, status bar tooltips, the refresh command title, and refresh status/error messages are currently rendered in Japanese.
- **Troubleshooting**
  - *Usage and countdown stay `—`*: Check the status bar tooltip, restart `agy`, and verify that `node` and `receive.mjs` use valid absolute paths in `~/.gemini/antigravity-cli/settings.json`.
  - *Status bar items do not appear*: Run `orca plugin list --environment local` to confirm the plugin is loaded and approved.
  - *Refresh fails with a trust error*: Open interactive `agy` once inside the plugin directory and accept the folder-trust prompt.
  - *Missed filesystem notifications*: The worker automatically polls `~/.local/share/antigravity-usage/quota.json` every 15 seconds if the directory did not exist at startup or an OS watch event is missed.

## License

This plugin is licensed under the [MIT License](LICENSE).
