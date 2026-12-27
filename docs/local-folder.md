# Local folder co-editing

This mode is for local use. It lets the doocs/md editor and another program, such as the Codex CLI, work on the same Markdown files.

The hosted site at md.doocs.org is unchanged. Local-folder bridging runs only with the Vite dev server (`pnpm web dev`).

## Start the editor

```bash
# Optional: open this folder as soon as the editor loads
export MD_LOCAL_DIR="$HOME/Projects/articles"

pnpm web dev
```

Then open http://localhost:5173/md/

If `MD_LOCAL_DIR` is not set, open **File → Local Folder**, paste the absolute folder path, and click **Open folder**.

## What you can do

- The left panel lists `.md` files in that folder.
- Click a file to open it in the editor.
- Edits are saved back to the same file after a short pause.
- If Codex or another program changes the open file, the editor reloads it when you have no unsaved edits.
- If both sides changed the file, a banner appears. Choose **Reload from disk** or **Keep editor changes**. The editor never silently throws away unsaved text.
- **New article** creates a new `.md` file in the folder.

Browser-storage articles still work when no local folder is open.

## Safety

The file bridge:

- listens on localhost only
- reads and writes only inside the chosen folder
- accepts only Markdown files
- requires a per-session token, so another website cannot drive it

## Day-to-day workflow with Codex

1. Put your articles in one folder, for example `~/Projects/articles`.
2. Start the editor with `MD_LOCAL_DIR` pointing at that folder.
3. In another terminal, `cd` into the same folder and start Codex.
4. Ask Codex to edit a `.md` file. The open editor updates to show the new text.
5. Edit in the doocs/md preview when you want WeChat styling, then copy from the editor as usual.
