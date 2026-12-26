# Quackipedia

*kwick-uh-PEE-dee-uh.* The encyclopedia anyone can duck up.

Every page starts as the real Wikipedia article. Press Edit, click any part of it, and change it. There's no server: the site is on GitHub Pages and the edits are commits in this repo.

## How an edit gets saved

1. The site fills in a GitHub issue called `[edit] Page name`. The person presses Create.
2. The `quack` workflow runs `bot/run.mjs`. It checks the edit, saves it in `edits/`, commits it under that person's name and closes the issue.
3. The same workflow publishes the site. That takes about a minute.

Only the changed paragraph is stored. The rest of the page always comes fresh from Wikipedia.

## What isn't allowed

Slurs, private info (phone numbers, addresses, emails), web links, and locked pages: people who are alive or died in the last ten years, and real tragedies. Those lock themselves, going by Wikipedia's categories. Everything else goes.

## Running the place

| To do this | Do this |
| --- | --- |
| Undo an edit | Press History on the page, open the commit, revert it |
| Reset a page | Delete its file in `edits/` |
| Lock a page | Add its title to `bot/locked.json`: `["Duck"]` |
| Ban someone | Add their GitHub name to `bot/banned.json`, or block them on GitHub |
| Block a word | `node bot/hash-word.mjs <word>`, then add what it prints to `site/js/words.mjs` |
| Read reports | They're issues called `[report] Page name` |

## Trying it on your computer

```
node bot/build.mjs
python3 -m http.server -d _site
```

Tests: `node --test test/*.test.mjs`

## License of the text

Articles are remixed from Wikipedia and are CC BY-SA 4.0, edits included. By saving an edit you agree to that. Pictures have their own licenses: click one to see it.

## Credits

- Made by clearly124
- The authors of Wikipedia, for the articles
- Linus Torvalds, for Git. Every edit here is a commit
- John, for soap
