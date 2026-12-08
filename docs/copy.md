# Copy: the house style

How the app's words should read. Use it for every new string, and for any string you touch.

## The voice

- **Short, plain and specific.** Say the thing, then stop. Sentence case everywhere: "Game history", not "Game History".
- **Sam is the only voice with personality.** Coach speech (Sam's bubbles, lesson text, the characters' chat) can be warm and can celebrate. Interface text stays neutral and short: titles, subtitles, buttons, labels, chips and meta lines.
- **One idea per subtitle.** If a subtitle needs a comma list, it's too long. "Where you win and lose", not "Phase, openings, colour, time of day, speed".
- **Say what's there, not what isn't.** No "No reviews due" in a plan, no "Try it" under a button, no "Tap to use" on a tile, no "Tap to see your week" on a row with a chevron. Leave the space empty instead.

## Punctuation

| Mark | Rule | Yes | No |
| --- | --- | --- | --- |
| `!` | Only in Sam's celebrations and the big win moments, at most one per message and one per screen. Never in interface text or in explanations. | "Champion!" · "Great move! It was the only good move here." | "Try again!" · "Take it!" as a lesson prompt |
| `—` | Never in titles, subtitles, buttons or labels: use a full stop, a colon or "·". In Sam's speech, at most one per message. | "Felted pieces on a soft board. The quietest option." | "Felted pieces on a soft board — the quietest, most muted option." |
| `’ “ ”` | Curly apostrophes and quotes, everywhere a person reads them. | Don’t · “Like my phone” | Don't · "Like my phone" |
| `…` | The single character, never three dots. | Loading… · …Nxe4 | Loading... |
| `·` | Separates parts of a meta line. | Rating 800 · Best 800 | Rating 800 - Best 800 |
| `›` | Navigation paths in text. | Settings › Coach feedback | Settings → Coach feedback |
| `→` | Not in text. Arrows are icons (an `ArrowRight`), or a rating change drawn as one. | | "Import them in More → chess.com import" |
| ` \| ` | Time controls take thin spaces (U+2009) around the bar, as on chess.com. | 3 \| 2 · 15 \| 10 | 3\|2 |
| Wrapping | A line that can wrap never starts with “·” or “—”: a no-break space (U+00A0) goes before the mark. A range stays whole: a word joiner (U+2060) goes after its dash. (/ marks the line break.) | Win every game · / Win the final · 100–300 players | Win every game / · Win the final · 100– / 300 players |

Spelling is British: centre, colour, practise (verb), analysed. Names keep their own spelling: opening and trap names stay exactly as chess.com writes them (King's Gambit), because imported games are matched and grouped by them.

## Numbers and small samples

- **No percentages or "most often" from small samples:** fewer than 5 analysed games, or fewer than 20 puzzles. Use counts instead: "Seen in 1 game", not "1 of 1 game (100%)". From 5 games on: "In 3 of 8 games · mostly in the opening".
- Accuracy has one decimal and no % sign: 58.0.
- Bold the number the line is about: "**0 of 4** days this week", "**500** on the journey", "**Rating 800** · Best 800".
- A count and its noun agree: 1 game, 2 games (`plural()`).

## Patterns

| Where | Pattern | Example |
| --- | --- | --- |
| A row's subtitle | One short phrase, no full stop | Every game, with its review |
| A meta line | Facts joined by "·" | Rating 800 · Best 800 |
| A locked item | What unlocks it, the number bold | **500** on the journey |
| A tile under a title | One small line: a date, a rating or progress | 7 Dec · Rated 200 · 1/25 |
| An empty state | An icon in a soft circle, one small line saying what will show up, at most one action (`EmptyState`) | Cups you play show up here. |
| Sam, early data | Says it's early, no shares | From your first games, the mistake that shows up is **spotting threats**. A few more games and this gets sharper. |
| A lesson prompt | An instruction with a full stop | Find the knight fork. |
| A lesson success | May celebrate, once | Checkmate! The ladder works on any edge of the board. |

## Before you add a string

1. Is it interface text or Sam? Interface: no `!`, no `—`, no jokes.
2. Could it be shorter? Cut the words that restate the title or the obvious action.
3. Does it say what's there? If it would say "none" or "no …", show nothing instead.
4. Are the marks right? Curly quotes, "…", "·", "›".
5. Is the number honest? Under 5 games or 20 puzzles, use counts, not shares.
