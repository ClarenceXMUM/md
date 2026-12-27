# Local folder co-editing

This mode is for local use. It lets the doocs/md editor and another program, such as the Codex CLI, work on the same Markdown files.

The hosted site at md.doocs.org is unchanged.

## Recommended: the standalone local service

On a Mac, from the repository root:

```bash
npx pnpm@12.30.1 md-local install
```

That command builds the editor, remembers your articles folder, and starts a background service at:

```text
http://127.0.0.1:8800/
```

The default folder is `~/Projects/articles`. It is created if it does not exist. If you open a different folder in the editor, that choice is remembered.

Useful commands:

```bash
npx pnpm@12.30.1 md-local status
npx pnpm@12.30.1 md-local logs
npx pnpm@12.30.1 md-local restart
npx pnpm@12.30.1 md-local stop
npx pnpm@12.30.1 md-local uninstall
```

The service starts again when you log in, and it restarts if it crashes.

## Developer mode

You can still run the Vite dev server:

```bash
pnpm web dev
```

Then open http://localhost:5173/md/

## What you can do

- The left panel lists `.md` files in the chosen folder.
- Click a file to open it in the editor.
- Edits are saved back to the same file after a short pause.
- If Codex or another program changes the open file, the editor reloads it when you have no unsaved edits.
- If both sides changed the file, a banner appears. Choose **Reload from disk** or **Keep editor changes**.
- **New article** creates a new `.md` file in the folder.

Browser-storage articles still work when no local folder is open.

## Safety

The file bridge:

- listens on localhost only
- reads and writes only inside the chosen folder
- accepts only Markdown files
- requires a per-session token, so another website cannot drive it

## Day-to-day workflow with Codex

1. Install the local service once.
2. Open http://127.0.0.1:8800/ in your browser.
3. In a terminal, `cd` into `~/Projects/articles` and start Codex.
4. Ask Codex to edit a `.md` file. The open editor updates to show the new text.
5. Edit in the doocs/md preview when you want WeChat styling, then copy from the editor as usual.
