# Quackipedia

*kwack-uh-PEE-dee-uh.* The encyclopedia anyone can duck up.

Every page starts as the real Wikipedia article. Press Edit, click any part of it, and change it. There's no server: the site is on GitHub Pages and the edits are commits in this repo.

## How an edit gets saved

1. The site fills in a GitHub issue called `[edit] Page name`. The person presses Create.
2. The `quack` workflow runs `bot/run.mjs`. It checks the edit, saves it in `edits/`, commits it under that person's name and closes the issue.
3. The same workflow publishes the site. That takes about a minute.

Only the changed paragraph is stored. The rest of the page always comes fresh from Wikipedia.

## What isn't allowed

Slurs, private info (phone numbers, addresses, emails) unless the duck says ok. Everything else goes.

Pages about real people (alive, or died in the last ten years) and real tragedies can be edited, but each edit needs an OK from the duck first. Those are found by Wikipedia's categories.

## Keeping it from getting wrecked

- The site is only files on GitHub Pages, so there's no server of ours to knock over.
- One person gets 20 edits an hour and 5 new pages a day. The same page can't be made twice.
- Every website somebody links to gets looked at (`bot/links.mjs`). If it's on [StevenBlack's lists](https://github.com/StevenBlack/hosts) of gambling, malware or adware sites, that person is banned on the spot. If it only looks like one, the edit is refused. If the bot can't open it, the owner decides. Saying `ok` also takes the ban back.
- GitHub accounts younger than 3 days need an OK. So does everybody when there are more than 60 edits in an hour.

The numbers are at the top of `bot/run.mjs`. None of this applies to the owner.

## Running the place

| To do this | Do this |
| --- | --- |
| Add your own art | Upload it to `site/art/`, then press Add a picture while editing |
| Undo an edit | Press History on the page, open the commit, revert it |
| Reset a page | Delete its file in `edits/` |
| Lock a page | Add its title to `bot/locked.json`: `["Duck"]` |
| Let a waiting edit in, or not | Comment `ok` or `no` on its issue |
| Let in something the bot refused by mistake | Comment `ok` under it |
| Take back everything one person did, and ban them | Actions > quack > Run workflow, type their name under wipe |
| Look at every edit first | Set `mode` in `bot/settings.json` to `approve` (`closed` turns editing off, `open` is normal) |
| Ban someone | Add their GitHub name to `bot/banned.json`, or block them on GitHub |
| Block a word | `node bot/hash-word.mjs <word>`, then add what it prints to `site/js/words.mjs` |
| Read reports | They're issues called `[report] Page name` |

## Not getting a thousand emails

GitHub emails the owner about every issue. Press **Watch** at the top of the repo and pick **Participating and @mentions**. Then only two things send an email: a report, and an edit that's waiting for an OK (once, not again until the waiting ones are dealt with).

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
