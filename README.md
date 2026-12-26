# Learning Hub

A private notes app for learning, revising and teaching. The app is public code; the notes are not.
They are stored encrypted in a separate private repository and decrypted only on your own devices.

## Folders

| Folder | What it holds | Where it goes |
|---|---|---|
| `~/Documents/learning-hub-notes` | Plain Markdown notes, one folder per topic (subfolders are subtopics) | Your Mac only |
| `~/Documents/learning-hub` (this repo) | App code | Public repo, served by GitHub Pages |
| `~/Documents/learning-hub-data` | `vault.json` + encrypted `notes.bin` | Private repo |

## Everyday use

```sh
npm run sync                         # publish note changes to every device (asks for the passphrase)
npm run add-videos -- LIST.txt       # add videos from a list of "title line, then link"; skips ones already saved
npm run dev                          # run the app locally against learning-hub-data
npm test
```

In the notes folder, a folder is a topic and a subfolder a subtopic. Names starting with `_` are
ignored (drafts, `_inbox`, `_archive`). If the folder is a git repo, each sync commits a snapshot of
it first, so any change can be undone with git. Moving or renaming a note changes its link and
resets its listening position.

Note frontmatter (all optional):

```yaml
---
title: "Pandas Filtering"
publish: false   # only a literal `true` will ever make a note public
order: 1         # position within its topic
---
```

## How the encryption works

- A random 256-bit data key encrypts each file with AES-256-GCM; the file name is bound in, so files
  cannot be swapped or altered undetected.
- `vault.json` holds that key wrapped by a key derived from your passphrase (PBKDF2-SHA256, 600,000
  rounds). The passphrase itself is never stored.
- On a device, "Keep unlocked" stores the data key in IndexedDB as non-extractable: it can be used
  but not read out. "Lock" deletes it.
- The GitHub token is stored on the device encrypted with the data key.

If the passphrase is lost the vault cannot be decrypted. The plain notes folder on the Mac is the
backup.
