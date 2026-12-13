---
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
date: {{ .Date }}
draft: true              # change to false when it's ready to publish
label: "Recap"            # Recap, Preview, Playoff preview, Feature, Column...
district: ""             # e.g. "District 12-2A" (optional)
summary: ""              # one or two sentences; shows under the headline and in The Wolf Den feed
author: ""               # leave empty for "PINES staff"
featured: false          # true = lead story on the front page
teams: []                # school ids from static/tools/football/schools.json, e.g. [san-augustine-wolves, garrison-bulldogs]
# For a game story, fill this in (delete it for features). First team = first score.
# game:
#   week: 12
#   teams: [san-augustine-wolves, garrison-bulldogs]
#   scores: [35, 14]
#   status: "Final"      # or "Final · OT"
---

Write the story here.

<!-- Extras you can drop in:
{{</* linescore a="7,7,14,7" b="0,7,7,0" */>}}
{{</* stats */>}}{{</* stat n="312" label="Rushing yards" */>}}{{</* stat n="4" label="Takeaways" */>}}{{</* /stats */>}}
{{</* pullquote by="Name, title" */>}}The quote.{{</* /pullquote */>}}
-->
