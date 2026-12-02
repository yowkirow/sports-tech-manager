---
name: SportsTech
description: Dark athletic commerce and dense operations for SportsTech PH.
colors:
  ground: "#0b0b0c"
  surface: "#141416"
  raised: "#1c1c1f"
  well: "#1f1f22"
  line: "#2a2a2f"
  field: "#101012"
  ink: "#f4f4f5"
  ink-2: "#a8a8b0"
  ink-3: "#8b8b93"
  white: "#ffffff"
  primary: "#ef4444"
  primary-strong: "#dc2626"
  primary-deep: "#b91c1c"
  secondary: "#f4f4f5"
  success: "#22c55e"
  warning: "#f59e0b"
typography:
  display:
    fontFamily: '"Barlow Condensed", "Arial Narrow", ui-sans-serif, system-ui, sans-serif'
    fontSize: "clamp(3.125rem, 8vw, 6rem)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "0.005em"
  headline:
    fontFamily: '"Barlow Condensed", "Arial Narrow", ui-sans-serif, system-ui, sans-serif'
    fontSize: "clamp(2rem, 5vw, 4.5rem)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "0.005em"
  title:
    fontFamily: '"Barlow Condensed", "Arial Narrow", ui-sans-serif, system-ui, sans-serif'
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.02em"
  body:
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.2
  figure:
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.2
    fontFeature: "tabular-nums"
rounded:
  control: "0.5rem"
  media: "0.75rem"
  card: "0.875rem"
  surface: "1rem"
  pill: "999px"
spacing:
  xs: "0.5rem"
  sm: "0.75rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
  control-y: "0.625rem"
  control-x: "1.25rem"
  touch: "44px"
  print-touch: "48px"
components:
  button-primary:
    backgroundColor: "{colors.primary-strong}"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.white}"
    rounded: "{rounded.pill}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "44px"
  button-light:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "44px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 0.75rem"
    height: "44px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    size: "44px"
  input-field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.625rem 0.875rem"
    height: "44px"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 1rem"
    height: "40px"
  chip-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 1rem"
    height: "40px"
  surface-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.surface}"
    padding: "1.5rem"
  dialog-sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.surface}"
---

# Design System: SportsTech

## Overview

**Creative North Star: "Category Standard"**

SportsTech is dark athletic commerce played straight: a near-black shop and a calm, dense operations console at the craft level of Nike, adidas and JOOLA. The system is conventional on purpose. Product images, peso totals, order state and the SportsTech logo do the work; the interface supplies confidence through flat charcoal surfaces, precise red actions and condensed uppercase display type.

Provenance matters: the owner chose Category Standard over the rolled direction, and the incumbent dark slate glass world was replaced. This document records the built world, not the old one: no slate glass, blur, glow, gradient chrome or neon belongs in the canon. The permanent brand commitments are the SportsTech logo, the red theme accent, Philippine peso pricing and factual copy for fees, schedules and payment instructions.

**Key Characteristics:**
- Near-black ground with flat charcoal panels and hairline borders.
- One red family for primary action, active selection and PWA chrome.
- Barlow Condensed uppercase display for athletic authority; platform sans for reading, forms and money.
- Tabular peso figures, explicit status labels and visible read-only state.
- Mobile-first commerce with a dense owner console and a 48px print-queue action floor.

## Colors

The palette is a disciplined black-and-red athletic system: red is rare and decisive, while depth comes from charcoal steps rather than glass or glow.

### Primary
- **SportsTech Action Red**: Used for brand accent, action emphasis, active icons, selected count badges and the PWA theme color.
- **Filled Action Red**: Used for filled primary buttons where white text must read cleanly.
- **Deep Action Red**: Used for filled-button hover and active reinforcement.

### Secondary
- **White Pill**: Used for secondary commerce actions that need more weight than an outline, especially post-checkout actions.

### Neutral
- **Near-Black Ground**: The app and storefront background; also the manifest background.
- **Flat Charcoal Surface**: Primary card, panel, sidebar and dialog material.
- **Raised Charcoal**: Announcement bars, toasts and inset notices.
- **Product Well Charcoal**: Product/image wells and thumbnail placeholders.
- **Hairline Divider**: Borders, table rules and panel dividers.
- **Main Ink**: Primary text and active labels.
- **Muted Ink**: Secondary explanatory text and inactive navigation labels.
- **Quiet Ink**: Placeholder text, inactive icons and count metadata.
- **Field Black**: Form input ground.

### Named Rules
**The One Red Rule.** Primary red is action, selection and brand confirmation; it does not wash panels or decorate backgrounds.

**The No Glass Rule.** The legacy `glass-*` names are implementation aliases only; their visual meaning is flat surface, hairline border and no backdrop blur.

## Typography

**Display Font:** Barlow Condensed, self-hosted through `@fontsource`, with Arial Narrow and system sans fallbacks.
**Body Font:** platform sans, using the UI system stack.
**Label/Mono Font:** platform sans with tabular numerals for money and operational counts.

**Character:** Barlow Condensed gives SportsTech the straight athletic category voice: uppercase, compressed, heavy and sometimes italic in hero/sign-in moments. Body copy stays plain and fast to scan; money and counts use tabular figures so totals do not jitter.

### Hierarchy
- **Display** (800, clamp up to the 6rem ceiling, 0.95 line-height): Store hero headlines, completion states and major page titles.
- **Headline** (800, fluid 2rem–4.5rem, 0.95 line-height): Product sheets, print queue references and high-emphasis empty/error states.
- **Title** (700, 1.125rem, uppercase, 0.02em tracking): Section titles, checkout steps and production subsections.
- **Body** (400, 1rem, 1.5 line-height): Reading text, forms, notes and operational descriptions; long copy stays around 65–72ch.
- **Label** (600, 0.875rem, 1.2 line-height): Field labels, chips, compact buttons, nav group labels and status badges.
- **Figure** (600+, tabular): Peso totals, item counts, KPI figures, order references and quantities.

### Named Rules
**The Condensed Authority Rule.** Barlow Condensed is for titles, hero phrases, section titles and KPI figures; it is not body copy.

**The Money Is Data Rule.** Peso prices, counts and order references use tabular numerals and must keep their label or context visible.

## Layout

The storefront uses a max-width 7xl retail frame, a 36px announcement bar, a sticky 64px black header, a photo hero that lands at roughly 312px on phones and 540px on desktop, then a three-fact strip before the product grid. Product listing is two columns on phones, three at small desktop and four at large desktop, with bag and checkout presented as a drawer that becomes a full-height sheet on phones.

The back office uses a 248px desktop sidebar grouped by job, a 64px desktop header, and a scrollable content well capped at max-width 7xl. On phones it switches to a compact header and a fixed 64px bottom tab bar with POS, Orders, Dashboard and Menu; Menu opens the complete grouped drawer. The print queue is a single-column max-width 3xl flow with large job references and thumb-reachable actions.

Spacing is dense but not cramped: controls use 44px minimum height, print controls use at least 48px, panels usually carry 16–24px internal padding, compact rows use 12–16px vertical padding, and section separation is larger above headings than below. Safe-area padding is used for mobile sheets and bottom bars.

## Elevation & Depth

SportsTech is flat by default. Depth is conveyed through tonal charcoal layers, 1px dividers and overflow clipping; shadows are reserved for overlays, toasts, autocomplete lists and sheets. The storefront hero uses a photographic court overlay to make text legible, but gradients are not a chrome or brand effect.

### Shadow Vocabulary
- **Lift Shadow** (`0 12px 32px -12px rgb(0 0 0 / 0.7), 0 2px 6px -2px rgb(0 0 0 / 0.5)`): Toasts and floating menus that must sit above the work surface.
- **Sheet Shadow** (`0 -16px 48px -16px rgb(0 0 0 / 0.8)`): Mobile bottom sheets and drawers.

### Named Rules
**The Flat-By-Default Rule.** Resting surfaces are flat charcoal panels with hairline borders; shadows appear only when a layer floats above the current task.

## Shapes

The form language is blunt athletic retail: rounded enough to be touchable, never bubbly. Controls use 8px corners, product media and choice cards use 12px corners, production notices use 14px, primary panels and dialogs use 16px, and chips/buttons are full pills. Product wells landed as slightly rounded charcoal wells in the build, not the square-cornered intention from the direction contract.

### Named Rules
**The Blunt Athletic Shape Rule.** Large surfaces stay rectangular with 12–16px corners; full pills are reserved for compact actions, chips and icon buttons.

## Components

### Buttons
- **Shape:** Full pill for actions and icon buttons; minimum height is 44px, with 48px in print production.
- **Primary:** Filled Action Red with white text; used for the one forward action in a flow.
- **Hover / Focus:** Hover darkens to Deep Action Red; keyboard focus uses a high-contrast white outline with offset.
- **Secondary / Ghost / Light:** Secondary is transparent with a hairline border; ghost is quiet text over a subtle white hover; light is an ink-filled pill for high-visibility secondary commerce actions.

### Chips
- **Style:** 40px full pills with a hairline border, semibold label and muted ink.
- **State:** `aria-pressed="true"` flips to ink background on ground text. Filter chips always expose their selected state semantically.

### Cards / Containers
- **Corner Style:** Surface panels use 16px corners; product wells and thumbnails use 8–12px corners.
- **Background:** Flat Charcoal Surface over Near-Black Ground, with Raised Charcoal for embedded strips and notices.
- **Shadow Strategy:** No resting card shadow; overlays use the Elevation vocabulary.
- **Border:** Hairline Divider on every panel edge, row separator and table rule.
- **Internal Padding:** 16px for compact mobile surfaces, 20–24px for desktop panels and dialogs.

### Inputs / Fields
- **Style:** Field Black fill, Hairline Divider stroke, 8px radius, 15–16px text and at least 44px height.
- **Focus:** Border shifts to Main Ink and the global white focus outline remains visible.
- **Error / Disabled:** Errors use text plus red-tinted surface; disabled controls reduce opacity and retain a disabled cursor/title when read-only.

### Navigation
- **Style:** Desktop admin uses grouped sidebar labels and 40–44px nav rows; active items use a subtle white wash and red icon, never a red block. Mobile uses a 64px bottom tab bar with four equal targets and red active icons.
- **Storefront:** Header stays black, sticky and logo-led; the bag count bumps once when items are added.
- **Drawer:** The mobile menu uses the same dialog drawer system as the cart: surface fill, border edge and sheet shadow.

### Status, Alerts and Read-Only
- **Status:** Status is always text plus color. Paid/unpaid, fulfillment, print and sync states never rely on color alone.
- **Read-only:** The amber read-only snapshot/maintenance banner is always visible when active, and mutation controls disable through `ReadOnlyContext`.
- **Alerts:** Error, warning and success treatments use tinted borders/backgrounds with readable labels and icons.

### Product Tile and Product Sheet
- **Tile:** Product imagery sits in a charcoal well; the product name is semibold, brand is muted, and price uses tabular numerals. Each tile is a real link to the product (`/p/<slug>`), so it can be long-pressed, copied or opened in a new tab; a plain click opens the sheet in place.
- **Sheet:** Product detail opens in a dialog/sheet with square-ish media, radio-button size/quantity grids, sticky add-to-bag or checkout totals and factual shipping/payment copy. A 44px Share icon button (the Android-style share glyph, Muted Ink like the close button) sits left of the close button in the sheet header. Phones get the system share sheet; computers copy the link and confirm with a toast.
- **Cash on delivery and bulk balls:** The ball sheet carries a Muted Ink line under the tier text — "Cash on delivery isn't available for orders of 21 or more balls. Pay by GCash or bank transfer." — that turns medium-weight Ink at 21+. The bag footer repeats it as a 12px Ink line once the bag holds 21 balls. At checkout the Cash on delivery choice card dims (60%, not-allowed cursor, radio disabled) with "Not available for 21 or more balls" as its detail, GCash is selected for the customer, and a Muted Ink status line repeats the notice under the cards. On the order edit screen a COD order that would grow to 21 balls shows the same red alert as other edit errors and Save stays disabled.
- **LBC destinations:** Checkout uses the city/municipality options from LBC's COD/COP rate selector for origin Makati. A selected destination absent from the source snapshot gets a red alert and cannot be submitted. A muted note clarifies that barangays are not listed and may still need branch pickup or another courier.
- **Ball shipping:** When the owner has set ball shipping rates, the ball sheet ends with a "Shipping for balls" table in a hairline 12px card: a semibold title, one Muted Ink line, then tabular Balls / Metro Manila / Provincial rows ("1–20", "21+") on hairlines. At checkout, each area's choice card shows that area's shipping for the bag. When balls are in the bag, the LBC note and the order summary split the flat fee from "Ball shipping (12 balls)". In Settings, the owner edits the tiers as rows of three fields (From, Metro Manila ₱, Provincial ₱), with a delete icon on added tiers, "Add a tier", and one red "Save rates".
- **Share card:** The shop's link preview (`public/og-image.jpg`, 1200x630) uses the storefront hero's look. Ground on the left carries the logo mark, the italic uppercase Barlow Condensed headline "Shirts & pickleball gear" at the 6rem display cap, the red truck with "Order by Thursday, ships Sunday via LBC", and the domain in Muted Ink. On the right, the court photo fades in from the ground, with the ball clear of the text. Product links preview with the product's own photo.

### Cookie Notice and Privacy Page
- **Cookie notice:** One-time and never modal. On phones it is a full-width Raised Charcoal bar (hairline top edge, Sheet Shadow) stacked directly above the red "View bag" bar, so neither covers the other; on computers it is a 400px Raised Charcoal card in the bottom-left corner (hairline border, 12px corners, Lift Shadow). Below 844px wide the toasts lift above the card so they never overlap it. Muted Ink copy at 14px ends with an underlined "Privacy & cookies" link that never breaks and has a 44px tap area, then a white "Got it" pill and an outline "Turn off" pill, equal halves on phones. Dialogs cover it, and a measured spacer keeps the end of the page scrollable above the phone's bottom bars.
- **Privacy page:** Read mode in the same world: the `/track` header (logo and a "Back to shop" ghost pill), a 34rem column for a 65–72 character measure, the display title "Privacy & cookies" with the updated date in Muted Ink, then sections on hairlines under uppercase Barlow Condensed titles. Body copy is Muted Ink; the one promise ("We never send Meta…") is Main Ink. The Meta cookie state is a sentence in a Flat Charcoal panel beside one outline pill (Turn off or Turn on). The page ends with a white "Back to the shop" pill. "Privacy & cookies" links sit at the right of the footer's bottom row and under the order-complete actions.

### Production / Print Queue
- **Style:** Large Barlow Condensed job references lead each card. Counts sit in divided cells with tabular figures.
- **Targets:** Print actions use at least 48px height, and mobile production actions expand to a two-column grid with the final action spanning full width.
- **Wallet:** The employee's compact "My shirts" panel sits above the job list: a condensed `progress/30` figure (denominator in Quiet Ink) with Balance due set beside it, a 10px Main Ink progress bar on Raised Charcoal (`role="progressbar"`, never red), then a label-over-value stats grid and a full-width "See my history and payouts" pill. Owner rows repeat the counts in the same grid beside Record payout and History pills; payouts use the shared dialog with an explicit "I have paid" confirmation.
- **Queue, Blanks and History tabs:** Print staff switch views with a full-width three-segment pill control under the header (`role="tablist"`, arrow, Home and End keys): the selected segment is a white pill with Ground text, the others Muted Ink on Flat Charcoal. Every panel stays mounted, so typed quantities survive a look at the others. Blanks shows the blank shirt board with a red "Update count" production button (see Blank Shirts), with "Update the count when you take blanks for printing or count the shelf. The owner sees each update." under it, then the Reorder requests panel (see Blank Shirts).
- **History:** One Flat Charcoal panel, newest first, grouped under uppercase Barlow Condensed day labels (Today, Yesterday, then "Thu, Oct 29" in Philippine time) on hairlines. Each entry is a 36px round icon mark (32px on phones), a bold title ("Paid ₱1,000", "3 accepted · 1 sent back for reprint", "Printed 4"), Muted Ink job details (design · size · color, job code, customer) and a right-aligned time. Marks carry the meaning with text: payouts green, sent-back amber, prints and accepted checks neutral. A rework note is quoted. "Show older history" is a pill at the end. The owner opens the same list per operator in a large dialog, with the wallet grid at the top.
- **Payout receipts:** A receipt shows as a 56px rounded thumbnail beside an underlined "View receipt" link (opens full size in a new tab). In the payout dialog, "Receipt (optional)" sits above the confirmation: an "Attach receipt" pill, then a 96px preview with Replace and Remove pills, and a help line saying the employee can open it. In the owner's history, payouts without one say "No receipt attached" in Quiet Ink with an "Attach receipt" pill; staff only ever see "View receipt".
- **Design photo:** Each job shows its product photo in a Raised Charcoal media well (`object-fit: contain`, card corners) with an "Open full size" footer link. It is full-width on the employee's phone and 240px on owner cards; a muted "No design photo" line replaces it when missing.
- **Package label:** The employee sees "Write on package" with the customer's name in a Raised Charcoal block (Label over 1.125rem bold, natural case so it is copied exactly), then the LBC booking number under a hairline. Only the name and booking number are shown to staff; a muted "No name on this order" line asks them to check with the owner.
- **Packages:** The employee's queue groups jobs into one package per order, in first-in, first-out order. Each package is a Flat Charcoal header (the package label, a text status chip — To print, Awaiting owner QA, Problem reported or Ready to pack — a tabular summary such as "5 shirts · 3 to print · 1 awaiting QA" and the design list in Muted Ink) with a 48px "Show N jobs" pill whose chevron turns when open. The unchanged job cards sit below the header on a 1px hairline rail, never nested in a second card. Packages start collapsed like Orders, open by themselves for a search or when only one is shown, and keep typed quantities while closed. A toolbar holds the "Show jobs" filter and a "Find customer, booking number or design" search; an amber line warns when two packages share a name.
- **Owner line picker:** Waiting shirt lines are grouped by order, oldest first (customer name, then order number, order date and shirt count) in Raised Charcoal cards with hairline rows: checkbox, 56px media thumbnail, design and variant, quantity. Selected rows get a subtle white wash, never red. A divided summary bar ("3 lines · 4 shirts selected") holds Clear and the single red primary action.
- **Accept all QA:** When printed shirts from fully printed packages await QA, a Flat Charcoal panel above the job list states the total ("5 shirts printed across 2 jobs, all from fully printed packages") beside one red "Accept all" pill, with a collapsed hairline list of the jobs (job code, design, customer, count). A confirmation dialog states the count and that rejections belong on each job's own quality check. Below a hairline, "Printed, not ready for QA" (hourglass, uppercase heading) lists each order whose package isn't fully printed: customer and order number, then "2 printed · waiting for 3 shirts still to print", with any shirt line not yet in the queue named in amber. A job card in that state replaces its QA form with the same reason under "Owner quality check".
- **Held jobs:** A held card names why it is held in a notice under the instructions: a neutral one when an order edit left the shirt unchanged, a red one when the shirt changed ("On the order now: Club Crest Tee · Black · L ×3") or left the order. Below it, "Clear the hold" holds only the actions that can work, in one row (stacked full width on phones), with the primary first: "Keep this job" (red) for an unchanged shirt; a preselected "Shirt now on the order" select with "Prepare revised job" (red) for a changed one; and "Retire job", an amber outline pill, or the red primary when it is the only action. An optional "Note for the job history" sits above the actions; no action waits on typing. A re-release form shows only for jobs held for another reason.

### DTF Sheets
- **Layout:** An owner-only Stock tab. Phones read top to bottom: On the sheet, Preview, Designs. Computers put those two panels on the left and the preview in a sticky column on the right (up to 32rem), filling the height under the header. Both columns start level. The page clears the phone's tab bar with its own bottom padding.
- **On the sheet:** The panel lays out by its own width (a container query). At 36rem and wider (large computer screens, tablets), one hairline row per pick sits under a Design / Width (in) / Height (in) / Copies header row: a 48px film thumbnail, the name (up to two lines), width and height fields, a copies stepper and a delete icon button. Field labels and units stay for screen readers and the header. In a narrower panel (phones, smaller computer windows) each pick stacks the same parts under its name and printed size in Muted Ink, with visible labels and "in" in the fields. Width and height are linked by the design's shape: the field being typed in keeps what was typed, the other shows the worked-out size, and a size past the gallery's limits turns the field red and changes nothing. "Sheet settings" is a collapsed row summarizing "22 × 39 in · 0.25 in margin · 0.5 in gap". An empty sheet offers an underlined "Add designs from your gallery" button that scrolls to the Designs heading and focuses it. Units always sit on a non-breaking space ("2.8 in", "1 m").
- **Preview:** The header leads with the film needed as a Barlow Condensed figure ("4 m") beside "of film · 4 sheets" in Muted Ink. There is one red download: "Download PNG" for one sheet, "Download all 4 sheets" for more, none when the sheet is empty. More than one sheet adds a pager (chevron icon buttons around "Sheet 2 of 4") with an outline "Download sheet 2" pill. Below it, Fit / 2× / 4× zoom chips and a "Cut guides" ghost toggle.
- **The sheet:** Drawn to scale on a 16px checkerboard (`.dtf-film`, Quiet Ink and a slightly darker step) that reads as clear film, so it is never mistaken for a printed white. Inch rulers on Raised Charcoal run along the top and left; ticks fall every inch (and every half inch when there's room), with numbers every 1, 2, 5 or 10 in depending on scale. Dashed Ground cut guides mark the straight cuts and are screen only. Selecting a print gives it a Ground outline (the global white ring stays for keyboard focus) and names its size and position under the sheet, above a tabular line ("54 prints · smallest gap 0.74 in · 50% of the film printed") and a Quiet Ink note on the file (PNG at 300 DPI, clear background, pixel size, one file per sheet, guides not printed). On a phone with nothing to show, a short film strip with a Raised Charcoal pill replaces the empty sheet.
- **Export progress:** "Making sheet 2 (1 of 4)…" over a 10px Main Ink bar on Surface (`role="progressbar"`, never red), with a Stop pill. A toast confirms the saved files.
- **Designs:** No nested cards. Each design is a 12px-corner film thumbnail (artwork contained with padding), with a "×5 on the sheet" Ground pill in the corner that bumps when the count changes, then the name, its saved size, a white "Add" pill and a pencil icon button. "Upload SVGs" is an outline pill in the panel header. The upload dialog reviews each file in a row (thumbnail, name, linked width and height fields, and amber warnings for live text, embedded images, anything removed, and a size wider or taller than the sheet). The edit dialog resizes the same way. Files that aren't SVG are named in an amber notice with how to fix them.

### Expenses
- **Subscriptions:** A Flat Charcoal panel between the totals strip and Expense History. Its header pairs the "Subscriptions" title (repeat icon) and the monthly total in Muted Ink ("About ₱599 a month" when yearly ones are spread over twelve) with an outline "Add subscription" pill, so "Add Expense" stays the screen's one red action. Hairline rows, soonest charge first: the name, "Monthly on the 11th · Next Dec 11, 2026" in Muted Ink, the category (and Downtown Dinks) badges, the charge in tabular red with "a month" or "a year" in Muted Ink, then pencil and calendar-x (Stop) icon buttons. With none, one Muted Ink line says what to add.
- **Subscription dialog:** Name; Each charge and Repeats; First charge and Category side by side on wider screens; Assign to. A Raised Charcoal summary under the fields restates the charge and schedule, then what saving does ("Today's charge goes into Expenses when you save. Next: Dec 11, 2026."). Editing disables Repeats and First charge and says why: the schedule stays as saved.
- **Where a record came from:** Expense rows the app wrote carry a neutral badge beside the creator's: "Staff payout" (banknote) for a payout recorded under Production, which can't be edited or deleted there (disabled icons with the reason as their title), and "Subscription" (repeat) for a subscription's charge.

### Blank Shirts
- **Board:** One Flat Charcoal panel (capped at 56rem on the owner's screen): a header with the section title ("On the shelf" for the owner, "Blank shirts" on `/print`) over "51 shirts · updated today at 11:09 PM by Sam" (Philippine time; "yesterday at…", then "Nov 3 (8 days ago)"; "by you" for your own count, "by the owner" for the owner's), and the red "Update count" pill beside it (full width on phones; on `/print` the 48px production button). An optional note sits under a hairline ("Note:" in Main Ink). Then a fixed-layout table: a Color column (12px catalog swatch, dashed when the catalog has none, and the name, wrapping), XS to 2XL and Total in tabular figures, a bold "All colors" footer row on Raised Charcoal. Zero counts read "0" in Quiet Ink so stocked sizes stand out. Column widths follow the board's own width (a container query), so the print queue's narrower column and a phone both fit without sideways scrolling.
- **Count dialog:** "Enter blank shirt count" (first time) or "Update blank shirt count", large dialog or phone sheet. One hairline row per color: swatch and name, six centered numeric boxes (placeholder "0", empty means none), an X to remove it. Wider screens line the boxes up under one XS–2XL header; phones put a size label over each box and the six boxes in one row under the name. Below: "Add a color" (a field suggesting the catalog colors, which also takes a typed name, and an outline Add pill), then "Note (optional)" with "The print staff see it with the count." (staff: "The owner sees it with the count."). The footer keeps a live "51 shirts · 3 colors" tally beside Cancel and the red "Save count". A first count starts from the colors the shop's shirts use, most-used first; later counts start from the board. On `/print` the same dialog has 48px boxes, buttons and remove targets. If someone saves a newer count while it is open, an amber notice with an alert icon sits above the footer ("Sam saved a count today at 2:14 PM while you had this open. Your numbers are still here: replace it with yours, or cancel to keep it."), the typed numbers stay, and Save becomes "Replace with my count". The same notice says when the count it started from was deleted ("The count you started from was deleted while you had this open. Your numbers are still here: save them, or cancel."), or when a save was refused and the newer count couldn't be loaded ("…Check your connection, then save again."). While a save is in flight the dialog holds still, so the count just saved never reads as someone else's.
- **Empty:** "No count yet" in the same panel with one line on what to do and the red "Enter the count" pill; on `/print`, the dashed production empty state with the same heading, "Count the blank shirts on the shelf and enter them by color and size. The owner sees the same board." and the production "Enter the count" button.
- **Reorder requests (print staff):** Under the board on `/print`, a Flat Charcoal panel titled "Reorder requests" over "Running low on blank shirts, film or ink? Tell the owner what to order." with the red 48px "Request reorder" production button (package-plus icon; full width on phones; disabled with its reason as the title when offline or read-only). Below a hairline, the 15 newest requests, newest first: a status pill ("Waiting for the owner" amber, "Ordered" green, "Not ordering" neutral) beside "Sent today at 2:14 PM by you" (or the sender's name, then "· answered …"), the shirt rows (swatch, "Sypik · Black", then "M 10 · L 12" in tabular Secondary Ink), supplies as "DTF film roll × 2", and the note. No requests yet reads "No requests yet. Requests you send show here with the owner's answer."
- **Reorder dialog:** "Request a reorder", large dialog or phone sheet, with "List what's running low. The owner sees it under Supplier Order and copies it for the supplier." Two condensed section titles: "Blank shirts" lays out like the count dialog (swatch and "Brand · Color", six centered 48px size boxes, an X), added from a brand select (only when the shop has more than one brand), a color field suggesting the catalog colors and an outline Add pill; "Other supplies" lists a name, a centered "How many" box and an X, added from a field suggesting names asked for before. Enter in either add field adds the row and focuses its first box. Then "Note (optional)". The footer keeps a live "24 shirts · 2 supplies" tally beside Cancel and the red "Send request" ("Sending…" with a spinner). A request needs at least one shirt or supply; problems read in Light Red under the form, and the typed request stays when a send fails.
- **Reorder inbox (owner):** At the top of Supplier Order, only when there are requests: a Flat Charcoal panel titled "Reorder requests from print staff" over "2 open · 24 shirts · 2 supplies" (or "Nothing waiting. New requests from the print queue show here."), with an outline "Copy all open (2)" pill when more than one is open. Each open request shows the amber "Waiting for the owner" badge, "Sam · today at 2:14 PM · 24 shirts · 2 supplies", the supplier message in a Well-colored monospace block exactly as it will be pasted ("Sypik - Black" over "M - 10" lines, then "DTF film roll - 2", groups apart by a blank line), and the note; beside it on wide screens (under it on phones) the red "Copy for supplier" pill, the green-outline "Mark ordered" and the ghost "Not ordering". Answered requests (up to 10) fold into a closed "Answered requests (N)" disclosure with their badge and when they were answered.
- **Menu count:** Supplier Order carries a small red pill with the number of open requests in the sidebar and the phone menu (with screen-reader text "N open reorder requests"); on phones the Menu tab shows a red dot while any request is open.

### Customer Emails
- **Surface:** Order emails ("We got your order", "It's on its way") are a light variant of the brand, because mail apps invert or strip dark designs unpredictably: a Ground (#0b0b0c) header band with the white-and-red logo mark, then a white 560px card with 16px corners on a #f4f4f5 page. Body text is #18181b, secondary text #52525b and hairlines #e4e4e7; these light-mode neutrals exist only here, for contrast on white.
- **Type:** Headings are uppercase Barlow Condensed 800 (loaded from `/fonts/` where the mail app allows web fonts, otherwise Avenir Next Condensed, Arial Narrow or Roboto Condensed) at 32px, section titles 18px; body is the platform sans at 16px, labels and the footer 14px. No eyebrow above the heading; the order number sits in the opening sentence and never breaks across lines.
- **Content:** Items with tabular totals, then Payment and Ship to as label/value rows. The LBC tracking number is a 32px condensed figure in a hairline card with one red "Track on LBC" pill (another courier's saved link gets a "Tracking" label, the order page's "courier's tracking link" sentence and "Open tracking link" instead); "View your order" is the only other call to action. Every value is HTML-escaped and every email has a plain-text part.

## Do's and Don'ts

### Do:
- **Do** keep SportsTech on Near-Black Ground with Flat Charcoal Surface panels and Hairline Divider rules.
- **Do** reserve Filled Action Red for the primary action, selected icons/counts and theme chrome.
- **Do** use Barlow Condensed uppercase for page titles, KPI figures and hero headlines, with platform sans for everything else.
- **Do** show peso pricing and order totals as tabular figures with clear labels.
- **Do** keep the amber read-only banner visible and disable every mutation control through the read-only context.
- **Do** respect reduced motion globally and keep focus rings, text selection, caret color and scrollbars themed.
- **Do** maintain minimum 12px text, 44px touch targets and 48px print-queue targets.

### Don't:
- **Don't** revive the discarded slate-glass look: no decorative glass, backdrop blur, glow, neon or gradient chrome.
- **Don't** use color as the only status indicator; every state needs visible text.
- **Don't** invent testimonials, ratings, sales claims or brand photography standards not supplied by the product truth.
- **Don't** use system display faces as the display voice; Barlow Condensed is the self-hosted display face.
- **Don't** add kickers, eyebrow labels, generic icon-card page scaffolds or gradient text to future surfaces.
- **Don't** turn the synthetic fixture imagery from review screenshots into a photography rule.
