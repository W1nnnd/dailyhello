# DailyHello design system (binding for all UI)

Source: a design system the user supplied on 2026-11-26, an analysis of Notion's public design language, with the instruction "Use the design system above for all UI you generate". Below are its tokens and app-relevant components, plus the adaptations the controller ruled. **Never use the Notion name, logo, wordmark, illustrations, sticky-note dots or mesh wires.** The product is DailyHello. We take the visual language only.

## Adaptations (controller rulings)

1. **Font.** Inter, served by the app itself (`@fontsource-variable/inter`, imported in `frontend/src/main.tsx`; no request goes to a font service), then the device's own fonts: `-apple-system, system-ui, 'Segoe UI', Helvetica`, then the device's Chinese fonts (PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC), then `sans-serif`. The stack is `--font-sans` in `frontend/src/styles/tokens.css`. No Chinese web font is downloaded: a file is several MB. The source's font, Notion Sans, is proprietary and not available, and the source lists Inter as its own fallback.
2. **App, not marketing.** Use the tokens and these components: buttons, cards, inputs, tabs, badges, tables, navigation. Do not build the navy hero band, pricing tiers, logo wall, workspace mockup or footer. This is an app.
3. **Two densities, one language.**
   - **Staff** (`.staff`) uses the source scale as is: body-md 16px for reading, body-sm 14px for dense tables, 44px inputs and 40–44px buttons.
   - **Senior** (`.senior`) keeps the same colours, radii and shapes, scaled up for older users: body at least 20px, headings from heading-3/heading-2, every button and tap target at least 56px tall, inputs at least 56px, and at most three primary choices per screen.
   - Family, volunteer and donor pages use the staff scale with a single-column, phone-first layout. Volunteers are on a phone.
4. **Colour roles.**
   - `primary` (#5645d4) is the one dominant action per screen only: "I'm OK", "Order lunch", "Save version"-type buttons.
   - `link-blue` (#0075de) is for inline links only.
   - Ink and charcoal are for text. Purple is never body text and never a large background.
5. **Status colours for care states.** Use pastel tints with deep text, for both badges and board rows.
   - Checked in / done / delivered: `card-tint-mint` #d9f3e1 background, text `brand-green` #1aae39. Darken the text to about #157a2c if contrast on mint is under 4.5:1.
   - Waiting / to sign / open: `card-tint-sky` #dcecfa background, text `link-blue-pressed` #005bab.
   - Family alerted / near expiry / late: `card-tint-peach` #ffe8d4 background, text `brand-orange-deep` #793400.
   - Centre alerted / overdue / failed / expired: `card-tint-rose` #fde0ec background, text `semantic-error` #e03131. Darken it if contrast is under 4.5:1.
   - Away / cancelled / closed: `card-tint-gray` #f0eeec background, text `slate` #5d5b54.
   - The single most urgent thing on a screen, a centre-alerted senior, can use `card-tint-yellow-bold` #f9e79f as a banner.
6. **Shapes.** Buttons and inputs use 8px corners (`rounded.md`), never pills. Cards use 12px (`rounded.lg`). Pills (`rounded.full`) are for status badges and pill tabs only.
7. **Accessibility overrides the source.** Wherever the source conflicts with WCAG AA contrast or the senior sizes, the accessible value wins.
   - Focus ring: 2px `primary`, plus offset.
   - Never signal state by colour alone. Always pair it with a word and an icon.

## Two languages

The app reads in English and Simplified Chinese. Neither has its own layout: the sizes, tokens and components in this file apply to both.

- **Type sizes.** The same in both languages. Chinese is not set larger or smaller (see "Age-friendly design", "Type scale").
- **Spaces.** `tidyChinese` (`frontend/src/i18n/index.tsx`) settles them after a sentence is filled in: none between Chinese and Chinese; one between Chinese and a Latin letter or a digit; none inside a date (`2026年12月1日`, `11月26日至12月3日`). The server's `tidy_chinese` is the same rule.
- **Line breaks.** Chinese text uses `word-break: keep-all`, and the `Words` component (`frontend/src/components/Keep.tsx`) puts a break between words, so a line is cut between words and never inside one. A particle stays with the word it belongs to, and a date stays on one line.
- **Nothing left in English.** On a Chinese page every word is Chinese except names (people, hawker centres) and what a person typed.
- **Fonts.** The device's own Chinese fonts, as in adaptation 1.

## Tokens (from the source)

**Colours.**
- Primary: primary #5645d4, primary-pressed #4534b3, primary-deep #3a2a99, on-primary #ffffff.
- Links: link-blue #0075de, link-blue-pressed #005bab.
- Brand: brand-orange #dd5b00, brand-orange-deep #793400, brand-pink #ff64c8, brand-purple-800 #391c57, brand-teal #2a9d99, brand-green #1aae39, brand-yellow #f5d75e.
- Tints:

  | tint | hex |
  |---|---|
  | peach | #ffe8d4 |
  | rose | #fde0ec |
  | mint | #d9f3e1 |
  | lavender | #e6e0f5 |
  | sky | #dcecfa |
  | yellow | #fef7d6 |
  | yellow-bold | #f9e79f |
  | cream | #f8f5e8 |
  | gray | #f0eeec |

- Surfaces: canvas #ffffff, surface #f6f5f4, surface-soft #fafaf9, hairline #e5e3df, hairline-soft #ede9e4, hairline-strong #c8c4be.
- Text: ink #1a1a1a, charcoal #37352f, slate #5d5b54, steel #787671, stone #a4a097, muted #bbb8b1.
- Semantic: success #1aae39, warning #dd5b00, error #e03131.

**Type.** All weights are 600 for headings, 500 for buttons and emphasis, 400 for body.

| token | size / line-height | letter-spacing |
|---|---|---|
| heading-1 | 48 / 1.15 | -0.5px |
| heading-2 | 36 / 1.20 | -0.5px |
| heading-3 | 28 / 1.25 | |
| heading-4 | 22 / 1.30 | |
| heading-5 | 18 / 1.40 | |
| subtitle | 18 / 1.50 | |
| body-md | 16 / 1.55 | |
| body-sm | 14 / 1.50 | |
| caption | 13 / 1.40 | |
| caption-bold | 13, 600 | |
| micro | 12, 500 | |
| button-md | 14, 500 | |

**Radii.** xs 4, sm 6, md 8 (buttons, inputs), lg 12 (cards), xl 16, xxl 20, full 9999 (badges and pill tabs only).

**Spacing (4px base).** xxs 4, xs 8, sm 12, md 16, lg 20, xl 24, xxl 32, xxxl 40, section-sm 48, section 64.

**Elevation.**
- Flat: hairline border, no shadow. This is the default for cards and rows.
- Level 1: `rgba(15,15,15,.04) 0 1px 2px`.
- Level 2: `rgba(15,15,15,.08) 0 4px 12px`.
- Modal: `rgba(15,15,15,.16) 0 16px 48px -8px`.

## Components (from the source; the app-relevant subset)

**Buttons.**
- `button-primary`: background primary, white text, button-md, padding 10px 18px, radius 8. Pressed: primary-pressed. Disabled: background hairline, text muted.
- `button-secondary`: transparent, text ink, 1px hairline-strong border, same padding and radius.
- `button-ghost`: transparent, text ink, padding 8px 12px, radius 6.
- `button-link`: text link-blue, body-sm-medium.
- `button-dark`: black background, white text. Use it sparingly.

**Cards.**
- `card-base`: canvas, radius 12, padding 24, 1px hairline.
- `card-feature`: same, padding 32.
- Tinted cards: tint background, text charcoal, radius 12, padding 32. Use these for grouped status panels, not decoration.

**Inputs.**
- `text-input`: canvas, text ink, 1px hairline-strong border, radius 8, padding 12px 16px, height 44. Senior scale: 56.
- Focused: 2px primary border.
- `search-pill`: surface background, text steel, height 44, 1px hairline.

**Tabs.**
- `pill-tab`: text steel, 1px hairline border, padding 8px 16px, radius full.
- `pill-tab-active`: background black, text white.
- `segmented-tab`: text steel, 2px bottom border on the active tab, in ink.

**Badges.**
- `badge-tag-*`: tint background, deep text, caption-bold, radius 6, padding 2px 8px. Use these for status chips.
- `badge-purple`: primary background, white text, radius full. Use it for "New" or counts only.

**Tables.**
- `comparison-table`: canvas, text ink, body-sm, radius 8, 1px hairline.
- Rows: padding 16px 20px, 1px bottom border hairline-soft.

**Navigation.**
- Top bar: white, about 64px tall, 1px bottom hairline.
- Left: the DailyHello wordmark, with role nav as text links in body-sm-medium.
- Right: the user's name and "Sign out" as a ghost button.
- Below 1024px the nav collapses (the staff bar folds under 64rem: see "The bars and the signed-out pages" under "Warmth and pictures").

**Motion.** 150–200ms ease. Respect `prefers-reduced-motion`.

## Visual self-check (binding gate; user instruction of 2026-11-26)

The user requires that every adjusted page gets a visual self-check before it is called done: no visual errors in spacing, corner radii or buttons, and everything visually aligned and visually centred. A UI task is not DONE until this gate has been run on every page and state the task touched and its evidence is in the report.

**How to run it**

1. Shoot every page and state you touched at 1440, 768 and 390 wide, with real seeded data: `node /Users/fengfeng/.claude/skills/design-taste-frontend/scripts/inspect.mjs --app "<url>" --out <dir>`. Pages behind sign-in open with the dev-only `?devtoken=<access_token>` query (see `frontend/src/main.tsx`); get a token from `POST http://localhost:8100/api/auth/login`.
2. Open every screenshot and look at it. A defect that shows in a screenshot is real, whatever the code says.
3. Answer the checklist below in writing, per page. Fix every defect, shoot again, look again. Three rounds at most.

**Checklist**

A. Spacing
- Every margin, padding and gap is a spacing token on the 4px grid. No ad-hoc values.
- The same relationship has the same gap everywhere: label to input, card to card, section to section, title to content.
- Padding inside a card is equal on all four sides unless there is a stated reason.
- No doubled gaps where a margin stacks on a padding.

B. Corner radii
- Only token radii: 8px buttons and inputs, 12px cards, 6px chips, full for badges and pill tabs.
- Nested corners agree: an inner corner is never rounder than its outer one (inner = outer − padding, or square).
- Elements in one group share one radius.

C. Buttons
- Buttons in one row have one height. Labels are vertically centred. An icon and its label sit on one centre line with an 8px gap.
- One primary button per screen. Default, pressed, focus-visible and disabled states all exist.
- Tap targets: at least 40px on staff pages, at least 56px on senior pages.
- No wrapped or truncated labels.

D. Alignment
- One left edge and one right edge per page: header content, title, cards and tables start on the same x and end on the same x.
- Text baselines line up across a row (label and value, table cells, a badge beside text).
- Numbers are right-aligned with tabular figures; text is left-aligned.
- In a form, labels align with their inputs, and inputs in one column share one width.

E. Centring
- Anything meant to be centred is optically centred: text in buttons and badges, icons in their boxes, the sign-in card in the viewport, empty states in their panels.
- Measure it: left and right inner space differ by at most 1px; top and bottom by at most 1px once the font's metrics are allowed for. Fix with line-height and padding, not magic offsets.

F. Integrity at each width
- No horizontal scroll, no clipped or overlapping text, nothing touching the viewport edge (gutter at least 16px), focus ring visible.

**Evidence in the report**

- Screenshot paths for every page × width.
- The checklist answered per page.
- Each defect found and fixed, with before and after.
- Any exception left, with its reason.

The task reviewer opens the screenshots and checks this evidence. After Task 13 the controller runs the same gate once more over every role's pages in a real browser, with measurements, before Tasks 14–16.

## Age-friendly design (binding; user instruction of 2026-11-27)

The user requires age-friendly (适老化) UI/UX across the whole product, with type a little larger than conventional. DailyHello is used by seniors, and many family members and volunteers are older too. This section **replaces the type sizes and control heights given earlier in this file**. Colours, radii, spacing tokens and component shapes are unchanged.

Basis, to cite with care: MIIT's 2021 guidelines for age-friendly websites and apps (main text of at least 18 in the large-type version of a mobile web page; line spacing at least 1.3 times), the 60×60 target size for main controls in an elder version and 44×44 elsewhere as restated in WeChat's elder-care design guide, and WCAG AA contrast of 4.5:1.

### Type scale

Font sizes are tokens in `rem` (root 100% = 16px), so a senior's own browser text-size setting scales the whole app. Never set a font size in px.

**Standard scale** (sign-in in email mode, register, family, volunteer, donor, staff):

| Role | Was | Now |
|---|---|---|
| Body, reading text | 16px | 18px (1.125rem), line-height 1.55 |
| Dense text: tables, secondary lines | 14px | 16px (1rem), line-height 1.5 |
| Labels and captions | 13px | 15px (0.9375rem) |
| Smallest text allowed (timestamps, legal) | 12px | 14px (0.875rem); nothing smaller anywhere |
| Button text | 14px | 16px (1rem), weight 500 |
| heading-5 / heading-4 / heading-3 / heading-2 | 18 / 22 / 28 / 36 | 20 / 24 / 28 / 36 |

**Large scale** (every senior page, and sign-in in senior mode):

| Role | Was | Now |
|---|---|---|
| Body | 22px | 24px (1.5rem), line-height 1.5 |
| Secondary text, the smallest allowed on a senior page | 20px | 22px (1.375rem) |
| Button text | 22px | 24px, weight 600 |
| Text typed into inputs | 28px | 28px |
| Step heading / page title | 28 / 36 | 28 / 36; never smaller than the body |

### Controls and targets

| Element | Standard scale | Large scale |
|---|---|---|
| Inputs, selects, main buttons | 48px tall (was 44) | 60px tall (was 56) |
| Compact buttons inside table rows | 44px (was 40) | not used |
| Table and list rows | at least 60px (was 56) | pick-rows at least 80px (was 72) |
| Any tap target | at least 44×44 | at least 60×60 |

Space between two tap targets is at least 8px.

### Rules

1. Text contrast is at least 4.5:1 everywhere, and at least 7:1 for body text on senior pages. On senior pages do not use `steel`, `stone` or `muted` for text that carries information; use `ink`, `charcoal` or `slate`.
2. No font weight under 400. No all-caps text. Line height at least 1.5 for body and never under 1.3.
3. Every icon that means something has a word beside it. Colour is never the only signal.
4. Nothing important disappears on a timer: confirmations and errors stay until the person moves on or dismisses them. No timed forms.
5. No action needs a gesture (swipe, long-press, drag). Every step has a visible "Back" in the same place.
6. One primary action per screen, always in the same position within a flow. A destructive or irreversible action asks first, in plain words.
7. Labels sit above their inputs and stay visible; placeholders are never the only label. Errors say what happened and what to do next.
8. The layout holds when the browser's default font size is 20px (root 125%) and at 200% zoom: no clipped or overlapping text and no horizontal scroll.

### Visual self-check addition: G. Age-friendly

- Measure the computed font size of every text element: none under 14px on standard pages, none under 22px on senior pages.
- Measure every control: heights and tap targets meet the table above.
- Shoot each page once more with the root font size at 125% (`document.documentElement.style.fontSize = "125%"` or the browser setting) at 390 and 1440: nothing clipped, nothing overlapping, no horizontal scroll.

## Warmth and pictures (binding; user instruction of 2026-11-28)

The user looked at the finished app and said it was too plain and too white, had no pictures, did not make what matters stand out, and that the sign-in page and the brand left no memory. This section adds warmth, pictures and an order of importance **inside** the system above: no new palette, no new typeface, no smaller type. It is read together with the art direction of the plan that produced it (the idea, who does which page).

### The idea: the morning hello at the block

DailyHello happens in HDB flats before ten in the morning. The mark is the sun on the horizon, and the painted fronts of HDB blocks are the very pastels this system calls tints. Every picture shows this world and nothing else: the front of an HDB block, the sun (or the moon), and one object per service. No hearts, hands, faces or people.

### Grounds and layers

| Token | Value | Where |
|---|---|---|
| `--color-ground` | `--color-surface` #f6f5f4 | signed-out, senior, family, volunteer and donor pages |
| `--color-ground-staff` | `--color-surface` #f6f5f4 | staff pages |

One ground for the whole app, a low-chroma stone (taste skill pass, 2026-11-28; it was the cream tint, which the skill's inspector reads as the yellow-cream ground of generated pages). Warmth comes from the bands, the pictures and the sky, never from the page. The two tokens stay, so a page still names which it lies on.

- The shell paints the ground (`.shell`, `.shell.staff` in `shell.css`); a page never sets its own.
- On a ground, these are **white** (`--color-canvas`): the top bar and the demo-clock band, `.card` (flat at rest: its hairline is its edge; shadows only on what floats, a menu, a pinned bar, a sheet), `.table`, `.notice-list`, inputs, `.btn-secondary`, `.answer` and `.segment` rows, and `.empty-state` when it is not inside a card (inside a card it stays the grey step).
- A grey step that must show on white and on both grounds is `--color-tint-gray` (a disabled input, a disabled pick-row, a `.chip`, a ghost button's hover). `--color-surface` is a grey step only inside a white card or table.
- Text on a ground is `ink`, `charcoal` or `slate`. **`steel` and `link-blue` are not text colours on a ground or a tint** (4.2:1 and less); a link outside a white card uses `--color-link-blue-pressed`.

### Tints carry meaning, in three jobs only

1. A care state, as before (`--state-*`).
2. The band at the top of a page (below).
3. A service's identity, the same wherever the service appears (its band, its tile, the ground under its picture):

| Token | Tint | Service | Picture |
|---|---|---|---|
| `--service-meal-bg` | peach | meals | `Bowl` |
| `--service-goods-bg` | mint | donated goods | `ProvisionBag` |
| `--service-away-bg` | sky | away dates | `Suitcase` |
| `--service-visit-bg` | lavender | visits and call-backs | `Door`, `Telephone` |

The sky of the block scene, and of a band that holds it, follows the Singapore time of day: `--sky-morning-bg` (the pale dawn yellow, `--color-tint-yellow`, before 12:00), `--sky-day-bg` (sky, until 18:00), `--sky-evening-bg` (lavender). The morning sky is no service's tint, so a senior's morning band never matches the meal tile beside it (a test in `styles/colours.test.ts` holds this). Day and evening share their tints with away and visits: accepted, because a band and a tile always carry their words and their picture. `sgtTimeOfDay(iso)` in `utils/time.ts` gives `"morning" | "day" | "evening"`; a page reads the clock once and passes the same value to the band's tone, the scene and any greeting (a page with the centre's clock passes `new Date(clock.now()).toISOString()`).

Primary purple is still only the one main action of a screen. Colour is never the only signal: a state has its word and its mark.

### Pictures

All in `frontend/src/components/pictures/`, one file per picture, imported from its `index.ts`:

```tsx
import { BlockSunrise, Bowl, CategoryPicture, Door, PageBand, ProvisionBag, Suitcase, Telephone } from "../components/pictures";

<BlockSunrise time="morning" className="..." />   // time: "morning" | "day" | "evening" (required)
<Bowl className="..." />                           // every spot picture takes className only
<CategoryPicture code={item.category} className="..." />  // an item category's picture by the server's code; the carton for a code without one
```

| Picture | Shows | Use it for | Drawn on | Shown at |
|---|---|---|---|---|
| `BlockSunrise` | three HDB blocks on their void decks (a mint slab block, a white low block, a cream point block); the sun between them (morning), up in the sky (day), a moon over lit windows (evening); its own sky field | the sign-in and registration pages; a band with a `tone` of the time of day (a senior's home, the family and volunteer pages) | 480 × 240 | any width from 280px; the box may be 1.3:1 to 2.6:1 |
| `Bowl` | a bowl of hot hawker food, steam rising | meals | 96 × 96 | 48px to 120px |
| `ProvisionBag` | a bag with a sack of rice tied at the neck (the orange tie) and a bottle of oil | donated goods (a senior's request, a donor's pledge) | 96 × 96 | 48px to 120px |
| `Suitcase` | a small suitcase with its tag | away dates | 96 × 96 | 48px to 120px |
| `Door` | an HDB front door, its gate swung open flat against the wall (a slim frame with one bar, so the door reads first), a mat | a visit (a volunteer's visit card); a volunteer with no task | 96 × 96 | 48px to 120px |
| `Telephone` | a telephone, handset on the base, nine keys on a square 10px grid | a call-back; the family's "Can you reach them?"; a family with no one linked | 96 × 96 | 48px to 120px |
| `RiceSack` (`rice`) | a white sack tied at the neck (orange tie), its gathered top above the tie, an ear of rice in yellow on its front | goods rows, by category | 96 × 96 | 48px to 96px |
| `OilBottle` (`oil`) | a tall yellow bottle with round shoulders, a short neck, an orange cap, a plain white label | goods rows | 96 × 96 | 48px to 96px |
| `CannedFood` (`canned`) | a squat can between two grey rims, an orange fish on its white paper label | goods rows | 96 × 96 | 48px to 96px |
| `MilkTin` (`milk_powder`) | a tall sky-blue tin under a wide white lid, an orange seal band, a white drop of milk | goods rows | 96 × 96 | 48px to 96px |
| `DiaperPack` (`adult_diapers`) | a lavender soft pack with a hand slot, a white diaper on its front with orange tabs | goods rows | 96 × 96 | 48px to 96px |
| `WipesPack` (`wet_wipes`) | a flat mint pack seen from above, its round-ended white flip lid with an orange thumb tab, a sky drop of water on the lid | goods rows | 96 × 96 | 48px to 96px |
| `Fan` (`fan`) | a standing fan: three sky blades in a round white guard, an orange hub, pole and base | goods rows | 96 × 96 | 48px to 96px |
| `Kettle` (`kettle`) | a peach electric kettle with its spout, lid, handle and an orange switch, on its grey power base | goods rows | 96 × 96 | 48px to 96px |
| `Carton` (any other code) | a plain peach carton, its lid taped shut with orange tape | goods rows, for a category with no picture of its own; the donor's form before an item is chosen; a donor with no pledge | 96 × 96 | 48px to 96px |
| `BrandMark({ size })` (`components/Brand.tsx`) | the sun rising behind the horizon: the horizon cuts the sun with no gap, three short rays over it | the wordmark only | 32 × 32 | 32px in a top bar; 64px on the sign-in and registration pages, 48px there on a senior's phone (640px and less) |

The category pictures are told apart at 48px by their outline before their colour: a sack with a gathered top (never a carton), a bottle with a neck, a squat can between rims, a tall tin under a lid, a soft pack with a hand slot, a flat pack with a round lid, a round guard on a pole, a jug with spout and handle, a box with a lid. `CategoryPicture({ code, className })` is the one lookup (the senior's goods rows and confirm card; the donor's pledges, Task 10); every spot picture carries `data-picture` (its code, or `bowl`, `provision-bag`, `suitcase`, `door`, `telephone`, `box`) for the pages' tests, never shown or read out.

Rules for using one:

- A picture is decoration beside words that already say it: `aria-hidden="true"`, `focusable="false"`, no name, no text inside. Never put a picture where its meaning has no word next to it.
- Size it with a class in `rem` (`.picture-spot` is 6rem by default, never under 3rem; `.picture-scene` is 100% wide at 2:1). Never set a pixel width on the element.
- The scene keeps its foot and crops its sides (or the empty top of its sky) when its box is not 2:1. Keep the box between 1.3:1 and 2.6:1; in a wider place cap its width and let the sky go on beside it (the scene's sky is the same token as the band's). Its sun and its tall block are in the middle 60%. Give the box a width and an `aspect-ratio`, or both sizes in `rem`; never a width in `%` with a height in `rem`, which changes the box's shape with the reader's text size and moves the blocks.
- A service's picture sits on that service's tint, on white, or on the ground. Its own fills are warm (white, peach, yellow, one orange accent), so it reads on all of them.
- No picture on a staff page except in an empty state; never inside a table (the board's empty lists: "The staff board", below).

Drawing a new one (a goods category, an empty state): start from `Spot` in `pictures/base.tsx` (the 96 × 96 frame with the shared stroke). Flat fills from `tokens.css` only: tints for large shapes, `--color-canvas` for highlights, `--color-brand-yellow` sparingly, **one** small `--color-brand-orange` accent. Every `fill` and `stroke` is `none` or a `var(--…)` token (the picture test checks each one). Every shape has a 2px `--color-charcoal` outline with round caps and joins; a colour change inside a shape has no line; the sun and the moon have no outline. One exception, in the scene: a window's two louvre slats are 1.25px, so at large sizes they read as slats, not as rows of "="; at small sizes they become the block's texture. Rectangles, circles and arcs on whole pixels; one corner radius per picture (2 for small shapes, 6 for large); verticals vertical; repeated things on an even grid; shapes touch exactly or leave 2px or more. Never: faces, people, hands, hearts, photographs, emoji, gradients, glows, blurs, shadows, perspective, text. Then look at it alone at 3x and at 48px, on the ground, on white and on its tint, and redraw until nothing is lopsided: a picture that looks amateur is worse than none. Add it to the picture test (`pictures.test.tsx`). Path data built in a template literal separates its numbers with commas, not spaces: the literal guard reads letters with spaces between them as a sentence.

### The page band (`PageBand`)

The first thing on a senior's, a family member's, a volunteer's or a donor's page: the page's `h1`, one line of context, the page's picture, on a field of tint. One band per page, as the first child of the page's grid (`.senior-page`, `.member-page`), which spaces it from what follows. Staff pages have a plain header: no band.

```tsx
<PageBand
  title={t("senior.meal.title")}            // rendered as the page's one h1: do not add another
  lead={t("...")}                            // optional: one line under the title
  tone="meal"                                // required: "morning" | "day" | "evening" | "meal" | "goods" | "away" | "visit"
  picture={<Bowl />}                         // optional: the scene or one spot picture; the band sizes it
  titleId="tasks-title"                      // optional: the h1's id, for a list or region named by the title
>
  {/* optional children: a status line or one action, under the words */}
</PageBand>
```

- `tone` is the meaning, not a colour, and it is required (no default), so a band never takes a service's tint by accident: a service page takes its service; a page about the day (a home, the family page) takes the time of day **and** the scene with the same time: `<PageBand tone={time} picture={<BlockSunrise time={time} />} … />`.
- Sizes at 100% (type and pictures are in `rem` and grow with the reader's text size; padding is a spacing token):

| | Standard scale (family, volunteer, donor) | Large scale (senior) | Phone, 640px and less (both) |
|---|---|---|---|
| Padding | 24 | 32 | 20 |
| Title | the scale's `h1`, 28 | 36 | 28 |
| Lead | 18, slate | 24, charcoal | same |
| Spot picture | 96, centred on the words, at the right | 120 | 56, at the right of the title only |
| Scene | 320 × 160, on the band's foot, off its right edge | 360 × 180 | the band's width at 5:2 (358 × 143 at 390), last, under the words, its blocks on the band's centre line |
| Band height, at least | 144 with a spot, 160 with the scene | 184, 180 | by its words |
| Corners | 12 (`--radius-lg`), no border, no shadow | | |

- On a phone the title is always first: only the `h1` sits beside a spot picture (the words' wrapper is `display: contents`, so the title and lead take the band's own rows); the lead and the children go under them across the band's full width, so no line of words runs beside empty tint. At 390 a title of the length of "I will be away" (36px) or "Give to the centre" (28px), and their Chinese, stays on one line beside the 56px picture; at 390 with the text at 125% an English title of that length takes two balanced lines. The scene goes last, at 5:2 of the band's width: its shape does not change with the text size, so it never shows an empty strip of sky above the blocks.
- The band's layout uses `:has()` to tell the scene from a spot picture; pass the picture component itself as `picture`, not a wrapper.
- Text on a band: title `ink`, lead `--text-secondary`; a figure that matters in a lead (the meal page's "You have $21.50 left this week") is `.band-figure`, ink at 600. A Chinese lead breaks at punctuation, a space or between two words, never inside one, and its lines are balanced (`word-break: keep-all`, `text-wrap: balance`): pass it through `Words` (`components/Keep.tsx`), which marks with `<wbr>` the places between two words that the browser's word segmenter finds, never inside a glossary word (`ZH_WHOLE_WORDS` in `i18n/index.tsx`: 报平安, 餐费额度, 小贩中心…) or a unit ("2 件"), and never before a particle that cannot start a line (的, 了, 地, 得, 吗, 呢). So at 390 with the text at 125% the away lead reads "这些日子不会 / 请您报平安", the meal lead "您本周的餐费额度 / 还剩 $21.50", and the goods lead keeps 的 with the word before it ("这些是大家捐给中心的 / 物资，您可以申请"). Without the browser's segmenter (`Intl.Segmenter`: Chrome 87, Safari 14.1) a lead keeps the plain `keep-all` behaviour. Put a state's own colours on a band only as a badge with its own tint, or as a mark: green state text is 4.2:1 on lavender.
- `className` (optional) is a page's own hook for its styles: the senior home's `home-band`, `is-waiting`, `is-answering`.

### The senior pages (Task 9)

**The home.** One band, then at most three choices, then Today:

1. The band: the greeting as the `h1`, under the sky of the time of day on **the centre's clock** (`timeOfDayFor(clock)` in `pages/senior/shared.tsx`, the same clock as the greeting; the device's clock only if the centre's cannot be read), with the scene of that time. The senior's name does not break inside ("Hello, / Tan Ah Mei"): it is an inline `.nobreak` span while the whole name fits the title's width (measured against the title's font as the screen and the text size change); a name wider than the title wraps as any words do, so it is never cut off by the band. Before the check-in the lead is the question ("How are you today?", which names the two answers' group) and the sun, or the moon, waits low (`.home-band.is-waiting`): in the morning the large sun 28 drawing units lower, behind the low block; by day and in the evening the small sun or the moon 52 lower, half behind the low block's roof, never resting on it. After the check-in the band says so: a 44px green disc with a white tick (`CheckMark`) and "You checked in at 08:31" in ink at 36px, the greeting's own size (the answer is never smaller than what it answers), and when the senior is unwell, "We have told the centre…" in charcoal and "If you need help now, call 995" in ink at 600, all inside the band (`.checked-in-band`). While the senior is away today, the sun does not wait.
2. Before the check-in, the one main action keeps its size (128px, 112 on a phone) and has the sunrise drawn beside its words (`IconSunrise`, 40px, the brand mark in line); "I don't feel well", the safety answer, has the weight of a tile in the secondary style (`.btn-answer`: the tile's height, a 2px ink edge, its words at 24px/600, white), so it reads second, before the tinted tiles.
3. The other choices are tiles (`ServiceTile({ to, service, picture })`): a link in its service's tint (`service-tile-meal`, `-goods`, `-away`) with the service's picture (72px; 48 on a phone, so "I will be away" keeps one line at 390 with the text at 125%), its words in ink at 28px/600 (24 on a phone) and a chevron. Named by its words alone. Its target is the whole tile, 100px tall (80 on a phone, 88 with the text at 125%; `--tile-height` on `.senior-page`, shared with the safety answer); hover draws a 2px ink edge (the edge is there, transparent, at rest, so nothing moves); focus is the standard 2px primary ring outside it. Order lunch (or dinner) and Ask for items stand together; I will be away stands apart under its own lead-in. The home shows exactly the choices each state showed before: before the check-in, the two answers and going away; after it (or while away), the next meal or the closed-meals line, items, going away. No tile is purple: the purple button is the check-in, and after it the screen's one primary is a "Yes" being asked.
4. Today: a white card, a row per meal, visit and goods; "Nothing is planned for today" in a white dashed box in its place (`text-wrap: pretty`: no word alone on its last line).

**The check-in answer.** After a check-in made on this page, once: the sun (or moon) rises from where it waited, 400ms, `cubic-bezier(0.2, 0.7, 0.2, 1)`; then the tick is drawn (its stroke, 240ms from 160ms). The page adds `.is-answering` only after a successful check-in, and only when `prefers-reduced-motion` is not set (`motionAllowed()`); the CSS also switches the animations off under that setting. A reload of a day already checked in shows the risen sun and the tick at once. The focus still moves to the status line.

**Meal, goods and away pages.** Back first (in the same place on every step), then the band with the service's tint and picture, then the step. The meal band's lead is the week's credit (`.band-figure`). The meal flow keeps its steps (food centre, stall, dish, confirm); the stall's dishes are one white card, a row per dish divided by hairlines (`.pick-card`), each row still one button with its 88px target and its focus ring inside the card; a row has three columns: the name with its diet marks under it (tags, then warnings, on one left edge), the price (tabular figures, right-aligned: the prices end on one edge) and the chevron, which stays on the name's first line with the price however many lines the name takes. On a phone the marks take the row's width under the name and the price. A diet warning is drawn on white with a 3px caution bar (`--color-warning`) at its left and the deep orange ink (9.1:1); on the confirm step the warnings sit in a white card with a 4px caution bar. Never on peach: on the meal page peach is the meal's own tint. The goods rows lead with the category's picture (64px; 48 on a phone) and the confirm card shows it beside the item's name (80px; 64); in Chinese a goods row's name and share line break before a bracket or between words. A refusal (an order after the cut-off, a request over the month's share) breaks in Chinese between words, with balanced lines (`.by-words` with `Words`). The outcome's line ("You asked for …") is ink on its state's tint (14.8:1 on mint, 14.4 on sky), its mark in the state's colour. The away page carries the suitcase.

### The family, volunteer and donor pages (Task 10)

Each page answers one question first, and the answer is the largest block on its first screen:

| Page | The question | Its band | What answers it |
|---|---|---|---|
| Family | Is my relative all right today, and does anyone need me? | the sky of the centre's hour (`timeOfDayFor`, the device's until the centre's clock answers) with the scene of that hour; while the family is asked, the day sky and the day scene, so the question's bold yellow is the only yellow on the screen | while the family is asked: the question with its two answers, first after the band; then each senior's card, led by today's state |
| Volunteer | What do I have to do next, where and by when? | always the day sky with the day scene: the page follows no clock (and reads none of the centre's), so the band never disagrees with the demo clock and a lavender visit card never sits under a lavender evening band | the first task card: its service, the window at heading size, then who and where |
| Donor | What should I bring, and what became of what I gave? | goods (mint) with `ProvisionBag` | the pledge form, its item's picture beside the choice, then a row per pledge led by its item's picture |

All three use `PageBand` as built (one band, the page's one `h1`; `titleId` names the volunteer's task list by it) and the band's phone layout: the scene under the words at 5:2, a spot beside the title. In the family's and the volunteer's 640px column the scene gives way to the words when the reader's text is larger: it is `min(20rem, 100cqw - 14rem - 24px)` wide (320 × 160 at 100%, 288 × 144 at 125%), so the title keeps one line beside it. **On a phone (640px or less) a page whose first card carries an action the reader must take gives the band's scene up** (`.action-first` on the band; the band keeps its title and lead): the family while it is asked, the volunteer with a task to do, so that card starts near the top and is the largest block on the first screen. With nothing to do (the volunteer with no task, the family not asked) the scene stays. Cards keep the standard scale and are flat at rest; a member page's card padding is `--card-pad` (24; 20 on a phone), and a head on a tint runs out to the card's edges by that much, its top corners 11px inside the card's 1px edge.

**Family.**
- The question (`.ask-banner`, the bold yellow: the one most urgent surface of a screen) comes first after the band, with nothing between: its words in ink at 24px (20 on a phone), the `Telephone` at 72px (56) beside them, the two answers under them (the primary, then the secondary with an ink edge; side by side where each has 15rem, else one under the other). Where the banner is under 16rem wide (a 390 phone with the text at 125%, or narrower) the words take its whole width and the telephone stands under them, so each Chinese clause ("您说联系不上长者。") keeps one line. In Chinese the question breaks at its full stop and its spaces (`keep-all`), never inside a word; it takes no `Words`, because a `<wbr>` inside a heading changes the heading's name in the tests' DOM.
- A senior's card opens on today's state (`.today-state` with the state's class): the state's tint across the card's head, the state's mark (its icon, 28px, in the state's ink) on the first line, the words in ink at 24px/600 (`Words` in Chinese), the senior's name under them (the card's `h2`, 18px/600, charcoal); then the 14 days and the legend. Ink on the state tints is 14.1:1 or more, the name 9.9:1 or more, the marks 4.6:1 or more (3:1 is a mark's floor).
- The away card's head carries the `Suitcase` (48px), the away service's picture as on the senior's away page. Its rows' End today and Remove are 48px on a member's page (`.member .away-row-action`); the staff record keeps its compact 44px row buttons.
- No one linked: the empty panel with the `Telephone`.
- On a phone the 14 days' cells are about 40px wide: their weekday is 14px (the floor) and the strip's gap 4px, so "周三" has inner space at 125%.

**Volunteer.** A task card (`.task-card .task-visit | .task-meal | .task-goods`) opens on its service: the head in the service's tint (`--task-tint`: lavender, peach, mint), the kind in words (16px/600, charcoal) over the window (`.task-when`, 24px/600 ink, tabular figures; 20 on a phone, so "between 12:00 and 13:00" keeps one line beside the picture), the service's picture at the right (`TASK_KIND[kind].picture`: `Door`, `Bowl`, `ProvisionBag`; 64px, 48 on a phone), as on the page's band. Then on white: the senior's name (`h2`), the address under it, what to bring (each item through `ItemName`), the care note on the pale yellow, the two actions. The first card's Done is the screen's one primary, as before. No tasks: the empty panel with the `Door`.

**Donor** (its styles in `donor.css`). In one row, the pledge form's item field shows the chosen item's picture beside the select (`CategoryPicture` by the chosen code, 48px; the `Carton` until one is chosen), standing on the controls' bottom edge, its label over the select. Pledge these items is the screen's one primary. The row folds into two rows below 1024px, and by the form card's own width in rem (`container: pledge` on `.donor-form`): four controls need 50rem, five (with the expiry date or the condition) 60rem, so at 1440 with the text at 125% the five fold and the four keep their row. Folded (and on a phone, one column), every input starts on the card's text edge: the select takes its field's whole width and the picture stands at the card's top right, beside "Give items". A pledge row leads with its item's picture (48px): on a wide screen the name sits on the picture's centre line and gives the row its baseline (the status and the counts stand on it). Below 860px a pledge is a stacked row: the picture at its top left with the name, the status and why it is void (if it is) on one text edge beside it; under them the counts across the row's whole width, Pledged on a line of its own, then two pairs to a line (Received and Handed out, In stock and Written off), each a label at the left of its half and its figure at the right, a 1px hairline-soft rule and 16px before the right-hand pair, so a figure never runs into the next label. The counts are right-aligned in tabular figures. No pledge: the empty panel with the `Carton`.

**Shared.**
- `EmptyState({ picture, title, children })` (`components/EmptyState.tsx`): a spot picture (64px; 48 on a phone) beside the line and what will appear here, left-aligned, as tall as its words: a white panel with a hairline on the ground, the grey step inside a card. Never an icon in a box, never a large empty band.
- No notice yet: one line in the notice list's own white panel (`.notice-empty`), not a dashed box.
- `ItemName({ text })` (`components/Keep.tsx`): an item's name with its unit kept on one line with the word before it, and any "× 2" after it ("Wet / wipes (pack)", "成人纸尿片（包）" whole), in both languages: a unit never starts a line on its own.
- Chinese on these pages breaks between words, never inside one (`Words` with `keep-all`): the band leads, today's state, the empty panels, the notices, a volunteer's care note, the away list's empty line, the donor's side notes and why a pledge is void; and, with balanced lines (`.by-words`), the status lines and alerts (the family's thanks, settled and failed answer; the volunteer's saved, changed and the step's messages) and the donor's rules, refusals and thanks. `Words({ text, whole })` keeps `whole` on one line in either language: the thanks' date ("2026年12月1日", "1 Dec 2026") never breaks. The void reason is one inline run (a block with its icon placed at the first line), so its pieces flow as one sentence. Band leads and the empty panels' second line are balanced, so no word stands alone on a last line.

**Older phones.** Seniors keep their phones for years. No source calls a runtime API newer than Safari 15.3 (`Object.hasOwn`, `.at()`, `structuredClone`, `.findLast()`…; `browserSupport.test.ts` checks), and `Intl.Segmenter` is used only behind a check. The home band's scene cap uses container units inside `@supports (width: 1cqw)`.

### The staff board (Task 11)

Staff watch the board all morning, so it stays a quiet working screen: the grey ground, white cards, no band and no picture except in an empty list. It answers one question first: **who needs follow-up now, and what do I do for each?** The `h1` is the answer ("2 seniors need follow-up now"), the line under it the day's finding ("1 has not checked in yet. 1 family is being asked. 1 senior to call back"), the stamp at the right.

**The count cards** (`.count-cards`, the taste skill's dealt pattern "count cards that filter"). Five equal cards under the title, 8 apart, each a toggle button (`aria-pressed`) that filters the list to its group; choosing the chosen card again, or Show all, returns to everyone. In the order of the job: **Needs follow-up** (centre alerted today, or a case open from an earlier day), **Still to check in**, **Family asked**, **To call back**, **Checked in**: the stages in the order the line under the title names them, then the good news. A senior may be in two groups (checked in with an earlier case open): each card counts exactly the rows it lists. The other counts of the day (centre alerted, a part of "needs follow-up"; away; case closed, on a day with one) are a quiet line under the cards (15px slate words, ink figures at 600), so every count the board showed before is still on it.

| | Card (40rem of page and wider) | Chip (under 40rem: a phone, a tablet at 125%) |
|---|---|---|
| Shape | 12px corners, 12 inside on all four sides, a 1.5px edge (hairline at rest, `hairline-strong` on hover) | a pill (the pill tabs' shape), 44px tall |
| Figure | over its label, 24px/600 ink, tabular; the first card's 36px (the screen's largest figure: the `h1` is 28), in the centre's red while anyone needs follow-up (6.69:1); every figure row as tall as the lead's, so the five figures and labels each share a line | after its label, 16px/600 |
| State | a short flat bar in the state's ink, 24 × 4, at the card's top left on the figure's left edge, 8 above the figure's row: lying flat and apart from the digits, it never reads as one (a bar standing beside the digits made a 2 read as 12; fix round 1); the label after the state's mark (the icon of its rows' chips; the call-back line's telephone for "To call back") | the mark only |
| Chosen | the state's own tint as fill and a 1.5px edge in the state's ink: the card, its bar and its rows' chips share one colour, and purple stays the one main action | the same |
| Zero | `0`, in the same style (the lead stays ink at zero) | the same |

Five across need 54.2rem at 100% (the longest label, "Needs follow-up" with its mark, is 140px); from 40rem to 54.5rem of page they stand three over two on a six-column grid (the second row's two each one and a half wide), so both rows end on the same edges. As chips they are one row that scrolls sideways inside itself (no scrollbar shown; the chip cut by the screen's edge says there is more), running to the screen's edges; a chosen chip scrolls wholly into view; the quiet line stays under the row's start.

Contrast (measured): a label, slate, on white 6.80 and on the chosen tints 5.52 (rose) to 5.78 (mint); a mark or bar in its state's ink on white 5.45 (ok) to 9.11 (family asked), on its own tint 4.64 (ok on mint) to 7.70; the lead's red figure on the chosen rose 5.43; the chosen edge on the ground 5.01 or more.

**The list** is a section under an `h2`: "Today's seniors" and "8 seniors", or, with a group chosen, the group's name and "2 of 8 shown" (a live status line), with Show all at its right (its 44px target reaches into the gaps, so the heading never changes height). 24 between the title, the cards and the list; 12 from the list's heading to its rows. The rows keep their heights and columns (65px; 208 / 188 / 316 / 258 / 128 at 1440, 144 / 188 / 154 / 124 beside the panel). Choosing a group that leaves out the senior whose call-back form is open closes the form with its row, and keeps what was typed: that row's **Mark called** opens the form on it again (only Cancel and a save let it go); a group that keeps them keeps the form open.

**Empty lists** use `EmptyState` (`components/EmptyState.tsx`, now with an optional `action`): a white panel on the ground with a 64px picture (48 on a phone) beside the line. A group with no one in it says so in its own words ("No family is being asked now"; the empty follow-up group says the page's "No one needs follow-up now") beside the `Telephone` for a group about a call (family asked, to call back) or the `Door` for the others. A centre with no senior: the page's heading says "No seniors enrolled yet" (never that everyone is accounted for), and the panel "No seniors are enrolled at this centre yet", what to do, and **Enrol a senior** (the screen's one primary) beside the `Door`.

**The follow-up panel.** Its case is as tall as its content (`flex: 0 1 auto`), so the actions follow it and are pinned to the panel's foot only when the case scrolls: on a phone's full-screen sheet there is no band between the status and the outcome form, and in the close step the status line never shrinks. While the case scrolls on under the actions, its last 40px fade out at the scroller's foot (`.case-body[data-more="true"]`, a mask, not a fill), so a cut line reads as "more below"; scrolled to the end, the fade is gone.

### The other staff pages (Task 11B)

Seniors, enrolment, a senior's record, tasks, stock, the outbox and the activity log share the board's order.

**One page header** (`StaffHead`, `pages/staff/StaffHead.tsx`; the board uses it too): the page's `h1` at the staff heading size (28), the line under it at 20 in charcoal (the count, the day's finding, or what the page holds; kept one line tall while empty, so nothing under it jumps), and at the right the page's main action (`asideIsAction`: on the title block's centre line, full width on a phone) or its stamp (on the title's line, 16 slate). The lines: Seniors "8 seniors in this centre" with **Enrol a senior**; Enrol a senior "Only what the centre needs to look after them"; Tasks the count ("1 to do, 1 to assign", which was a stamp at the right); Stock, Outbox and Activity their one line, the Outbox's count as its stamp. A Chinese line breaks after its punctuation or at a space (`keep-all`), with balanced lines. The board's answer, the one `h1` long enough to wrap on a phone, goes through `Words` with `heading`: each word in its own span that does not break (no `keep-all` on the `h1`), so at 390 it breaks between words, never inside one ("报平 / 安"). Not a `<wbr>`: in Chrome a `<wbr>` puts spaces into a heading's name ("现在 有 1 位"); the spans leave it whole (checked in Chrome's accessibility tree). The tests' DOM spaces any two elements in a name, so tests read that `h1` by its text.

**A senior's record opens on the senior** (`RecordHead`, the dealt `detail` pattern): one white card. At its left the name as the `h1`, then one fact a line: the phone (a link that calls, link blue), the address, the check-in time (its label in slate), each after its 16px slate icon; then the note that opening is logged. At its right, behind a hairline that runs the card's height, **Today**: its `h2` on the name's line with today's state as the board's chip, the line saying when to use it, the three moods across the column and **Record check-in**, the record's one primary (secondary while another card is being edited). Checked in, Today says "Checked in 08:42" once, with no chip. 1100 = 1 + 24 + 546 + 24 + 480 + 24 + 1 (the edges, the padding, the senior, the gap, Today's column of 1 + 24 + 455, the padding, the edge); under 52rem of page (a tablet, a phone) Today stands under the senior behind a hairline.

**Then the cards in rows of two on one grid** (538 + 24 + 538, every card the grid's own child): Contact and address beside Notes (the two notes side by side, a hairline between, once the card is 24rem inside); Family contacts beside Away dates; Check-in time and diet notes beside PIN; then Check-ins across both columns. The two cards of a row share their top and bottom lines (art direction point 8), and the pairs are of like height. A shorter card keeps its content at its top and lets its own foot take the spare height: its one action (Add a family contact, Reset PIN) stands at its foot, and an empty list's panel (no family contact, no away dates) fills the card. A card with neither (Notes; Away dates with a period) keeps the spare height at its foot, under all its content, never between a heading and its content. Measured on the demo's records, from the bottom of a card's last content to its inner edge, the largest in each record at 1440 and 1280 / at 1440 with the text at 125%: a case with both notes 28 / 52 (Check-in time and diet notes beside PIN); no family contact 28 / 52; away now with no notes 53 (Away dates) / 79 (Notes); checked in with no notes 44 / 79 (Notes); no check-in yet 44 / 79 (Notes). The header's shorter column leaves the same kind of foot: 77 / 66 under the senior's facts while Today shows its form, 86 / 106 under Today's "Checked in 08:42". While a card is being edited, it and its row-mate keep their own heights. One column below 1025px, where every card keeps its own height and there is no spare height.

**Sections are `h2`s** (20/600), 24 apart: the record's cards, the enrolment's groups, and Stock's In stock tab, which now names its two blocks, "Totals by item" and "Stock lots" (the lots keep their heading and section when there are none). From a heading to its block: 16 on the record's cards (the card's own gap), 12 on Stock; an enrolment group's title stands beside its fields (16 above them where they stack, under 1025px).

**Every empty list is `EmptyState`** (the old icon in a dashed box is gone): a white panel on the ground (the grey step inside a card) with a 64px picture (48 on a phone) beside the line saying what is empty and what will appear, and the action that fills it where there is one. The pictures: the `Door` for people and their records (no senior enrolled, a name filter that matches no one, no task, no activity, no check-in yet), the `Telephone` for messages and calls (no text message, no family contact), the `Suitcase` for no away dates (Add, in the card's header, fills it), the `Carton` for goods to receive and in stock, the `ProvisionBag` for a senior's requests. The actions: **Enrol a senior** (with no senior the header gives it up, so the screen keeps one primary), **Clear the filter** (secondary), and **Add a family contact** (the card's own foot). Tasks have no action: no control on the Tasks page makes a task (they come from meal orders, goods requests and a case's "Send a volunteer to visit" on the board's panel).

### The order of a page

1. The band: the `h1`, one line of context, the picture.
2. The one thing to do now, as the primary button, in the same place on every page of a flow.
3. Everything else in white cards, each with an `h2` and one job.

Numbers that matter are set at heading size with a small label under or beside them (the sign-in timetable: the time at the scale's `h2` size, what happens under it). Gaps between sections are larger than gaps inside them (32 to 48 against 12 to 24).

### The bars and the signed-out pages

- `Wordmark` (in `Layout.tsx`): the 32px mark and the name. A bar is **one row at every width and text size**: the wordmark is the one part that gives way, and the link's accessible name stays "DailyHello" whenever its name is out of sight (the name wraps under the mark, outside the link's height, and is clipped). Everything else in a bar is `flex: none`. Where the name gives way, exactly: **a senior's bar at 640px wide or less** (always: the mark stands alone in a 60px link beside the 60px language switch and Sign out), and **the staff bar at 390 with the text at 125%**. Everywhere else the gate shoots, the name shows.
- Staff: the six links fold behind Menu when the bar is narrower than **64rem** (a container query on `.topbar`: 1024px at 100%, 1280px with the text at 125%), so a larger text size folds them sooner; at 1025px and 125% they no longer run into the gutter. Folded: wordmark, name (above 640px), language switch, Sign out, Menu on one row; the menu opens under it. Family, volunteer, donor: wordmark, name (above 640px), language switch, Sign out.
- Senior: the language switch is the bar's one outlined 60px button; Sign out beside it is underlined text with the same 60px target (on hover its line thickens from 2 to 3px in place). Never two outlined buttons side by side.
- `SignedOutPage({ time, title, lead, senior?, children })` (in `Layout.tsx`) frames the sign-in and registration pages: the sky of the time of day edge to edge, holding the 64px wordmark, the page's `h1` and the scene, over the ground. The page reads the clock once and passes `time`, so the greeting and the scene never disagree. From 1025px the picture and its panel (the day's timetable, what a donor will see) take 7 columns beside the form card on 5 (6 + 6 at the senior scale); from 641px to 1024px the title sits beside the scene in the sky, then the form, then the panel; on a phone the sky is a short band (the scene about 150px tall, its blocks on the screen's centre line), then the form, then the panel. The scene's box takes its size from its column (5:2 wide, 7:4 on a tablet, 12:5 on a phone), not from the text size, so the drawing is always fitted the same way. On a senior's phone the wordmark is 48px with its name at 24px, so the language switch keeps its row at 100% in both languages (at 125% it may take a second row).
- The sign-in card: the mode switch is the system's segmented tab, two equal halves on one row with their short words at every width ("Staff and others" / "职员及其他", "Seniors" / "长者"); the chosen half has ink words and a 2px ink bar (4px at the senior scale), the other the scale's secondary words. Where a half is too narrow for its words ("Staff and others" at the senior scale on a 390 phone, or with the text at 125%), the words take two balanced lines and both halves keep one height. Each half's accessible name is its visible words (WCAG 2.5.3); the email half's full wording ("Staff, volunteers, family and donors") is its description. The purple Sign in is the card's one heavy shape.
- The panel (timetable, "What you will see"): each entry's first line at the top of its row, so entries side by side share their first lines; two columns only at the standard scale and where the panel is 39rem or wider (a container query: each column then has 300px at 100%), otherwise one. Its `h2` is a step above the figures: 24 over 20 at the standard scale, 28 over 24 at the senior scale (the form card's own `h2` keeps the scale's size). Chinese lines in the tagline, the side notes and the entries break at punctuation or a space, never inside a word (`word-break: keep-all`); the tagline also between two words (`Words`), so a clause wider than a senior's phone at 125% breaks between words ("每日 / 报平安"), never inside one.

### Contrast, measured (WCAG ratio; text at its real size)

| Text | on `--color-ground` | on `--color-ground-staff` | on white | on a band tint (lowest: lavender; the morning yellow) |
|---|---|---|---|---|
| `ink` (body, titles) | 15.98 | 15.98 | 17.40 | 13.55; 16.15 |
| `charcoal` (senior secondary) | 11.26 | 11.26 | 12.26 | 9.54; 11.38 |
| `slate` (standard secondary) | 6.24 | 6.24 | 6.80 | 5.29; 6.31 |
| `link-blue-pressed` | 6.25 | 6.25 | 6.81 | 5.30; 6.32 |
| `--state-centre-ink` | 6.15 | 6.15 | 6.69 | 5.21; 6.21 (5.43 on its own rose: standard scale only) |
| `--state-ok-ink` | 5.01 | 5.01 | 5.45 | 4.24 (not on lavender); 5.06 |
| `--error-ink-senior` #851b1b | 8.89 | 8.89 | 9.68 | 7.53; 8.98 (7.86 on the rose of an alert) |
| `steel`, `link-blue` | 4.17, 4.19 (not allowed) | 4.17, 4.19 (not allowed) | 4.54, 4.57 | 3.53, 3.55 (not allowed) |

On the senior pages of Task 9 (measured): tile words, ink on peach, mint and sky, 14.71, 14.80 and 14.44; the tile chevron, charcoal, 10.17 or more; the checked-in line, ink on the morning, day and evening skies, 16.15, 14.44 and 13.55, and the unwell lines, charcoal, 11.38, 10.17 and 9.54; the band leads, charcoal on peach, mint and sky, 10.36, 10.43 and 10.17, and the meal credit, ink on peach, 14.71; the tick's disc (`--state-ok-ink`) against the skies 5.06, 4.52 and 4.24 (3:1 is the floor for a mark), the white tick on it 5.45; goods rows, ink and charcoal on white 17.40 and 12.26, on a used-up row's grey 15.04 and 10.59; the goods outcome's line, ink on mint and sky, 14.80 and 14.44 (its mark, the state's ink, 4.64 and 5.65); a diet warning, deep orange on white, 9.11, its caution bar 3.77; the safety answer's 2px ink edge on white, 17.40. A tile's fill against the ground is 1.08 to 1.11: a tile is told by its words, its picture and its chevron, not by its edge (the words name the control, as a text link's do).

On the family, volunteer and donor pages of Task 10 (measured): today's state, ink at 24px on the state tints, 14.13 (rose) to 15.04 (grey), the name under it, charcoal, 9.95 or more, the state's mark on its tint 4.64 (ok on mint) to 7.70 (family asked on peach); the question, ink on the bold yellow, 14.06, its secondary answer's ink edge 14.06; a task's kind, charcoal on lavender, peach and mint, 9.54, 10.36 and 10.43, its window, ink, 13.55, 14.71 and 14.80; the band leads, slate on the morning yellow, the day sky, the evening lavender and the goods mint, 6.31, 5.64, 5.29 and 5.78; an empty panel's words, slate on white 6.80 and on the grey step inside a card 6.24.

An alert at the senior scale (`.senior .alert`: every senior page and the senior sign-in) keeps the rose and takes `--error-ink-senior`, 7.86:1, over the 7:1 of senior text (the standard `--state-centre-ink` was 5.43:1 there). A senior's field error (`.away-error`) is the same ink on white, 9.68:1. Both are checked in `styles/colours.test.ts`.

Edges: an input's or a secondary button's edge (`--color-control-line`) is 4.17:1 on the ground (3:1 is the floor); a white card on the ground is told apart by its hairline (1.18:1), not by its fill (1.09:1), and has no shadow at rest. The morning sky (yellow) and the ground are 1.01:1 apart: on the signed-out pages the horizon is the foot of the blocks and the hue step, not a contrast step; nothing that must be read depends on it.

### Motion

Nothing plays when a page loads and nothing loops. A hover or a focus may ease (`--motion`, 160ms). A move that answers an action (a check-in) is 200 to 400ms, once, and off under `prefers-reduced-motion`. The one such move so far is the senior home's check-in answer (above, "The senior pages"): the page decides it plays (only after a check-in made there, and only when the reader has not asked for less motion), the CSS draws it.
