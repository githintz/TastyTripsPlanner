# Tasty Trips

A small, static trip planner for GitHub Pages. Create trips, add locations (e.g. Tokyo, Kyoto) and
collect the dishes you want to try: photo, one-line description, vegetarian friendliness,
price range in local and home currency, and the top 3 spots per location. Plan together with
friends: everyone invited to a trip can edit it, heart the dishes they want to try, and see a change
log of who changed what and when.

No build step: plain HTML, CSS and JavaScript modules.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page shell |
| `css/styles.css` | All styling and animations |
| `js/app.js` | Screens, forms, invites, hearts, change log and routing |
| `js/store.js` | Loading/saving data through the sync server |
| `js/images.js` | Dish photos (chosen photo, or Wikipedia as a fallback) |
| `config.json` | Address of the sync server |
| `worker/worker.js` | The sync server (a Cloudflare Worker + D1 database) |

## How sharing works

Trips are stored privately in a Cloudflare D1 database behind the sync server, not in this public
repo. Nobody can see a trip without a code that unlocks it:

- **Owner code** (`ADMIN_CODE`, yours only): sees every trip, can delete trips and manage all invites.
- **Invite links** (`…/#join=<code>`): each one unlocks only the trips picked when it was made.
  Anyone with access to a trip can invite people to it; invites can be revoked at any time.
- A friend who creates a new trip automatically gets a private code for it.

**People**: the person button on a trip lists everyone who has opened it from an invite (and the
owner), with which invite they joined through, since when, and when they were last active. Each
browser gets a random anonymous id so one person isn't listed twice. Revoking an invite removes
the people who joined through it. Trip cards show the group's avatars.

The first time someone opens the site, it asks for their name. Names are shown on hearts and in the
change log. They're self-reported, not verified accounts.

## Setting up the sync server (Cloudflare)

1. **Worker**: [dash.cloudflare.com](https://dash.cloudflare.com) → *Workers & Pages* → *Create* →
   *Hello World* → name `tasty-trips` → *Deploy* → *Edit code* → paste `worker/worker.js` → *Deploy*.
2. **Database**: *Storage & Databases* → *D1 SQL Database* → *Create* → name `tasty-trips`.
   No tables needed; the worker creates them.
3. **Bind it**: Worker → *Settings* → *Bindings* → *Add* → *D1 database* →
   variable name `DB`, database `tasty-trips` → *Deploy*.
4. **Owner code**: Worker → *Settings* → *Variables and Secrets* → *Add* → type *Secret*,
   name `ADMIN_CODE`, value: a long code only you know → *Deploy*.
   Optional: `ALLOWED_ORIGIN` (*Text*) = `https://githintz.github.io`.
5. Put the worker address in `config.json`: `{ "syncUrl": "https://tasty-trips.<you>.workers.dev" }`.
6. Open the site → cloud button → add your owner code → then use the person-plus button on a trip
   to create invite links. Back up all trips any time with *Export data*.

Without a sync server (empty `syncUrl`), the site keeps everything in the browser.

## Interest

Tap the heart on a dish to show you want to try it. The number shows how many people are interested;
the dish page lists who. *Sort → Interest* orders the list by hearts.

## Destinations

**Places & events**: sights, museums, parks or events to visit, each with a map pin (search a
name, paste a Google Maps link or coordinates, then drag the pin), indoor/outdoor, a recommended
visit time, opening hours and closed days (places) or dates and daily hours (events), price, link,
notes and hearts. Filter by type or indoor/outdoor, or switch to a map.

**Day plans**: one shared plan per day. Set travel dates on the trip (optional) and Day 1, Day 2…
match them automatically. In *Edit plan*:

- tap a card in the tray (places, or dishes from the food list) to add it to the next free slot,
  or drag it onto the timeline;
- drag a block to move it, pull its bottom edge to change its length (5-minute steps;
  on phones, press and hold a block first);
- tap a block to type an exact time or remove it.

The plan shows approximate travel times between stops (from distance, not timetables), the hourly
weather for dated days within the next 16 days ([Open-Meteo](https://open-meteo.com)), and warnings
for rain during outdoor stops, closing hours, closed days, event dates and tight connections. On the
day itself it shows what's on now, what's next and when to leave. *Map* shows the stops as numbered
pins (OpenStreetMap). Location search uses OpenStreetMap's Nominatim.

### Smart planning

- **Autofill**: start typing a name when adding a place; picking a suggestion fills in the pin,
  address, photo, description and opening hours (when OpenStreetMap has them), plus a guessed
  indoor/outdoor and visit time based on the type of place.
- **Popular in …**: the best-known sights near each city, ranked by how many Wikipedia language
  editions cover them (Wikidata). Cached in the browser for 30 days.
- **Plan my days**: fills empty days from your hearted (or all) places: grouped by area, spread
  evenly, within your day hours and pace, respecting opening hours, closed days and event dates,
  with an optional lunch (a hearted dish) and outdoor places moved to dry days when there's a forecast.
- **Optimise route**: in the day editor, reorders stops to cut travel. Events and meals keep their
  times; tap a stop to lock any other.
- **Stays**: add your hotel as a *Stay* with check-in and check-out days. Days in between start and
  end there, and its distance counts when optimising.
- **Past trips**: trips with dates split into upcoming and past, with a map of everywhere your day
  plans took you.

Data sources: [Wikidata](https://www.wikidata.org), [OpenStreetMap](https://www.openstreetmap.org)
(Overpass and Nominatim). All free and keyless.

## Map

The **Map** tab shows places and food spots together. Choose *Places*, *Food* or *Both*; under
*Food filters* pick one dish (shows all its spots, numbered by rank), how many spots per dish
(top 1, top 2 or all) and which vegetarian options to show. Food pins are coloured by the dish's
vegetarian status and numbered by rank. The location button shows your live position and follows
you until you drag the map; every pin has *Directions* (opens Google Maps).

Restaurants are stored by name, so the map looks them up on OpenStreetMap within each city (once,
about one per second, then saved for everyone). Any it can't find are listed under *Fix*, where you
can search or paste a Google Maps link. The dish editor has a pin button per restaurant for the same.

## Track changes

Cloud button → **Track changes** lists every add, edit and delete in the trips you can see, grouped by
day, with the person's name, the time and what changed. Each trip keeps its newest 300 changes.

## Data format (one trip)

```jsonc
{
  "id": "japan", "name": "Japan",
  "currency": { "local": "¥", "home": "€", "rate": 0.005701 },   // 1 local = rate home
  "locations": [{ "id": "tokyo", "name": "Tokyo" }],
  "foods": [{
    "id": "omurice", "name": "Omurice",
    "category": "main",            // main | dessert | street | beverage
    "description": "One sentence.",
    "veg": "maybe",                // yes | maybe | no
    "priceMin": 1000, "priceMax": 1800,
    "image": "https://…",          // photo URL; empty = Wikipedia photo
    "wiki": ["Omurice"],           // Wikipedia article(s) used if the photo is missing or fails
    "spots": { "tokyo": [{ "name": "Rengatei", "veg": false }] },  // ranked, up to 3
    "likes": ["Alex", "Maya"]      // who is interested
  }],
  "changes": [{ "at": "2026-11-17T17:41:00Z", "by": "Alex", "kind": "dish", "action": "edited",
                "target": "Omurice", "details": ["Price: ¥1,000 – ¥1,800 → ¥1,200 – ¥1,800"] }]
}
```

A `maybe` dish should have at least one spot with `"veg": true` in every city; the editor warns when it doesn't.
Dish photos come from Wikimedia Commons.
