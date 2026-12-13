# PINES Network (pines.loveridden.com)

PINES is its own small Hugo site inside this repo. It builds into `public/pines`, and the site's Cloudflare Worker serves that folder at **pines.loveridden.com**. Old `loveridden.com/pines/...` links forward there automatically.

## Write a story

From the repo's top folder:

```
hugo new content -s pines stories/wolves-beat-garrison.md
```

That makes a file in `pines/content/stories/` with every field ready to fill in. The file name becomes the address: `pines.loveridden.com/wolves-beat-garrison/`.

The top of the file (between the `---` lines) holds the details:

| Field | What it does |
|---|---|
| `title` | The headline |
| `date` | Publish date and time |
| `draft` | `true` keeps it off the live site. Set `false` to publish |
| `label` | Small green label: Recap, Preview, Playoff preview, Feature… |
| `district` | Optional, shows next to the label, e.g. `District 12-2A` |
| `summary` | One or two sentences under the headline; also what The Wolf Den shows |
| `author` | Leave empty for "PINES staff" |
| `featured` | `true` makes it the big lead story on the front page |
| `teams` | School ids from `static/tools/football/schools.json`, like `san-augustine-wolves` |
| `game` | For game stories: `week`, `teams`, `scores`, `status`. Delete it for features |

Below the second `---`, write the story in plain text. Extras you can drop in anywhere:

```
{{< linescore a="7,7,14,7" b="7,0,7,0" >}}
{{< stats >}}{{< stat n="312" label="Rushing yards" >}}{{< stat n="2" label="Takeaways" >}}{{< /stats >}}
{{< pullquote by="Coach Name" >}}The quote goes here.{{< /pullquote >}}
```

## What fills in by itself

- **Scores strip:** every game story from the latest week.
- **Team buttons:** every team that has a story.
- **Team pages:** `pines.loveridden.com/teams/san-augustine-wolves/` and so on.
- **The Wolf Den feed:** stories tagged `san-augustine-wolves` appear at `pines.loveridden.com/feeds/san-augustine.json` as headline + summary + link.
- Team names, colors and logos all come from `schools.json`, so fixing a school there fixes it everywhere.

## Preview and publish

- Preview while writing: `hugo server -s pines -D` then open the address it prints. `-D` shows drafts. School logos don't show in this preview (they live on the main site); everything else does.
- Publish: set `draft: false`, run `build.cmd`, then commit, push and deploy as usual.

The four `sample-...` stories in `pines/content/stories/` are drafts that show how things look. They never publish. Delete them whenever you like.
