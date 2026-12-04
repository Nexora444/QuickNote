# QuickNote

QuickNote lets you capture an idea from your browser toolbar, then find and format it in a larger workspace. Your notes are stored in your browser profile.

## Installation

Download `QuickNote-6.0.5.zip` from [Releases](https://github.com/Nexora444/QuickNote/releases/latest) and extract the **QuickNote** folder somewhere you can keep it. The ZIP is ready to load.

| Browser | How to load QuickNote |
| --- | --- |
| Google Chrome 121+ | Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted **QuickNote** folder. |
| Brave (Chromium 121+) | Open `brave://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted **QuickNote** folder. |
| Firefox 121+ | Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json` in the extracted **QuickNote** folder. |

Firefox removes temporary add-ons when it restarts. A permanent installation on regular Firefox requires a Mozilla-signed add-on. Back up your notes to a `.qnbak` file before closing Firefox or unloading a temporary installation.

### Updating an existing installation

Export a full `.qnbak` backup first. On Chrome and Brave, keep the same browser profile and installation folder, copy in the new files, then click **Reload** on the extensions page. On Firefox, reload from `about:debugging` if the installation is still active, or load the new version and restore your backup if your notes are missing. Use a backup when switching browsers or profiles.

For data from Notes Local 5, use a legacy JSON export and import it into QuickNote. An in-place upgrade can read legacy local storage only when the old data is accessible under the same extension identity and browser profile.

## Taking and organizing notes

- **Quick popup** — write a draft and save it as a note. The category selector appears as soon as you create your first category.
- **Manager** — find a note, create categories, and use the formatting toolbar to add headings, lists, or links.
- **Dashboard** — organize your notes, export a selection, and recover deleted items from the trash.

On first launch, choose English, French, or Spanish. In Settings, you can change the language, theme, accent color, and text size, adjust the sort order, or enable the word count and your browser’s spell checker.

## Backing up and transferring notes

To transfer a few notes to another browser profile, select them in the dashboard, export them as **.qnbak**, then open **Import** in the destination profile. Choose the file, select **Merge**, and confirm. Categories and formatting are transferred along with the notes. If there are conflicts, the skip option leaves out incoming notes whose IDs already exist in the destination.

To copy the entire library, use **Back up**. A full backup also includes the trash, draft, theme, and preferences. **Restore library** replaces the data in the current profile after confirmation. Keep a copy outside your browser profile before uninstalling QuickNote. Backup files are readable in plain text.

To share a note for reading, the dashboard also offers PDF, HTML, Markdown, TXT, RTF, CSV, XML, and JSON exports. To keep a note editable along with its categories, use the .qnbak format. If the PDF needs a system font, QuickNote offers a print preview.

## Privacy

QuickNote stores notes in IndexedDB and requires no account. The extension includes no telemetry or remote synchronization. Its only declared permission is `storage`, which is used for tasks such as data recovery and PDF preview. Links you choose to open from an exported document take you to their respective websites.

## Development

From the repository root, using Node.js 22 and npm:

```sh
npm ci
npm run build
npm test
```

Then load `extension/` as an unpacked extension. This folder contains the manifest, the three interfaces, and the service worker. The editor and PDF engine build entry points are in `src/`. The tests are in `tests/`.

## License

QuickNote is developed by **Nexora 444** and distributed under the MIT license (see `LICENSE`). Library and font notices are available in `extension/licenses/` and alongside the PDF module. In the installable ZIP, these files are located under `QuickNote/`.
