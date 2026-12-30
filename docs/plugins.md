# Plugins

A plugin adds a panel to the workbench. It is a folder with two files, and you (or Claude) can write one in a few minutes.

## Add one

Put the folder in `~/.local/share/initiative-workbench/plugins/` on the machine the server runs on, then switch it on in **Settings → Plugins**. New plugins are always off at first. To try the example, from this repo's folder:

```sh
mkdir -p ~/.local/share/initiative-workbench/plugins
cp -r examples/plugins/status-board ~/.local/share/initiative-workbench/plugins/
```

To remove one, delete its folder.

## Write one

```
plugins/
  waiting/            the plugin's id: lowercase letters, digits and dashes
    plugin.json
    index.html
```

`plugin.json`:

| Field         | What it is                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| `name`        | The panel's title. Required.                                                                               |
| `place`       | `"main"`: a button in the top bar opens it in the main panel. `"side"`: always shown, in a column on the right. Required. |
| `description` | One line shown in Settings.                                                                                |

`index.html` is one ordinary page, with its styles and scripts inside it. A second file in the folder isn't served. Libraries and pictures can come from the web by full `https://` address.

```html
<ul></ul>
<script>
  async function draw() {
    const items = await workbench.inbox();
    document.querySelector('ul').replaceChildren(
      ...items.map((item) => {
        const li = document.createElement('li');
        li.textContent = item.summary;
        li.onclick = () => workbench.open(item.nodeId);
        return li;
      }),
    );
  }
  workbench.onChange(draw);
  draw();
</script>
```

Use `textContent`, not `innerHTML`, for titles and summaries: they are text agents wrote.

After you edit a plugin, click away from the workbench window and back: it loads the new version.

### `workbench`

| Call                     | What it does                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `await workbench.nodes()` | The tree as a flat list, parents first: `{ id, parentId, kind, title, status }`. `kind` is what the node holds: `chat`, `terminal`, or `node` when it holds nothing yet; `status` is `null` for one holding nothing, else `idle`, `working`, `needs_input`, `ready_for_review`, `done`, `failed` or `stopped`. |
| `await workbench.inbox()` | What is waiting for you, most urgent first: `{ id, nodeId, type, summary, createdAt }`. `type` is `question`, `permission`, `error` or `review`. |
| `await workbench.open(id)` | Opens that node in the main panel. Fails if it isn't in the tree.                                  |
| `workbench.onChange(fn)`  | Calls `fn` whenever the tree or inbox changes. Returns a function that stops it.                                      |

### Colours

The page starts with the app's background, text colour and font, and gets the theme as CSS variables: `--background`, `--foreground`, `--card`, `--primary`, `--muted-foreground`, `--border`, `--ring`, `--radius`, `--status-working`, `--status-attention`, `--status-success`, `--status-failed` and the rest of `design-system/tokens.ts`. They change with the theme, so use them instead of fixed colours.

## What a plugin can't do

Its page runs in a sandboxed frame. It can't read the rest of the app, your saved server token or the server's API, so it can't start, answer or message an agent, or touch your files. It can't store anything between loads, open new windows, or read a chat's messages.

It can use the internet, so it could send the titles and inbox summaries it sees somewhere. Only switch on plugins you trust.
