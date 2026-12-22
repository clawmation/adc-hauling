---
# gstack: design-md-format=spec
name: ADC Hauling
typography:
  display:
    fontFamily: Inter Tight
    fontSize: 76px
    fontWeight: 200
    lineHeight: 1.04
    letterSpacing: -0.045em
  h1:
    fontFamily: Inter Tight
    fontSize: 52px
    fontWeight: 200
    lineHeight: 1.08
    letterSpacing: -0.04em
  h2:
    fontFamily: Inter Tight
    fontSize: 40px
    fontWeight: 200
    lineHeight: 1.1
    letterSpacing: -0.04em
  h3:
    fontFamily: Inter Tight
    fontSize: 28px
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: -0.02em
  lead:
    fontFamily: Inter Tight
    fontSize: 20px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: -0.015em
  body:
    fontFamily: Inter Tight
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: -0.01em
  label:
    fontFamily: Inter Tight
    fontSize: 16px
    fontWeight: 500
    lineHeight: 1.3
  caption:
    fontFamily: Inter Tight
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.4
colors:
  navy: "#04214e"
  sea: "#06306a"
  deep: "#03183a"
  blue: "#0568c8"
  blue-hover: "#04529f"
  blue-press: "#03417f"
  sky: "#0395fb"
  sky-light: "#5cb8ff"
  panel: "#eaf3fb"
  line: "#d6e5f3"
  line-strong: "#b9d0e6"
  field-line: "#7a8ca0"
  paper: "#fdfefe"
  ink: "#0b141b"
  muted: "#56606a"
  on-dark: "#f4f7fb"
  on-dark-muted: "#b9c8dc"
  error: "#d92736"
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 40px
  4xl: 64px
  5xl: 96px
rounded:
  button: 2px
  field: 6px
  card: 8px
---

# Design System: ADC Hauling

## Overview

- **What this is:** Marketing site and photo-quote intake for ADC Hauling, a junk removal and debris hauling company.
- **Who it's for:** Business buyers (contractors, property managers, commercial sites) and local homeowners and renters.
- **Direction:** Refined and corporate, for a local business. Deep navy fields from the logo, one blue accent, very light large headlines, hairline rules.
- **Reference site:** flexport.com, measured with /design-taste on 2026-12-21. Surface tokens only; layout, fonts and brand marks were not copied.

## Colors

- **Source:** brand colors come from the ADC logo (navy #04214e, bright blue #0395fb, mid blue #0675da, measured from the logo file). Neutrals, borders, surfaces and the error red come from the flexport.com measurement.
- **Approach:** Restrained. Blue is the only accent and marks actions (buttons, links, focus). Everything else is navy, paper and gray.
- **Dark fields:** navy #04214e (logo navy; business card), hero band sea #06306a to navy to deep #03183a, footer deep #03183a.
- **Action blue:** blue #0568c8 (the logo's mid blue, deepened so light text on it passes 5:1), hover #04529f, pressed #03417f.
- **Bright blue:** sky #0395fb (logo blue) for focus rings. sky-light #5cb8ff for links on navy (7.3:1).
- **Light surfaces:** paper #fdfefe (matches the logo file's background, so the logo sits on the header without a box), panel #eaf3fb (photo drop zone), line #d6e5f3 (card borders, list rules).
- **Text:** ink #0b141b on paper (18:1), muted #56606a (6.3:1). On navy: on-dark #f4f7fb and on-dark-muted #b9c8dc.
- **Form fields:** border field-line #7a8ca0 (3.4:1 against paper). Error text and borders #d92736 (4.8:1).

## Logo

- Source file is a JPEG on a white background, so it only goes on paper (the header). Do not place it on navy until a transparent PNG or SVG exists.
- Header height 64px desktop, 44px mobile. Cropped web copies: design/assets/logo.webp and logo.png (720x254).

## Photos

- Home hero: a photo behind a navy tint (about 80 to 92 percent navy, darker at the bottom), so white text stays readable anywhere on it. Black-and-white or low-color photos tint best.
- Home "For businesses" and "For homes": two matching columns set straight on the paper, with no border or colored fill. Each has a photo with square corners whose bottom half fades into the paper. The photos run past the text to the screen edge: the business photo to the left edge, the homes photo to the right, 64px apart, between 280 and 480px tall. Under 980px each photo spans the full screen width at 3:2. The heading and list stay on the page grid, with the heading 24px below the photo.
- Every photo has alt text that says what is in it.
- Until ADC sends its own, the photos are Unsplash placeholders, shown without a credit line. Real photos of ADC's truck, crew and jobs replace them.

## Page rules

Choices the design checker asks about on every page of a kind. They are settled here so later pages follow them instead of reopening them.

- **Form pages** (`/quote`, the business account form): no hero band; the title and one sentence sit in a narrow block straight above the form. The form's labels are the page's content, so they don't count against the word budget. The header drops the menu and keeps the logo and phone number, and the phone stays visible on phones.
- **Home hero:** fills the first screen on desktop, with the photo filling the space around the centered headline.
- **Service lists** on the home page stay whole: they're what customers scan before asking for a quote.

## Typography

- **Family:** Inter Tight for everything (free stand-in for the reference's Zalando Sans). It includes Vietnamese; load the `latin` and `vietnamese` subsets.
- **Weights:** three only. 200 for display and section heads, 400 for body, 500 for labels, buttons, the wordmark and emphasis.
- **Scale:** one size per job, nothing in between.

| Job | Desktop | Under 980px |
|---|---|---|
| Home headline (display) | 76/1.04, -0.045em | 44 |
| Page title (h1) | 52/1.08, -0.04em | 40 |
| Section head (h2) | 40/1.1, -0.04em | 32 |
| Form step head (h3) | 28/1.2, -0.02em | 28 |
| Lead sentence | 20/1.4, -0.015em | 18 |
| Body and lists | 18/1.5, -0.01em | 18 |
| Labels, buttons, links, inputs, nav | 16 | 16 |
| Captions, fine print, step names | 14 | 14 |

- **Form labels** are 16px, weight 500, in ink. "(optional)" sits in the label in muted, weight 400.
- **Wrapping:** `text-wrap: balance` on headings and centered short paragraphs, `pretty` on other paragraphs.
- **Labels and buttons:** sentence case, no monospace, no uppercase labels.

### Vietnamese

- Stacked accent marks (ấ, ệ, ở) need room. In Vietnamese, headings get line height 1.2 and tracking -0.02em. The lead gets 1.5 and body text gets no negative tracking. Labels and step names get 1.45.
- Two-syllable words stay on one line in headings and short hints (`báo&nbsp;giá`, `xà&nbsp;bần`, `điện&nbsp;thoại`), so a line never splits a word in half.
- Vietnamese text runs about 20 percent longer than English. Buttons and headers are checked at 320px in both languages.

## Layout

- **Container:** 1280px max, 32px side padding (24px under 980px).
- **Spacing:** 4px grid; steps 4, 8, 12, 16, 24, 32, 40, 64, 96. Sections use 96 on desktop and 64 under 980px.
- **Form rhythm:** 8 between a label and its field, 24 between fields, 32 between the step bar and the step.
- **Home hero:** one centered column over the photo, one screen tall at 1440x900. Under 980px it sizes to its content with 64 above and below.
- **Header:** logo, menu, language link (with a thin divider before it), phone, "Get a quote". Under 520px the language link moves to a short row above the logo.
- **Corners:** buttons 2px, fields and photo tiles 6px, cards 8px.
- **Controls:** buttons, inputs and choice buttons at least 48px tall.

## Motion

- Color and background transitions only, 0.2s linear. Nothing moves on scroll. Transitions are off under prefers-reduced-motion.

## Decisions Log

| Date | Decision | Why |
|---|---|---|
| 2026-12-21 | Took surfaces, borders, spacing and corner sizes from flexport.com measurements | Client picked the "refined and premium" direction |
| 2026-12-21 | Replaced the reference indigo and navy with the logo's blue and navy | The client's logo outranks the reference |
| 2026-12-21 | Header on paper, hero band below it in navy | The logo file has a white background |
| 2026-12-21 | Dropped the reference's lavender-to-indigo hero gradient for the dark sea blues at its base | Purple-blue gradients read as a template; a real truck photo will sit here |
| 2026-12-21 | Dropped the reference's uppercase monospace labels and buttons | design-lint flags them as a template habit; sentence case reads more direct |
| 2026-12-21 | Tinted paper and ink instead of pure white and black | Softer contrast, same legibility |
| 2026-12-21 | No licensing, insurance or response-time claims on the site | Client asked to show only what is necessary |
| 2026-12-21 | Added photos to the home hero and both cards, using credited Unsplash placeholders | Client asked for images on the site; ADC has no photos of its own yet |
| 2026-12-21 | Took the border and navy fill off the two home columns, removed the photo credit line | Client wanted the two blocks to blend into the page, and no credit line |
| 2026-12-21 | Faded the edges of the two home photos into the paper | The hard-edged photos still read as boxes to the client |
| 2026-12-21 | Changed the fade to the bottom edge only | Fading all four edges blended the photos in too much |
| 2026-12-21 | Quote page header: logo and phone only, phone visible on phones | Fewer ways out of the form; tap-to-call where it helps most |
| 2026-12-21 | Photo thumbnails three to a row on phones | Two to a row pushed the rest of the form far down |
| 2026-12-21 | One type scale (14, 16, 18, 20, 28, 40, 52, 76) replacing 13 near-duplicate sizes | Spacing and type pass |
| 2026-12-21 | Form labels 16px in ink instead of 14px gray | Easier to read on a phone, for every age |
| 2026-12-21 | Vietnamese pages, with taller line heights and words kept whole in headings | Client asked for Vietnamese |
| 2026-12-21 | 24px between each home photo and its heading, instead of the heading overlapping the fade | The heading sat too close to the picture |
| 2026-12-21 | Home photos run to the screen edges (full width on phones) | Client asked for full-width pictures |
