// Built-in starting points for the article editor. Text in [square brackets] is a prompt to replace.
// Each template sets a label and what the Details panel should ask for; admins can add their own with "Save as template".
window.LR_TEMPLATES = [
  {
    id: 'recap', name: 'Game recap', blurb: 'Final score up top, line score, scoring plays, key stats, a quote.',
    data: { label: 'Recap', game: { teams: [], scores: [0, 0], status: 'Final' } },
    title: '[Winner] [verb] [Loser] in [round or week]',
    summary: '[One sentence: who won, the score, and the reason it matters.]',
    html: `<p>[Lead: open on the moment that decided the game. Who, what, where, and the final score in the first two sentences.]</p>
<p>[Why it matters: what this result means for the standings, the playoff run, or the season.]</p>
<div data-block="linescore"></div>
<h2>How it happened</h2>
<p>[First half: the early scores and the momentum swings.]</p>
<p>[Second half: how the winner pulled away or held on.]</p>
<h2>Scoring summary</h2>
<ul><li><b>Q1</b> [Team] – [Player] [yards]-yard [run/pass] ([kick])</li><li><b>Q2</b> [Team] – [Player] [play]</li></ul>
<div class="stats"><div class="stat"><b>[000]</b><span>[Rushing yards]</span></div><div class="stat"><b>[0]</b><span>[Touchdowns]</span></div><div class="stat"><b>[0]</b><span>[Takeaways]</span></div></div>
<blockquote class="pullquote">[Quote from a coach or player.]<cite>[Name, role]</cite></blockquote>
<h2>Up next</h2>
<p>[Next opponent, date, time and place.]</p>`,
  },
  {
    id: 'preview', name: 'Game preview', blurb: 'Matchup up top, records, keys to the game, players to watch, the pick.',
    data: { label: 'Preview', game: { teams: [], scores: null, status: 'Fri 7:00 PM' } },
    title: '[Team] vs. [Team]: [the storyline]',
    summary: '[Where and when, and the one question this game answers.]',
    html: `<p>[Set the scene: what's on the line, where it's being played, and when.]</p>
<div class="stats"><div class="stat"><b>[0-0]</b><span>[Team A record]</span></div><div class="stat"><b>[0-0]</b><span>[Team B record]</span></div><div class="stat"><b>[Fri 7:00]</b><span>[Kickoff]</span></div></div>
<h2>Keys to the game</h2>
<ol><li><b>[Key one].</b> [Why it matters.]</li><li><b>[Key two].</b> [Why it matters.]</li><li><b>[Key three].</b> [Why it matters.]</li></ol>
<h2>Players to watch</h2>
<p><b>[Player], [Team]</b> – [What he does and what to look for.]</p>
<p><b>[Player], [Team]</b> – [What he does and what to look for.]</p>
<div class="callout"><b>The pick</b><p>[Team] [score]-[score]. [One line on why.]</p></div>`,
  },
  {
    id: 'playoff', name: 'Playoff preview', blurb: 'Round, bracket path, history between the teams, how each got here.',
    data: { label: 'Playoffs', game: { teams: [], scores: null, status: 'Bi-district' } },
    title: '[Round]: [Team] vs. [Team]',
    summary: '[Round, site, kickoff, and what the winner plays for.]',
    html: `<p>[Opening: the round, the stakes, and the site.]</p>
<div class="stats"><div class="stat"><b>[Round]</b><span>[Class / Division]</span></div><div class="stat"><b>[Site]</b><span>[City]</span></div><div class="stat"><b>[Time]</b><span>[Day]</span></div></div>
<h2>How they got here</h2>
<p><b>[Team A]</b> – [Record, district finish, last playoff win.]</p>
<p><b>[Team B]</b> – [Record, district finish, last playoff win.]</p>
<h2>Series history</h2>
<p>[Past meetings and how they went.]</p>
<h2>What to watch</h2>
<ul><li>[Matchup or trend]</li><li>[Matchup or trend]</li></ul>
<div class="callout"><b>Winner advances to</b><p>[Next round, opponent or bracket side, likely date.]</p></div>`,
  },
  {
    id: 'feature', name: 'Feature / profile', blurb: 'A long read about a player, coach or program, with a big photo and a drop cap.',
    data: { label: 'Feature', style: { dropcap: true, headline: 'serif', photo: 'full' } },
    title: '[The person or place, and what makes the story]',
    summary: '[A line that makes someone want to read on.]',
    html: `<p>[Open with a scene: a place, a moment, a detail only someone who was there would know.]</p>
<p>[Pull back: who this is and why we're telling their story now.]</p>
<h2>[Section heading]</h2>
<p>[Background: where they came from, the early years, what shaped them.]</p>
<blockquote class="pullquote">[A quote that captures who they are.]<cite>[Name]</cite></blockquote>
<h2>[Section heading]</h2>
<p>[The turning point or the season that changed things.]</p>
<p>[Now: where things stand.]</p>
<hr>
<p>[Close on an image or a line that stays with the reader.]</p>`,
  },
  {
    id: 'column', name: 'Column / opinion', blurb: 'A byline-forward take with a clear argument.',
    data: { label: 'Column', style: { headline: 'serif' } },
    title: '[The argument, stated plainly]',
    summary: '[The take in one sentence.]',
    html: `<p>[State the take in the first paragraph. Don't make the reader wait.]</p>
<p>[First reason, with the evidence: numbers, results, what you saw.]</p>
<p>[Second reason.]</p>
<h2>[The other side]</h2>
<p>[The best argument against you, and why it doesn't change your mind.]</p>
<p>[Close: what should happen next, or what to watch for.]</p>
<p class="credit-line"><i>[Author] covers [beat] for PINES. This column is the author's opinion.</i></p>`,
  },
  {
    id: 'gallery', name: 'Photo gallery', blurb: 'Mostly pictures: a lead photo, a short intro, a grid, photo credit.',
    data: { label: 'Photos', style: { photo: 'full' } },
    title: 'Photos: [Event]',
    summary: '[Event, place, date.]',
    html: `<p>[Two or three sentences on the event and the result.]</p>
<div data-block="gallery-empty"></div>
<p class="credit-line">[Photos by Photographer.]</p>`,
  },
  {
    id: 'notebook', name: 'Notebook / quick hits', blurb: 'Several short items under bold headers: notes from around the area.',
    data: { label: 'Notebook' },
    title: '[Week or topic] notebook: [the top item]',
    summary: '[The top note in one line, plus how many more.]',
    html: `<p>[One line to set up the week.]</p>
<h3>[Item one]</h3>
<p>[Two or three sentences.]</p>
<h3>[Item two]</h3>
<p>[Two or three sentences.]</p>
<h3>[Item three]</h3>
<p>[Two or three sentences.]</p>
<h3>Numbers of the week</h3>
<div class="stats"><div class="stat"><b>[000]</b><span>[What it counts]</span></div><div class="stat"><b>[00]</b><span>[What it counts]</span></div></div>
<h3>Games to watch</h3>
<ul><li>[Team] at [Team], [day/time]</li><li>[Team] at [Team], [day/time]</li></ul>`,
  },
  {
    id: 'signing', name: 'Signing / commitment', blurb: 'A player commits or signs: school, position, stats, quote.',
    data: { label: 'Recruiting' },
    title: "[Team]'s [Player] commits to [College]",
    summary: '[Player], a [class] [position], picks [College] over [others].',
    html: `<p>[Player], a [height/weight] [position] from [School], committed to [College] on [date].</p>
<div class="stats"><div class="stat"><b>[Position]</b><span>[Class]</span></div><div class="stat"><b>[0,000]</b><span>[Career yards or tackles]</span></div><div class="stat"><b>[College]</b><span>[Division / conference]</span></div></div>
<p>[His high school career: the numbers and the moments.]</p>
<p>[Other offers, and why he chose this school.]</p>
<blockquote class="pullquote">[Quote from the player or his coach.]<cite>[Name]</cite></blockquote>`,
  },
  {
    id: 'announcement', name: 'Coaching change / announcement', blurb: 'News first: who, what, when, then background and reaction.',
    data: { label: 'News' },
    title: '[School] names [Name] [role]',
    summary: '[The news in one line.]',
    html: `<p>[The news: who, what, and when it takes effect.]</p>
<p>[Where they come from and their record.]</p>
<h2>Background</h2>
<p>[What led to the change.]</p>
<blockquote class="pullquote">[Statement or quote.]<cite>[Name, role]</cite></blockquote>
<div class="callout"><b>Record at a glance</b><p>[Years, wins-losses, playoff appearances, titles.]</p></div>`,
  },
  {
    id: 'season', name: 'Season preview', blurb: 'Returning starters, schedule, district outlook and players to know.',
    data: { label: 'Season preview', style: { width: 'wide' } },
    title: '[Year] [Team] preview: [the outlook]',
    summary: "[Last season's record and the biggest question this year.]",
    html: `<p>[Last season in two sentences, and what's different now.]</p>
<div class="stats"><div class="stat"><b>[0-0]</b><span>[Last season]</span></div><div class="stat"><b>[0]</b><span>[Returning starters]</span></div><div class="stat"><b>[District]</b><span>[District]</span></div></div>
<h2>Offense</h2>
<p>[Scheme, returning players, question marks.]</p>
<h2>Defense</h2>
<p>[Scheme, returning players, question marks.]</p>
<h2>Players to know</h2>
<div class="table-wrap"><table><thead><tr><th>Player</th><th>Pos.</th><th>Class</th><th>Note</th></tr></thead><tbody><tr><td>[Name]</td><td>[QB]</td><td>[Sr.]</td><td>[What to know]</td></tr><tr><td>[Name]</td><td>[RB]</td><td>[Jr.]</td><td>[What to know]</td></tr></tbody></table></div>
<h2>Schedule</h2>
<ul><li>[Date] – [Opponent]</li><li>[Date] – [Opponent]</li></ul>
<div class="callout"><b>The outlook</b><p>[Where this team finishes, and why.]</p></div>`,
  },
  {
    id: 'blank', name: 'Blank', blurb: 'An empty page.',
    data: {}, title: '', summary: '', html: '<p></p>',
  },
];
