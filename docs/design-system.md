# DailyHello design system (binding for all UI)

Source: a design system the user supplied on 2026-11-26, an analysis of Notion's public design language, with the instruction "Use the design system above for all UI you generate". Below are its tokens and app-relevant components, plus the adaptations the controller ruled. **Never use the Notion name, logo, wordmark, illustrations, sticky-note dots or mesh wires.** The product is DailyHello. We take the visual language only.

## Adaptations (controller rulings)

1. **Font.** Use Inter via Google Fonts, then fall back to `-apple-system, system-ui, 'Segoe UI', Helvetica, sans-serif`. The source's font, Notion Sans, is proprietary and not available, and the source lists Inter as its own fallback.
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
- Below 1024px the nav collapses.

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
