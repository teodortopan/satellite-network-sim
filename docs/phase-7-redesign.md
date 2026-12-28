# Phase 7, unit 2: the redesigned page

The page is for someone who has never seen the project. It shows one thing at a time and says
**why** it is so. The owner approved a clickable mockup of the landing page and of two tours
on 2026-12-27; this file is what was approved, written down, and the three other tours in the
same manner. The owner approved all the words on 2026-12-28. It replaces sections 4 and 5 of
[phase-6-playground.md](phase-6-playground.md) (the page's layout and its colours) where the
two differ. The engine, the data check and the engine check stay as they are.

## 1. The pages

| Address | What it is |
|---|---|
| (none), `#explore` | The landing page |
| `#why` | Tour: why does a message take this path? |
| `#broken-satellite` | Tour: what happens when a satellite breaks? |
| `#changing-path` | Tour: why does the path keep changing? |
| `#one-network` | Tour: how do 8,395 satellites form one network? |
| `#many-failures` | Tour: what if many satellites fail? |
| `#failure`, `#route`, `#constellation`, `#resilience` | The full data of the last four tours: the pages of Phases 5 and 6 |

A link of Phase 6 with two places in it (`#explore?from=...&to=...`) still opens that route.

Nothing measured is removed. What the first screen no longer shows is one or two steps away:
the **data drawer** ("Show me the data", on every tour, and on the landing page), and from
there the full pages. Their charts, tables and settings are those of Phases 5 and 6, still
compared with the engine's files by the browser tests.

### The landing page

- The globe fills the right of the window (on a phone: the top), with one path on it.
- One sentence is both the answer and the form: "A message from **New York** to **London**
  takes 21 ms through 5 satellites." The two names are fields: click one, type, choose a
  place. Choosing starts the run; there is no other button to find. A click on the globe
  offers that place as the start or the end.
- Under it, the **trip bar**: the parts of the trip (up, satellite to satellite, down) with
  their travel times, as wide as the time they take.
- One main button, "Why this path?", and "Pause".
- Below the first screen: the five tours, each a question, and where the data comes from.
- While the browser works out a route, the sentence's line says so, and the path shown before
  stays until the new one's first seconds are known.

### A tour

- A tour is a few steps. Each step is a question, two to four sentences that answer it, and
  one picture: the globe turned and zoomed to what the words are about, that part in the
  accent colour.
- "Back", "Next", a bar of the steps, and the left and right arrow keys. Every step has its
  own place in the tour, not in the address.
- The clock shows only the seconds a step needs, in slow motion where things happen in
  thousandths of a second.
- "Show me the data" opens the drawer: the numbers behind the tour as a table, the settings,
  what was assumed, and a link to the full page.
- The last step leads to the next tour.

### Definitions

A word a newcomer may not know has a dotted line under it. A click, a tap or the Enter key
shows its meaning in one or two sentences. All of them are in
`dashboard/src/ui/definitions.ts`:

| Word | Meaning on the page |
|---|---|
| ms | A thousandth of a second. A blink of an eye takes about 150 of them. |
| laser link | A beam of light between two satellites that carries messages, with no cable. |
| ground station | A site with large dishes that connects the satellites to the internet's cables. |
| exit point | The place where a customer's messages join the rest of the internet. Each customer has one, usually the nearest. |
| cable | A glass thread that carries light, on land or on the sea bed. Most of the internet runs through these. |
| control centre | Computers on the ground that choose the path of every message in the network. |
| spare path | A second way to the same place, worked out before anything goes wrong. |
| group | Satellites that fly at the same height with the same tilt. |

### Colour, type and motion

- Black, white and greys, and **one accent colour**, magenta `#ff5cd6`, for what the words
  are about right now: the active path, or its active part. This changes Phase 6's rule of
  greys only. A failure is a white cross with its name beside it, so no meaning depends on the
  accent alone: the active path is also the thickest line. A browser test fails on any other
  hue.
- One typeface, B612, made for cockpit displays; the page serves it itself.
- White dots travel along the path at speeds in true proportion: slower in a cable. With
  "reduce motion" set on the visitor's device nothing moves by itself.
- A cable is drawn on the ground and hatched in the trip bar.

## 2. Where the numbers come from

The rule of Phases 5 and 6 stays: a number on the page comes from the engine. New in this
phase, because the page now talks about the parts of a trip:

- The routing program writes the length and time of each part of every path (`--legs-out`):
  up, laser links, down, cable to the exit point, cable from there; the height of the first
  and last satellite; and the straight line between the two places, with the time of light and
  of a cable along it. The parts add up to the path's travel time, and the program checks it.
- The page adds two of these parts where it shows them as one (the cable to the exit point and
  the cable from there), and forms the share of a trip spent in the cable. It works out nothing
  else about a trip.
- For two places the visitor chooses, the browser runs the program twice: from dish to dish
  through space (the best case), and as a customer's message really goes (the realistic model:
  down to a ground station, by cable to the exit point, by cable to the destination). The exit
  point is, of those Starlink uses for the country of the place, the nearest. A place in a country
  without any is told so, and the tour leaves out the steps about it.
- The trips to London and back and from Reykjavik to London are worked out in advance, for
  the first visit.

What is assumed is said in the drawer: no public list has the real cable routes, so a cable's
time is that of light over the shortest line on the ground times 1.98 (1.47 for the glass,
1.35 for the bends); no public list has ground stations outside the United States, so they are
placed at the exit points, and Iceland, which has none, has no ground station. It says too that a
customer's dish follows the highest satellite in its sky, so a customer's path can take a long way
round for some seconds: from Reykjavik it comes down in London, Madrid, Stockholm, Dakar or
Fortaleza within the same ten minutes.

## 3. The words of the tours

Numbers in braces are filled in from the run. The words are fixed; a step whose number would
make them untrue for some pair of places has a second wording, given here in italics. The words
are checked for the terms of the simulator, for undefined words and for length (70 words a step
at most) by `dashboard/src/tours/words.test.ts`.

### 3.1 Why does a message take this path? (`#why`)

The pair is the one on the landing page (`A` to `B`), at the second the landing page showed.

1. **Why does it go up first?** A dish in {A} can only talk to the sky. It picks a satellite
   well above the horizon, clear of buildings and hills. This one is {km} km away. Satellites
   fly low, so getting there takes just {ms} ms.
2. **Why so many satellites?** The Earth is round, and one satellite sees only a small part of
   it. This one can't see {B}, so it passes the message on by laser, {n} times. In this
   simulation each satellite has lasers to three others at most, so the path can't be straight.
   *With two satellites:* **Why two satellites?** *With one satellite:* **Why only one satellite?** It is high enough to see both places at
   once, so it can hand the message straight down.
3. **Why does it come down there?** {B} can see this satellite well above the horizon, so no
   more hops are needed. The message drops {km} km to a dish there. The whole trip took {ms} ms.
4. **Is {ms} ms fast?** Nothing beats light in a straight line, and this path comes close. A
   cable is slower for two reasons: light is a third slower inside glass, and cables bend
   around coasts and mountains. *Bars:* light, straight; this path; cable only. *When the path is
   more than 1.35 times as long as light's:* Nothing beats light in a straight line, and this
   path has to bend. A cable is slower still, for two reasons: (the same two). *When the path
   is slower than the cable (places close together):* For places this close it is not: the way
   up and down is longer than the way across. Far apart, space wins, because light is a third
   slower inside glass and cables bend around coasts and mountains. *The same, for places more
   than 2,500 km apart:* Not this time. This path has to bend so much that a cable would be
   quicker, although light is a third slower inside glass and cables bend around coasts and
   mountains.
5. **Does every message go this way?** No. That path needs a dish at both ends, and a website
   has none: it is on the ordinary internet. So a home customer's message comes back down to a
   ground station, and joins the cables there. *When it goes up and down through one satellite:*
   "comes straight back down, to a ground station". *While the browser still works that trip out,
   or where a customer cannot be connected, this is the last step about the pair:* A home
   customer's message comes back down to a ground station instead. (Your browser is still working
   this part out, or the reason.)
6. **Why a cable from there?** A customer joins the internet at one fixed exit point. For {A},
   that is {exit}. From there on it is ordinary cable: {km} km, and {percent}% of the time.
   That is why it takes {ms} ms, not {ms}. *When it is the quicker one:* Between these two places
   that is even quicker: {ms} ms, not {ms}. *When the exit point is where the message is going:*
   **Where does it join the internet?** A customer joins the internet at one fixed exit point.
   For {A}, that is {exit}, which is where this message is going, so it hardly needs a cable. It
   takes {ms} ms in all.
7. **So when do the lasers matter?** When no ground station is near. Iceland has none in this
   simulation, so a message from Reykjavik crosses {n} laser links, {km} km, to reach the
   station in London. If one of those satellites breaks, there is trouble. *Next tour:* the
   broken satellite.

*When there is no path at any second of the run, the tour is one step:* **Why is there no
path?** No satellites joined {A} and {B} at any moment of these minutes. Go back and choose two
other places.

### 3.2 What happens when a satellite breaks? (`#broken-satellite`)

Reykjavik to Vladivostok, a customer's message, the satellite over the path's end breaks.

1. **Why does this message need two satellites?** Iceland has no ground station in this
   simulation. So the first satellite passes the message by laser to a second, which can see
   the station in London. From there a cable takes it to Vladivostok, and that is most of the
   time.
2. **Why is everything lost at first?** The second satellite breaks. News takes time to travel,
   so the first one does not know yet. It keeps sending to a satellite that is no longer there.
3. **Who notices first?** Only its neighbours can: their lasers to it have gone silent. After a
   tenth of a second they call it broken. Now something has to choose a new path, and there are
   three ways to do that.
4. **Way 1: ask the control centre.** One control centre chooses every path, in rounds 15
   seconds apart. It heard the news almost at once, but had to wait {s} seconds for its next
   round.
5. **Way 2: use a spare path.** Every satellite already holds a spare path, so the first one
   switches as soon as it notices. This path comes down in {place}. It is longer in space and
   on the ground, so messages take {ms} ms instead of {ms}.
6. **Way 3: tell everyone.** Each satellite passes the news to its neighbours, then works out
   new paths alone. The news, shown as white dots, needs a quarter of a second to cross the
   whole network. Until it arrives, satellites disagree.
7. **Why did the spare path lose the least?** It waited for nobody. Seconds of lost messages in
   this one run: *bars, one per way.*

### 3.3 Why does the path keep changing? (`#changing-path`)

New York to London, dish to dish, the four rules of Phase 3 over the same {hours}.

1. **Why can't the path stay the same?** The satellites never stand still: each one circles the
   Earth in about an hour and a half. The one above New York now is out of reach a few minutes
   later, and the path has to move to another.
2. **Who decides when to change?** The control centre works the paths out again every 15
   seconds. Each time it can keep the old path or take a new one, so it needs a rule. Here are
   four, over the same {hours}.
3. **Rule 1: always the fastest.** It changed the path {n} times by choice, and still the path
   was cut {n} times. The fastest path likes satellites low in the sky, far along the way, and
   those are the first to drop out of reach.
4. **Rules 2 and 3: change less often.** Keep a path until it breaks: {n} changes. Or change
   only to save more than 2 ms: {n}. That is calmer for the traffic, but the path is still cut
   about as often, because nobody looks ahead.
5. **Rule 4: choose satellites that will stay.** It picks the satellites that remain in reach
   the longest. The path was cut only {n} times. The price is a detour: usually {ms} ms instead
   of {ms}.
6. **Which rule is best?** The one that looks ahead loses far fewer messages; the others are
   faster while they work. The first page does a bit of both: the fastest path, but
   only over links that last until the next round. *Bars: time without a connection, per rule.*

### 3.4 How do 8,395 satellites form one network? (`#one-network`)

1. **Why do they fly so low?** These satellites are {km} to {km} km up, so a message gets there
   in under two thousandths of a second. Older internet satellites sit 36,000 km up: a quarter
   of a second there and back. But a low satellite sees only a small part of the Earth. So it
   takes {n}.
2. **Why do they fly in rings?** Satellites in the same orbit follow each other like beads on a
   ring. This ring has {n}. When one drops out of sight, the next one comes up. The Earth turns
   underneath, so many rings are needed, side by side.
3. **Why are the rings tilted?** A ring tilted 53° passes between 53° north and 53° south,
   where most people live. There are {n} groups with different tilts. The coloured ring
   belongs to the one at 97°, which also passes over the poles.
4. **How are they joined?** By lasers. In this simulation each satellite aims at the one ahead,
   the one behind, and one beside it in the next ring.
5. **Would more lasers help?** They would give more ways round and shorter paths, but every
   laser is heavy and has to be aimed. The real layout is not public, so the simulator can use
   three. Laser links in the whole network: *bars, laser links with 3, 4 and 6 lasers each.*
6. **So is it one network?** Not by lasers alone. A laser here only joins satellites of the same
   group, because the groups drift apart. That leaves {n} networks in space, the largest with
   {n} satellites. The ground joins them: the squares are ground stations, and cables run
   between them.

### 3.5 What if many satellites fail? (`#many-failures`)

New York to London, dish to dish, at one instant: the control centre has already planned again.

1. **Can it lose 1 satellite in 100?** Easily. The crosses are {n} satellites that stopped,
   picked at random. The control centre has already chosen new paths, and New York to London
   still takes {ms} ms.
2. **And 1 in 10?** That is {n} satellites. In all {runs} runs like this one, every pair of cities
   could still talk.
3. **Why does it hardly matter?** Because there are so many ways round. When one satellite is
   gone, another is close by, and the detour is short. The grey lines are the laser links that
   still work.
4. **What about 3 in 10?** Now {n} are gone, and holes open. {percent}% of the connections still
   work, and the usual one is about {ms} ms slower.
5. **What if someone picks the targets?** The same number, but the busiest satellites first, the
   ones most paths go through. Now only {percent}% of the connections are left, and the
   usual one is {ms} ms slower.
6. **So what does it depend on?** Less on how many fail than on which. Connections left after losing
   3 in 10: *bars, lasers at random, satellites at random, the busiest satellites.*

## 4. Tests

- **`e2e/plain.spec.ts`, rewritten.** At 1440x900 and 390x844: the globe and the sentence are
  on the first screen, at most 60 words and 6 controls are visible before the visitor acts, and
  nothing is cut off sideways. In every tour, every dotted word opens its definition, and the
  whole tour can be walked with the keyboard.
- **Words.** A unit test fails on a dotted word without a definition, on a definition no page
  uses, and on a term of the simulator (planner, flooding, gateway, PoP, shell, black hole) in a
  tour's words, and holds the words to the numbers they are given.
- **Numbers.** `e2e/tours.spec.ts` compares the tours' numbers with the engine's files and
  `e2e/home.spec.ts` the landing page's, as the pages of Phases 5 and 6 are; the trip bar's parts
  add up to the travel time in the words. What the fixed words say of the saved runs (two
  satellites and a station in London, each group one piece) is checked too.
- **Colour.** Any pixel with a hue other than the accent's fails, on every page; the full data
  pages stay grey.
- **Standing still.** Paused, the globe is not drawn on any page (as in unit 1).
