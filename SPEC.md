# PettyHomes HQ — Spec

**Status:** approved by the owner 2026-10-13. Changes go through pull requests that update this file.
**Source of truth for behavior.** The clickable mockup (`mockups/index.html`, published at
https://claude.ai/artifact/Eo9TfrwXfjGPyfV1wTKq5J) shows the agreed screens; where the
mockup and this file differ, this file wins. Background: `docs/fub-review.md`,
`docs/checklist-research.md`. `PLANNING_NOTES.md` is superseded by this file.

---

## 1. Purpose

A private CRM and transaction-coordination app for Petty Homes (Luke Pettersen, Twin Cities,
~50 closings/year). It replaces Follow Up Boss (FUB), TickTick/Google Tasks and the Master
File spreadsheet, and ties into the pettyhomes.com Google Workspace.

Principles:
- **Enter things once.** Deal numbers live on the purchase agreement, not in three places.
- **Owner-configurable.** Stages, templates, forms, fields, tags, lists and menus are
  settings, not code.
- **Simple over clever.** Few stages; the step-by-step work lives in checklists.
- **Nothing is lost.** Soft delete, activity log, backups, export.
- **Private.** Only pettyhomes.com accounts get in; permissions enforced on the server.

## 2. Users and roles

- Users today: Luke Pettersen (owner, Admin) and Alyssa Chakiton (Assistant). More users can
  be invited from Admin.
- Roles are editable in Admin. Default permissions:

| Permission | Admin | Assistant |
|---|---|---|
| See commissions (amounts, %, BAC) | ✓ | ✓ (owner decision 2026-10-16) |
| Delete people and deals | ✓ | — |
| Manage users and roles | ✓ | — |
| Edit task templates | ✓ | ✓ |
| Edit text and email templates | ✓ | ✓ |
| Export data | ✓ | — |
| Send texts | ✓ | ✓ |

- Permissions are checked **on the server** for every read and write. A user without
  "See commissions" never receives commission values from the API, not just hidden in the UI.
- The owner account can't be removed or demoted.

## 3. Stack and hosting

- **Code:** GitHub, repo `lukepettersen/pettyhomeshq`.
- **App:** Next.js (App Router) + TypeScript + Tailwind, hosted on **Railway**.
- **Database:** PostgreSQL on Railway, accessed through Prisma with versioned migrations.
- **Sign-in:** Auth.js with Google, restricted to `@pettyhomes.com` (Workspace "Internal"
  OAuth app).
- **Background jobs:** a worker service on Railway (pg-boss queue + scheduled runs) for
  date-based tasks, reminders, notification emails and backups.
- **Files:** private S3-compatible bucket (Railway storage bucket if available, otherwise
  Cloudflare R2). Downloads use short-lived signed links.
- **Domain:** `hq.pettyhomes.com` (or similar), HTTPS.
- **Timezone:** America/Chicago. Contract deadlines are stored as dates (no time).
- **Environments:** production plus a Railway preview environment per pull request.

## 4. Security and privacy

- Google sign-in only, `@pettyhomes.com` only; no passwords stored. Owner and assistant turn
  on Google 2-step verification.
- **Staying signed in** *(2026-10-14)*: the sign-in page has **"Keep me signed in on this
  device"** (ticked by default since 2026-11-24, owner: "we keep getting logged out every morning"). Ticked: that browser stays signed in up to 400 days (the
  browser limit). Unticked: signed out 12 hours after signing in. Removing or disabling a
  user in Admin still locks them out immediately on every device.
- Secrets (Google client, Twilio, storage, Anthropic, database) live only in Railway environment
  variables. Never in code, never in chat, never in the repo.
- Every write is checked against the user's role on the server.
- **Activity log:** who created, changed or deleted what, when (people, files, PAs, tasks,
  settings) **Admin → Activity** *(owner request 2026-10-27; owner only)* shows it a day at a time, for everyone
  or one person (Earlier day / Later day), with a count by kind (contacts, tasks, emails, texts…) and links to the
  contact or task. Message text is never in it.
- **Trash:** deleting a person, file or contract moves it to Trash for 30 days, restorable by
  an Admin; then permanently removed.
- **Backups:** nightly database backup kept 30 days, plus a nightly export to the owner's
  Google Drive once Google is connected. Restore steps documented in `docs/ops.md`.
- **Export:** Admin can download all people, files and tasks as CSV anytime. The People export splits the mailing address into Street, City, State and ZIP; **Mailing list** (next to "Export
  these … to CSV" and in the bulk bar) downloads just mailing name + mailing address in parts for direct mail, leaving out
  people without an address (owner request 2026-11-02). The "Address" column is labelled "Mailing address".
- Uploaded files are private; links expire.
- HQ doesn't store SSNs, bank account or wiring details.
- Google access asks for the smallest scopes needed (see §12).
- Dependencies kept current; `npm audit` clean on each release.

## 5. App layout (all pages)

- **Top bar:** logo + "Petty Homes HQ", then tabs in this order:
  **Whiteboard (owner only) · Tasks · Messages · People · Pipeline · Tools ▾ · Admin** (owner 2026-11-02; the order is set in Admin → Top bar, for everyone). On a phone the first four tabs share the width (Whiteboard shows as "Board") and the rest (plus the Tools links) are under **More ▾**; the header shows just the logo and "HQ" so search, mic, bell and Sign out fit beside it, and a notification **bell** on
  the right.
- **Search on phones** *(owner request 2026-10-19)*: a magnifier in the top bar opens a full-width
  search bar (recent contacts first, results as you type).
- **Recent contacts** *(owner request 2026-10-15)*: clicking the empty search box lists the
  last 5 contacts opened on this device (from search or their page).
- **Search from anywhere** in the top bar: matching people drop down as you type (name,
  phone or email); Enter opens the highlighted person; "See all results" opens People.
- **After an update** *(2026-12-05)*: a tab left open while a new version is deployed reloads itself on its next click (Next.js `deploymentId` from Railway). If a page still errors because it is out of date, it shows "HQ was just updated" and reloads once (at most once a minute); a dropped connection ("network error") shows "Reconnecting…" and reloads the same way; any other error shows "This page hit a snag" with Reload, Try again and an error code to send Luke.
- **Admin → Problems** *(owner only, owner request 2026-12-06)*: every error screen someone sees is sent to HQ (saved in the browser and sent on the next page load if the connection was down) with the page address (no query), the error wording (emails/phone numbers removed), device, and whether it reloaded itself. HQ also records errors on the server (matched to the person's screen by error code) and each server start, compared with a once-a-minute heartbeat (time, memory, version) to tell an update from a restart on its own, how long HQ was down and the memory used just before. Each entry gets a likely cause in plain words (connection dropped, no internet, page out of date, HQ updated, HQ restarted on its own, error on HQ's server, error in the page) and what to do; a summary line says what is causing most of the trouble and for whom. 7 days by default (Today / 30 days); updates hidden unless "Show updates too". Kept 30 days.
- **Tools ▾:** dropdown of external links the owner adds in Admin → Tools menu (name + link).
  Opens in a new tab. Empty state: "+ Add a tool". Links must be http:// or https://.
- **Bell:** @mentions for the signed-in user, unread count, "Mark all read"; clicking one
  opens that person.
- Side menus stay on screen as you scroll.
- **Save rule:** editing that changes settings or records uses explicit Save / Cancel:
  - Admin: an "unsaved changes · Discard / Save changes" bar.
  - Contact cards: Edit → Save / Cancel.
  - Task details: changes wait for Save changes / Cancel; Cancel always closes the task (throwing away unsaved changes); switching away or × asks to save first.
  - Deal forms, stage editing, Tasks list arrangement: Save / Cancel.
- Two-step confirm ("Click again to delete") on every delete.
- Times always show on a 12-hour clock in Central time (e.g. 8:00pm), never 24-hour.
- Branding per Petty Homes Visual Guidelines: Clean Moss `#727755`, Misty Gray `#e2dbcf`,
  Mint Tulip `#aac1a1`, Burnt Charcoal `#383232`, Close to Coral `#cc7855`, Rabbit Gray
  `#bbbbb3`; Mukta Mahee font; P-house logo.
- Desktop first; works in a phone browser. A phone-friendly contact page and Today view are
  a Phase 1 item *(decided, §17)*.
  On a phone the contact page shows contact info, then scheduled texts & emails (when any), then Tasks, then Timeline, then the other
  cards; the Tasks sidebar becomes a row of chips and task details open full screen.

- **Home-screen app** *(2026-10-14)*: "Add to Home Screen" gives the white house mark on moss,
  the name "HQ", and opens full screen (web app manifest + Apple touch icon). The icon opens the page you were on
  when you added it, e.g. Tasks (owner request 2026-10-26). Tasks remembers its view (Today, Upcoming, a list) and
  Everyone / Me / teammate on each device, so it reopens exactly as it was left (owner request 2026-10-27).

### Whiteboard *(owner request 2026-11-02; owner only)*

- A private board for the owner (others don't see the tab; the page sends them to Tasks). **+ Sticky note** in 5
  colors (a color swatch recolors the selected note), **+ Text** for big marker-style writing, **+ Person** searches HQ
  and puts the name on the board as writing that opens their contact. Click to type (or open a name); press and drag
  a name, text or note itself (or its ⠿ grip / top bar) to move it, and a plain click still types or opens; drag the
  corner square to reshape a note or a text box (text wraps inside it); left / center / right buttons line up the words
  in picked notes and text; **B / I / U** (or ⌘B / ⌘I / ⌘U) make words bold, italic or underlined (the selected words,
  else the line you're on; with items picked and not typing, the whole item) and **• / 1.** make bullet or numbered
  lists (Enter continues the list, Enter on an empty item ends it), owner request 2026-11-02: kept in the text as
  **bold**, *italic*, __underline__, "• " and "1. ", shown formatted except in the note or text you're typing in;
  the **text size** box (− [size] +, Google Docs-style sizes 6, 8, 10, 12, 14, 16, 18, 20, 24 … 120; owner request
  2026-11-03) sets the size of everything picked, sticky notes included (notes start at 24); a sticky note **grows
  taller to fit its words** and never shrinks by itself (saved with the next Save); × twice removes. **Pick several** with ⌘/Ctrl/Shift-click
  or by dragging a box on an empty spot, then move them together (they keep their layout), resize, recolor, align, or
  remove them (Delete key or Remove, asked twice); Escape unpicks. **Group** keeps picked items together for good (saved
  with the board): clicking or dragging any one grabs the whole group; ⌥ (Option)-drag moves just one; **Ungroup** splits
  them again. The "N picked" bar floats over the top of the board so the board never shifts while clicking. New items go in the first open spot on screen. The
  board is exactly the size of the screen and never scrolls; zooming the browser out gives it more room (items keep
  their size, so they look smaller), owner 2026-11-02. It is the same board on the computer and the phone; a smaller screen shrinks the whole board so everything placed on the computer still shows (owner 2026-11-02). Changes save only with **Save** (or ⌘S); "Unsaved changes" shows
  until then, **Cancel** goes back to the last save, and leaving the page with unsaved changes asks first (AppSetting
  "whiteboard:<userId>", up to 300 items); stats from the MASTER FILE are left for later.

## 6. People

### 6.1 Person record
- Name (supports couples: "Sam & Lena Ortiz" / "Sam Ortiz & Lena Brooks"; both names
  searchable), mailing name.
- Phones and emails: any number, each with a label (Mobile, Work, or the person's first
  name for couples). Indexed for matching texts and emails.
- Address.
- **Stage** (lead stage): Sphere, Past Client, Lead, Industry Partners, Passive Marketing,
  Archive, Trash. Editable in Admin.
- **Follow-up frequency**: none / every 7, 30, 60, 90, 180 days. Editable list. Separate
  from stage.
- Source (editable list: Sphere, Sphere Referral, Website, Zillow Preferred, Open House, Sign
  Call), Referred by, Assigned to.
- Tags (add/remove; editable list in Admin).
- **Important Dates:** birthdays (any number; "Whose" + date picker) and homeiversary (date
  picker; set automatically when a buyer-side contract closes). Shown as "Sam's birthday ·
  Oct 20 · in 8 days".
- Custom fields (defined in Admin; types Text, Number, Date, Dropdown, Checkbox), shown in a
  "More details" card. Phase 1 covers people; deal fields come with Phase 2.
- Created date, last contact (computed from notes, calls, texts, emails).

### 6.2 People page

- **Look** *(owner-approved mockup 2026-10-30; columns, filters, collections and lists unchanged)*: compact rows with an
  initials circle, the phone under the name, stage as a colored label, a dot on Last contact/call/text/email (green
  within 30 days, yellow 31–90, gray older or never), a red "Due" on follow-ups that are due, tags on one line (+N),
  light dashes for empty cells, a header row that stays put while the list scrolls, "Showing 1–100 of N", export and
  pages at the bottom of the table, and the bulk bar floating at the bottom of the screen. Hovering a row shows
  **Call / Text / Email**; Text and Email open the contact with that composer open (`?compose=text|email`). The search
  box has a magnifying glass. **Filters**: added filters are chips with × (and Clear all on All people); + Add filter
  opens a small pop-up with the same fields and conditions, a search box for long option lists, and options as pills
  to tap ("2 picked").
- **Automatic marker** *(owner request 2026-12-22)*: a text HQ sent on its own shows a small chip after its time and
  status: **⚡ Mass text**, **⚡ Automatic** (checklist step), **⚡ Scheduled** or **⚡ Event reminder**. Texts typed and
  sent right away have none. Texts sent before this change are marked once by matching them to the scheduled text, mass text or checklist step
  that sent them (texts that can't be matched stay unmarked). (`TextMessage.auto`, `src/server/autoMarker.ts`.)
- **Messages on a phone** *(owner request 2026-11-02)*: like iPhone Messages: a folder menu (Inbox / Unread /
  Scheduled / Archived) and a compose button at the top, a big title, a rounded search, conversations with a blue dot
  for unread, two-line previews and ›. A conversation opens full screen with ‹ back, the person in the middle (tap for
  their contact), Call and ⋯ (Archive, Delete); blue and gray bubbles; the message box is one rounded line with the
  buttons under it (type "/" for a template).
- **People list on a phone** *(owner report 2026-11-02)*: cards instead of the table: full name, phone, then up to four
  of the list's columns as a short line; Call and Text buttons on each card; **Select** shows checkboxes for the bulk
  bar, which is one swipeable row. Columns is computer-only. **Tasks on a phone**: one "List: <name> <count> ▼" button
  opens every list with its count (and + New list) instead of a row to swipe; Edit columns is computer-only. Background drops of the in-browser phone line no longer
  show a pop-up (they reconnect on their own; still logged in Admin → Integrations).
- **On a phone** *(owner report 2026-11-01)*: collections and lists fold into one "List: <name> ▼" button above the
  people; picking a list closes it and shows that list. Rows are bigger to tap, ⋯ is always visible, and drag to
  reorder is off on touch screens (⋯ → ↑/↓/Move to… instead). The search box gets its own row.
- Left: **All people**, then **collections** containing **smart lists** (saved filters).
  - Smart lists: filter builder with fields Stage, Tag, Source, Deal status, Follow-up,
    Last contact (more/less than N days), Due for a touch, Assigned to, **Has an upcoming
    task (yes/no)** *(new)*.
  - *(2026-11-24)* **Upcoming task assigned to** "has none for / has one for" a teammate (or Nobody): e.g. "No upcoming
    task for Luke" lists people with nothing coming up for Luke, even if Alyssa has tasks for them. Upcoming = open,
    due today or later (the same as "Has an upcoming task").
  - *(2026-10-29)* **Pipeline status** "is any of / is none of": any buyer stage, seller stage or Under Contract
    column (a deal under contract counts in its column, not its old stage), or "No open deal".
  - *(2026-10-14)* More specific filters: Stage / Type / Source / Assigned to (incl. Nobody)
    "is any of / is none of" (several at once); Tags "has any of / has all of / has none
    of"; **Last call, Last text, Last email** and Last contact (any) more/less than N days (*owner 2026-11-06*: Last call / Last text / Last email count the **owner's** calls, texts and emails only — sent by the owner, or received on the owner's HQ number or Gmail; a teammate's count only toward Last contact. Each call/text/email on the timeline records whose number or Gmail it came in on; past ones were filled in from the phone records, and older incoming emails and Follow Up Boss imports with no author count as the owner's. Last text dates a teammate's text had moved were reset to the owner's latest text)
    or never; Added to HQ; Birthday / Homeiversary in the next N days; Has an email / phone / address (yes or no: any address on the contact; owner request 2026-12-08).
  - **Columns** *(2026-10-14)*: each smart list (and All people) picks and orders its columns
    from Stage, Type, Company, Phone, Email, Last contact/call/text/email, Follow up, Tags,
    Source, Assigned to, Address, Mailing name, Next birthday, Homeiversary, Added. Click a
    column header to sort (a **Next task** column, owner request 2026-11-02, shows each person's soonest open task with Overdue / Today / its date, and sorts soonest first); click it again to flip the order (A–Z then Z–A, newest then oldest; blanks stay last; owner 2026-10-29). Drag a header's right edge (a thin divider that turns coral) left or right to resize it, e.g. to fit full names (double-click resets); widths are
    remembered per list in that browser.
  - Change filters, then Save changes / Save as new list / Reset.
  - *(2026-10-14)* Lists show **100 people per page** (Previous / Next); sorting is by column
    header over the whole list; "Select all N" selects everyone matching. Opening a contact
    from a list keeps its place: **← Back** returns to that list, page and sort, and
    **‹ Prev / Next ›** (with "12 of 6,904") steps through the people in it — still from
    the same spot if the person just dropped out of the list (e.g. texted, so no longer due).
  - Lists and collections: create, rename, duplicate, delete, **drag to reorder or move
    between collections**, plus a ⋯ menu (rename, ↑ ↓, Move to…, Duplicate, Delete).
  - Default collections seeded once: Clear Daily, Sphere, Leads, Mailing Lists, Partners.
- Table: name, stage, last contact, follow-up, deal, tags, source; sort by name / stage /
  last contact; search box.
- Bulk actions on selected rows (Add tag; **Remove tag** picks from the existing tags, and both say how many people
  changed, owner request 2026-10-27): Add tag, Change stage, Set follow-up, Assign, Export,
  Delete, **Email** *(owner request 2026-10-20)*.
- **Mass text (Text)** *(owner request 2026-11-06, for events)*: select people, then **Text**. One text per contact
  from your HQ number; a contact with two or more numbers (a couple) gets **one group text** with all of them (with
  group texts off in Admin → Integrations, just their first number). Write it or pick a text template; merge fields
  fill in per contact ({first_name} gives a couple both names); optional flyer photo; **Preview** shows it for the first
  person. HQ adds "Reply STOP to opt out." at the end. It skips anyone tagged Text Unsubscribed or with no phone (and
  checks again right before each send). Sent in the background by the minute timer, **one every 1–2 minutes at
  random, 9am–7pm Central only**, and stops for the day at your daily text limit (texts you send by hand count too),
  picking up at 9am the next day, so a big list takes a few days (the pop-up estimates how many). Each send goes on
  the contact's timeline and Messages; replies come in as normal threads. **People → Mass texts** lists your mass
  texts with progress, skipped and didn't-send counts, and **Stop** (two-step); one mass text at a time per number.
  Write links out in full (carriers block short links). The owner's Twilio campaign covers marketing (owner 2026-11-06).
- **Mass email (Email):** up to 1,000 people at a time. Pick **what kind of email it is** (owner request 2026-11-02;
  the kinds are edited in Admin → Email templates, default Monthly newsletter, Events & invites, Market updates), pick a
  template or write it (merge fields fill in for each person), preview as the first person gets it, then **Send to N**
  (two-step). Each person gets their own email from the connected Gmail (never CC/BCC). **HQ sends it in the
  background** (owner report 2026-11-02: a send from the browser stopped at 55 of 241 when HQ restarted): about 40 a
  minute on the minute timer, so the box, the page or the computer can be closed and an update doesn't stop it; the box
  shows progress and **Stop sending**, and People → Mass emails shows sends still going. When Gmail says slow down, HQ
  waits a minute and carries on; sending the same mass email again within 24 hours skips everyone who already got it
  (owner request 2026-10-27).
  It goes on their timeline. Skipped: no email address, tagged Email Unsubscribed, Unsubscribed or Bounced, or
  unsubscribed from **this kind** ("Unsubscribed: <kind>"). Every email ends with the business mailing address (asked
  once, remembered) and an **Unsubscribe** link: a public page where they tick the kinds they don't want (the kind of
  the email they came from starts ticked) or **All emails from Petty Homes**, then press Unsubscribe (so link scanners
  can't trigger it). All tags them **Email Unsubscribed**; a kind tags them "Unsubscribed: <kind>" (texting isn't
  affected either way), noted on their timeline. People who unsubscribed before 2026-11-02 stay unsubscribed from all.
- **Who didn't get it** *(owner report 2026-11-23: 417 selected, 345 sent)*: two contacts with the same address get one
  email (the second is skipped as "Same email as …"). The send box shows each skip reason with a count and **See who's
  skipped** (names and why) before sending; **People → Mass emails** lists the last week's sends ("Sent to N of M who
  could get it", how many were selected) with **Who didn't get it** (no email, unsubscribed/bounced tag, same email as,
  already got it in 24 hours, didn't send and why). A send that **stopped** (e.g. Google disconnected) has **Resume**,
  which carries on with whoever hasn't got it. The 24-hour rule only skips people who got it from an earlier send.
- **Attachments** *(owner request 2026-10-21)*: **📎 Attach file** on mass emails and the timeline Email
  tab (PDFs, Word/Excel, images; up to 10 files (owner request 2026-11-30, was 5), 24 MB total, owner request 2026-11-10; Gmail allows 25 MB). Files upload once to the private file
  storage and go with each email; the timeline notes the file names. Needs File storage connected.
- **Open tracking (mass emails only)** *(owner decision 2026-10-21)*: each mass email carries a tiny image;
  the first load marks it **Opened** (shown under that email on the contact's timeline, else "Not opened
  yet"). **People → Mass emails** lists each send with "N of M opened" and who. One-to-one emails are never
  tracked. "Opened" means probably read (iPhones can load it on their own; blocked images never count).
- **Add person:** first/last, phone, email, optional second person, stage, source (picking the
  Industry Partners stage also asks Type and Company, §6.4). Calls are
  booked afterwards from the contact page (Appointments → + Book), owner decision 2026-10-14.

### 6.3 Contact page (3 columns)

Scrolling *(owner request 2026-10-29, like Follow Up Boss)*: the whole page scrolls together; each side column
scrolls with it until its last card is on screen, then stays put while the middle keeps scrolling.
- **Back link** returns to where you came from (People, Tasks, Messages or Pipeline) and that
  tab stays highlighted.
- **Left:** contact info card, Details (stage, follow-up, assigned, source, mailing name),
  Tags, Important Dates. Each card has Edit → Save/Cancel. **One field at a time** *(owner request 2026-10-28, like
  FUB)*: click any Details value (stage, follow up, assigned to, source, referred by, mailing name, kids, type,
  company) or the ✎ after a phone or email to change just that one in place, in one slim box with a small ✓ (or
  Enter) to save and ✕ (or Escape) to cancel; one field is open at a time. Details has no whole-card Edit any more;
  the contact info card keeps Edit for the name and adding numbers, emails and addresses. **Referred by links to a
  contact** *(owner request 2026-12-10)*: typing searches your contacts; pick one and its name shows as a link to their
  page (and follows if they're renamed), ✎ changes it; ✓ saves a typed name for someone not in HQ (plain text, 🔗 to
  link later). A **Referrals** tile on the right *(owner request 2026-12-16; replaces the Referred line in Details)* shows who referred this contact and everyone they referred, each a link; it's hidden when there are none (Referred by is still edited in Details). Existing names
  were linked when exactly one contact has that name; a sale's "Referred from" links the same way; combining contacts
  keeps the links (`Person.referredById`). **Admin → Contacts → Link referrals** links the old ones in bulk: every contact whose Referred by is
  still typed text, with HQ's suggested contact (same name, same names in another order, or one name inside the other,
  e.g. "AJ Gimme" → "AJ & Sarah Gimme"; only when one contact clearly wins), close matches to choose from, or a search.
  **Link** one or **Link all picked**; **Not in HQ** stops listing someone (AppSetting `referrals.notInHq`). The contact info card also has **Copy**
  *(owner request 2026-10-22)*: copies the name, phones and emails (with their labels), one per line, to
  paste into a text or email. A small copy icon after each phone, email and address copies just that one
  *(owner request 2026-10-28)*. **Call · Text · Email** buttons under the name *(owner request 2026-10-28)*: Call rings the phone in
  the browser (with two or more numbers it opens a menu to pick who, by the number's label, e.g. Emma / Vy); Text and Email open that composer on the Timeline tab, and tapping the same one again folds it (greyed out with no phone / email). **Addresses** *(owner request 2026-10-27)*: any number, each with a label (Home, Lake
  cabin…); with two or more, **Mailing address** picks the one mailers, merge fields and calendar events use (with
  one, it is the mailing address). All addresses are searchable. "Delete person" at the bottom
  (Admin only, two-step).
- **Middle:** a tab per active client file (Buyer / Listing) plus **Timeline**.
  - **Timeline:** composer with Note, Log text, Log call (with outcome). **Text / Email** on the contact card (and
    ↩ Reply on an email) open one Send text / Send email box at the top of the middle column, above whichever tab is
    showing (deal or Timeline), without switching tabs; the same button again or Close shuts it (owner 2026-10-28).
    The deal box no longer has its own Send text / Send email buttons. It starts folded to just that row (except for someone with no open buyer/seller file, where Note starts open, owner 2026-10-29);
    tapping a button opens it, tapping it again or Close folds it *(owner request 2026-10-28)*.
    Filters: All, Notes, Texts, Calls, **Tasks**, Emails, Deal activity. Newest first.
    Checking off a task for the person adds a "Task done" line (unchecking removes it).
    **Layout like FUB** *(owner request 2026-10-28)*: each item has a colored icon on a line down the left (email,
    text, call, note, task), the author's initials, "Alyssa Chakiton › Sam Ortiz", the date, and for emails the
    subject in bold, Opened / Not opened yet, the message shortened until "Show full email", and **↩ Reply** (opens
    the Email tab with "Re: subject"). Texts back and forth within 12 hours of each other (nothing else between) are
    one thread: the latest message with a count on the icon and "View N more text messages", which opens the thread
    as chat bubbles (ours on the right). Emails in one conversation (the same subject ignoring "Re:" / "Fwd:", within 60 days) are one
    thread too, shown where the newest is, with "View N more emails in this conversation" listing the earlier ones (who,
    when, the message), so a client's reply sits with the email it answers (owner request 2026-11-04). Replies come in
    from Gmail every few minutes (shared Gmail and anyone's own connected Gmail); quoted history is trimmed.
  - **Edit / Delete** *(owner request 2026-10-23)* under notes, logged calls and logged texts: Edit changes the
    words (and a call's outcome) in place with Save / Cancel; Delete takes two clicks and hides the entry (kept
    as deleted). Only the person who wrote it, or someone allowed to delete records, sees these. Texts and emails
    HQ sent or received, answered or missed calls and task lines can't be changed.
  - **@mentions:** typing `@` in a note, logged call or logged text shows the team; picking
    one inserts "@Alyssa". On save, that person gets a bell notification and, when Gmail is
    connected, an email to their pettyhomes.com address with the note and a link to the contact
    *(built 2026-10-28)*; hitting Reply on that email (and on a "New task from …" email) goes to whoever wrote it
    (Reply-To, owner request 2026-11-13). Mentions are highlighted in the
    timeline. Not available in "Send text" (client-facing).
- **Right:**
  - **Tasks:** everything open for this person, soonest first. Includes their own tasks and
    open checklist steps from their files ("· Buyer checklist"). Shows 6, then "Show all N".
    **+ Add task** opens the Create task pop-up: task name, type (Follow up, Call, Text,
    Email, Showing, Closing, Other), assigned to, date, time.
    Each task shows an icon for its type (email, text, call, showing, closing, task).
    Clicking a task opens its details in a pop-up on the contact page.
  - **Pipeline:** their buyer/listing files and contracts (click to open), with
    **+ Add buyer** and **+ Add seller**.
  - **Appointments:** upcoming list, then "Past appointments (N)" (§10).
  - **Files:** upload, download, delete (two-step). Shows file type, name and date.
    Built: private bucket (off until the storage variables are set), up to 100 MB per file *(raised 2026-10-19)*,
    program files refused, drag-and-drop onto the card; downloads go through HQ with links
    that expire in 5 minutes; deleted files go to Trash and are removed from storage after 30
    days.

### 6.4 Industry partners *(built 2026-10-14)*

- Realtors, lenders, title and other partners are regular contacts with a **Type** (Realtor,
  Lender, Title, Inspector, Transaction coordinator, Attorney, Other partner) and a
  **Company**, set on the Details card. People → Partners has **Realtors**, **Lenders** and
  **Title** lists (smart list filter "Type is …").
- Purchase agreement people sections (Buyer's lender, Buyer's/Seller's title, Seller's/Buyer's
  agent, Seller's TC) have **"Choose a … from your contacts"**: search-as-you-type over
  partners of that type, most-used first; picking one fills name, company, email and phone
  and links the contact. Someone typed in by hand is saved as a contact (stage Industry Partners, type from the
  section) when the contract is saved: **Save as contact** under them starts ticked (owner 2026-10-29: they were
  being missed) and can be unticked; an existing contact with that email, or a partner with that exact name, is linked
  instead **+ Add "name" as a new lender/title/realtor** *(owner request
  2026-10-26)* at the bottom of the search puts the typed name in and ticks Save as contact.
- Money boxes on purchase agreements and buyer/listing forms show dollars as you type ("10000",
  "10k" → "$10,000"); percent boxes show "2.7%" when you leave them *(owner request 2026-10-26)*.
- Question type **Money or %** *(owner request 2026-10-26)*: a $ / % switch beside the box, for seller
  contributions that are sometimes dollars and sometimes a percent (the default for Seller contributions); it reads
  "$5,000" or "3%" everywhere.
- A partner's contact page shows **Deals**: every contract they were picked for (client,
  address, role, state).
- Partners are **never** invited to contract calendar events (only the team and the client).

### 6.4b Legal names *(owner request 2026-11-14)*

- **Legal names** in each contact's Details card (e.g. "Samuel James Ortiz, Jennifer Ann Ortiz"), edited in place like
  the other details. It shows at the top of **Request paperwork**, fills `{legal}` in paperwork steps (Buyer rep,
  Touring agreement and Listing contract steps use it; when it's empty the step says to ask and save it), is the
  `{legal_names}` merge field in text/email templates, and the text assistant can read it. Combining contacts keeps it.

### 6.5 Import address list *(owner request 2026-11-04)*

- Admin → **Import address list** (Connections & tools; same permission as the Follow Up Boss import) brings in a
  CSV of names and addresses, like the holiday card list. Columns are found by their headings: First Name, Last
  Name, Display/Household Name, Address Line 1, Address Line 2, City, State, Postal (4-digit ZIPs get their 0 back).
- **Nothing saves until you check it.** Each row shows who it is in HQ: **same name**, **same address** (house
  number + street), or **Check: same last name** (a "maybe"; picked for you only when a first name matches too and
  the row isn't a household like "The Anderson Family"). Each row can be switched to another match, **Add as new
  contact** or **Skip**. Filters: All / Already in HQ / Check these / New.
- **Tags:** everyone saved gets the list tag (default **Holiday card**). Each row can also get a group tag:
  **Family**, **Friend** or **Wife's friend** (names editable; "Set the group for these" sets every row shown).
- **New contacts:** name from First + Last (or the household name), Mailing name from the household column, the
  address as their mailing address, stage **Personal** (created if missing; pick another), no follow-up so they
  never show as Due for a touch.
- **People already in HQ:** tagged; a blank Mailing name is filled from the household column; an address is added
  when they have none. When HQ has a different address, "Use the list's address for mail" (on by default) adds it
  as their mailing address; an address HQ already has is left as is.
- **Undo** (Earlier imports, two-step) removes the people it added and takes back its tags, addresses and mailing
  names on the others.
- For the cards: People → filter by the tag → **Mailing list** at the bottom.

### 6.6 My settings *(owner request 2026-11-10)*

- The ⚙ in the top bar (everyone) opens **My settings**: things each person sets for themselves only.
- **Sounds:** a slider (0–200%, 100% is the usual, 0 is off) and **▶ Test** for **Alerts** (bell pop-ups: new texts,
  offers, paperwork…), **Task alarms** and **Incoming calls**. Explicit Save/Cancel; saved per person (AppSetting
  `sounds.<userId>`), so it follows them to their other devices. At 100% a call rings with Twilio's own ring; any other
  level uses HQ's ring at that volume. The computer's own volume still applies.
- **Pop-up alerts** *(owner request 2026-11-19)*: a checkbox per kind of bell item: New texts, Group texts, Missed
  calls, Offers submitted, Website leads, Paperwork, Showing emails, Didn't send (on by default, as before), Tasks given
  to you and @mentions (off by default; when turned on, only ones from the last day pop up). A checked kind pops up in the
  corner with the Alerts chime (and a computer notification in a background tab); everything stays in the bell either
  way. Anything new HQ alerts about always pops up. Saved per person (AppSetting `alerts.<userId>`). A paused sound
  player is woken before a chime (owner report 2026-11-19: an offer popped up silently); a chime the browser won't
  allow until the next click is skipped rather than played late.
- **More alert options** *(owner request 2026-11-19)*: **New showings** (a ShowingTime showing still ahead, on our
  listing or one we're showing), **Client emails** (an email from a contact to your Gmail, received in the last hour)
  and **Mass text or email finished** (to whoever started it). Off by default, and only put in the bell for people who
  turned them on.
- **Test** on each kind sends a pretend alert ("Test (offer): …") that pops up and chimes like the real one.
- **The owner can change a teammate's settings:** "Settings for" picks whose sounds and alerts to change, and Test sends
  the test alert to them. Everyone else only sees their own.

- **A ShowingTime email HQ can't handle** gives the owner a bell alert with its subject and the reason (owner report
  2026-11-15: a confirmed showing never appeared); a one-time re-read of the last 3 days of Gmail picked up the missed one.
- **"No texts" only for other agents' listings** *(owner report 2026-11-15)*: the "no text messages" check reads the
  listing's showing instructions only on showings we book on someone else's listing; our own listings' instructions
  (e.g. "do not text the sellers") never turn off the texts to the buyer's agent. One time, upcoming showings on our
  listings that were turned off this way were turned back on.
- **Texting office lines** *(owner report 2026-11-14)*: numbers labelled Office, Fax, Main or Landline are skipped by
  automatic checklist texts, mass texts and the text assistant (they can't get texts; a showing thank-you went to an
  agent's cell and office line as a group). One time, the showing checklists' automatic texts to the agent also got
  the owner added (group text), including ones already scheduled; change it in Admin → Checklists.

### 6.6b Phone notifications *(owner request 2026-12-15)*

- My settings → **Phone notifications**: HQ notifications on a phone's lock screen (or a computer's notification area),
  even when HQ is closed (Web Push). On iPhone, HQ must first be added to the Home Screen (Safari → Share → Add to Home
  Screen) and opened from that icon; the box says so. **Turn on for this device** asks for permission; each device is
  listed with **Turn off**; **Send a test**.
- **Tasks not done**: a reminder at times the person picks (15-minute steps, 6:00am–10:00pm, up to 6; default 12:00pm and
  4:00pm), every day or weekdays only. It lists their open tasks due today or earlier (count, overdue count, first three
  titles); nothing is sent when there are none. Sent once per time per day, up to 15 minutes late if the timer was down.
- **Also send**: task alarms (a timed task comes due) plus the same kinds as pop-up alerts, each on/off (defaults match
  the pop-up defaults). Tapping a notification opens that page in HQ.
- The owner can change a teammate's choices (`?for=`); devices are always the signed-in person's own.
- HQ makes its own push keys once (stored encrypted); nothing to set up in Railway. Sent by the minute timer.

### 6.7 Events *(owner request 2026-11-21; replaces the Google Sheets and Forms used for client events)*

- **Layout** *(owner request 2026-11-22: friendlier)*: the Events list shows a card per event (date block, next game,
  "N need people", "N waiting"). An event opens to a summary strip (next game, games that need people, waiting, signup
  page) and tabs: **Games** (or **People** for a one-date event), **Waitlist**, **Reminder texts**, **Signup page**,
  **Import**. Games are filtered Upcoming / Need people / Past / All; each shows its date, time, seats and the names
  going as colored chips (a "Needs people" flag when nobody's confirmed); clicking one opens Going (status, answers,
  + Add people) beside Still waiting (8 shown, "Show all"), with Edit game / Remove game. Remove event is inside
  Edit details.

- **Who:** the **Events** permission (Admin → Users & permissions); Luke and Alyssa both have it (given to every role
  once). The top bar's **Events** tab comes right after Pipeline (Admin → Top bar can move it).
- **Event templates** (Events → Event templates): name, kind, location, what "done" is called ("Tickets sent", "Order
  fulfilled"), **one date or many dates** (games), signup page intro, **signup questions** (short answer, long answer,
  number, pick one; required or not; each is a merge field named after it, e.g. "Pie flavor" → `{pie_flavor}`), and
  **default reminder texts** (days before + time, 8am–8pm, half hours). **New event** copies all of it, so only the date
  is set (a one-date event asks for it; a many-dates event gets its dates added or imported). Editing a template later
  doesn't change events already made. Starter templates: **Timberwolves Season** (many dates; "How many tickets?" 1–2,
  notes; a reminder the day before at 10am) and **Pi Day** (one date; pie flavor, how many pies, delivery address,
  notes; a reminder the day before at 10am). The **Timberwolves 2026-27** event is made once on the first deploy and its
  home schedule loaded from the NBA (retried on each start until it works).
- **Events and dates:** each event has one date or many (a game: date, time, title "Wolves vs Lakers", opponent,
  location, seats / ticket info). **Import dates:** "Import Timberwolves home games" reads the NBA's public league
  schedule (cdn.nba.com, regular-season home games, times in Central; a game with no set time shows "time TBD"), and a
  **CSV upload** takes Date, Time, Opponent, Location, Seats columns. Importing again updates games already there (same
  NBA game, or same date and title) and keeps seats typed in HQ, so nothing doubles.
- **Attendees** are HQ contacts on a date, with a status: **Invited, Confirmed, Tickets sent / Order fulfilled
  (the event's word), Declined**, and their signup answers (editable). Add people from a contact search, to one game or
  to several at once. Removing a date removes its attendees (two-step).
- **On each contact:** an **Events** card lists their events newest first ("Wolves vs Lakers 11/24/26 · Confirmed",
  "Pi Day 2027 3/14/27 · 2 Cherry · Order fulfilled"), linking to the event. Combining contacts carries them over.
- **Signup pages** (public, no sign-in): each event can turn on its own page at `/join/<long random link>` (24 random
  bytes). Not listed anywhere, and search engines are told not to index it (`noindex` in the page and an `X-Robots-Tag`
  header). On/off switch, optional open and close dates (Central), and **New link** (the old link stops working). The
  form asks first and last name, cell phone (required), email, the dates (for a many-dates event: pick games) and the
  event's questions. A signup is matched to a contact by phone or email, else a **new contact** is made; they're added
  as **Confirmed** on a one-date event, or **Invited** on each game they picked (a request for Luke to confirm). A note
  goes on their timeline and a bell alert ("Event signup: …", its own pop-up option in My settings, on by default) to
  the team. A hidden robot trap box and a limit of 10 signups per 10 minutes per connection keep spam out.
- **Editing a signup page** *(owner request 2026-11-22)*: the Signup page tab has **Page wording & questions** with a
  live phone-sized preview: headline (blank = the event's name), intro, for games whether to show the game list and
  the question above it, whether email is required (name and cell always are), the questions (same editor as
  templates), and the thank-you message (`{first}`, `{event}`). Save/Cancel; the preview's Sign up sends nothing.
  **Email:** ask but optional (default), required, or **don't ask** (phone only; signups match contacts by cell first).
  After signing up, that phone only ever sees the thank-you (refreshing or reopening the link doesn't show the form).
- **Offering several games in one text** *(owner request 2026-11-22)*: tick games on the Games tab, then **Text people
  about these games**: pick waiting people (those who asked for one of the games are ticked; anyone else can be added),
  edit the text, Preview, two-step Send. `{games}` lists the games one per line ("Wed, Jan 27 - Denver Nuggets - 8:30
  PM"); a warning offers to add it when the text has no list. Texts go from the sender's own HQ number (Alyssa's from
  hers; the owner can pick another). Optionally marks them Invited for every game offered. With group texting on,
  **"Add Luke's cell to the group"** (ticked to start, like Send text) makes each one a group text with the owner's
  cell; the "Goes to" box lists every number before sending.
  The **Waitlist tab** does the same from the other side: tick people (or "+ All A/B/C", "Everyone with a cell"), pick
  the games being offered (only **open** games: ahead, with nobody Confirmed or Tickets sent), then write and send.
- **Reminder texts include the owner's cell** *(owner report 2026-11-23: a client's reply to a reminder didn't reach his
  phone)*: each reminder has "Include Luke's cell as a group text" (on by default, and turned on for existing
  reminders): the reminder goes as a group text with the client's numbers and the owner's cell, so replies reach the
  owner's phone. Off, or when group texts aren't set up, it goes to the client only. Reminders already scheduled were
  re-scheduled once to include it.
- **Send from** on the Reminder texts tab *(owner request 2026-11-23)*: whose HQ number the reminders go from (same as
  Edit details → "Reminder texts go from"); changing it moves every scheduled reminder to that number.
- **Open-game email** *(owner request 2026-11-23; replaces a weekly check of the old tickets sheet)*: at the top of a
  many-dates event's Games tab, **Set up / Edit**: on/off, "games in the next N days" (1–60, default 14), check every
  day or every chosen weekday at a time (15-minute steps, default Monday 8:00am), and who gets it (team members, ticked).
  At that time HQ emails them (from the owner's Gmail) a list of the games in that window with nobody confirmed or sent
  (date, opponent, tip-off, seat details, and who it was offered to if anyone) and a link to the event. Nothing is sent
  when every game has someone. **Send a test now** sends it right away. AppSetting `events.openAlert.<eventId>`.
- **Tiers** *(owner request 2026-11-22)*: each person on a waitlist has an **A / B / C** tier (or none), set from a
  dropdown on their row; it belongs to that event only (how the owner doles out tickets). The Waitlist tab is stacked A,
  B, C, then no tier. The season sheet's "B Clients Interested" / "C Clients Interested" columns set the tier (a one-time
  update moved earlier imports' notes into tiers). The Games tab opens on **Open** (upcoming games nobody has yet; only
  those have a tick box), then All upcoming, Past, All.
- **Reminder texts** (on the event page): text with merge fields from the contact (`{first_name}`… as in templates) and
  the event (`{event_name}`, `{event_date}` "Thursday, January 14", `{event_short_date}` "1/14/27", `{event_time}`,
  `{opponent}`, `{location}`, `{seat_info}`, `{slot_title}`) plus the signup answers (`{pie_flavor}`); timing **N days
  before at a time** (8am–8pm); who it goes to (default **Confirmed** and **Tickets sent / fulfilled**); on/off.
  **Preview** shows it filled in for the first attendee (or one picked). Each reminder is scheduled as an ordinary
  scheduled text for every attendee it applies to, and **anyone added later (or signing up) gets theirs
  automatically**; changes to the wording, dates, answers or status update or turn off the ones not sent yet. They show
  in the contact's Scheduled box and Tasks → Scheduled (turn one off there; it isn't brought back), go out from the
  event's **sender** (Luke's HQ number unless changed in Edit details) by the minute timer, and land in Messages and the
  contact's timeline like any text. A reminder whose time has already passed when someone is added isn't sent. STOP,
  no textable number (office / fax lines are skipped) and the daily cap still apply. Couples with two numbers get one
  group text when group texting is on. The starter texts end with Luke's cell, **612-702-0295** (owner request).
- **Waitlist ("Wants Wolves Tickets", owner request 2026-11-21):** a many-dates event has a waitlist, named in Edit
  details (the Wolves season and template: **Wants Wolves Tickets**). Signups on its page go **onto the waitlist** (the
  games they tick are kept as "would like", optional; no game is given yet), and people can be added by hand. Someone is
  **waiting** until they're Confirmed or Tickets sent on any game of the event (computed, so taking them off a game or
  marking Declined puts them back; Invited means offered, still waiting). The **waitlist card** shows who's waiting
  (since when, games they'd like, games offered) with Text (opens Messages) and Remove, plus "Show people with a game".
  **Each game** lists **Still waiting** (people who asked for that game first, ★) with **Assign** (Confirmed on that game,
  which takes them off every other game's list) and Text, and **Text them about this game**: pick people, edit the
  offer text (the event's "Text offering a game", merge fields as reminders), Preview, two-step Send; it goes now (8am
  if after hours) from the event's sender as scheduled texts (key `evo:`), and can mark them Invited for that game.
  The waitlist name is also a **tag** kept on exactly the people waiting, so they can be picked in People lists, mass
  texts and anywhere tags are used. A contact's Events card shows "Wants Wolves Tickets · Waiting / Has a game".
- **Import who's going (season spreadsheet):** a CSV with a Date column and the people (Name, Guest, Client, Who,
  Assigned…; several in a cell on separate lines or split by ";"), optional Opponent, Phone, Email, Seats. Each name is
  matched to its game (date, then opponent) and contact (phone, email, then name, couples included); the owner reviews
  every row (pick among matches, New contact, or Skip), picks the status, then Save. Seats fill in a game's seat info
  when it has none. Columns named **Interested** / **Waitlist** (the owner's "B Clients Interested", "C Clients
  Interested") put those names on the waitlist with the column name as the note. **Import dates** reads the same file
  (Date, Opponent, Time); a game already on that date (e.g. from the NBA import) is updated, not doubled, and keeps the
  NBA's name for it.

## 7. Pipeline

### 7.1 Client files
- A **buyer file** (buyer representation) or **listing file** belongs to a person. A person
  can have several over time.
- **Purchase agreements (PA)** sit under a file: buyer side under a buyer file, seller side
  under a listing. Earlier contracts (fell through / closed) stay listed under the file.
- Starting a file asks status-specific questions:
  - **Buyer:** areas, price range, lender; consult date (Consult
    scheduled); rep signed / expires / BAC (Rep signed onward); offer and response deadline
    (Submitting offers). "They already have an accepted offer" opens the PA next.
  - **Listing:** address, estimated value, timeframe, consult date (early statuses); then
    list price, listing signed/expires, commission, BAC offered, photos, active date, and
    property details.
- **On the deal** *(owner request 2026-10-19)*: a **Send email** button opens the email composer
  (templates, merge fields, Gmail) right on the deal, and **Send text** *(owner request 2026-10-26)*
  opens the same text composer as the timeline (templates, group with their other numbers); open Email/Text checklist steps have **Draft
  email / Draft text** to send that step's template. Checklist sections show the one **due soonest first**, finished sections at the bottom; inside a section, open steps soonest first, then done ones *(owner request 2026-10-26; was newest first)*.
- **Deal notes** *(owner request 2026-10-15)*: each buyer/seller deal has a free-text notes box
  at the top of the deal ("+ Add deal notes"; click to edit; Save / Cancel), showing when and by
  whom it was last changed. Kept at every status and on closed deals. The first line shows on
  the Pipeline card (full text on hover). The activity log records that notes changed, not the text.
- **Social post descriptions** *(owner request 2026-10-29)*: under Deal notes, buyer deals have an **Under Contract
  post** box; seller deals have **Coming Soon/Active post** and **Under Contract post**. Each holds the caption Alyssa
  posts. A saved post shows "Needs your edit" (clay) until someone ticks "Wording is right: ready to post" or clicks
  **Mark ready**, then "Ready to post"; **Copy** puts the text on the clipboard. Each post shows about four lines; click it (or Show all) to read the whole caption. Shows who changed it and when. No task
  is created (the checklists already have the posting steps). The Under Contract box shows once the deal has a
  purchase agreement (or a saved Under Contract post); the Coming Soon/Active box from the first "Coming soon…" seller
  stage on (e.g. Coming Soon Prep). An empty box starts from Luke's starter caption
  (shown as "Needs your edit", "Starter caption, not saved yet"): Under Contract = "🔥Under Contract🔥 / Congrats to my
  clients... 🥳"; Coming Soon = his Coming Soon caption with the city, list price and street filled in from the
  seller file (src/lib/social.ts `starterPost`).
- **Unanswered questions** *(owner request 2026-10-29)*: a deal's Notes box lists every buyer/seller form question
  asked at its current status, showing "—" for ones not filled in yet (commission/BAC only for "See commissions").
- Status changes happen **only from the contact page** (status dropdown), or automatically
  when a checklist step marked "moves deal to" is completed.
- **Buyer and seller forms are editable** in Admin → Buyer and seller forms *(owner request,
  2026-10-15)*: sections and questions like the PA forms (type, hint, required, choices,
  Show only if), plus **Shown at** (every status or chosen statuses). The starting forms ask
  the questions listed above. Listing address can't be removed (when it's asked in two sections, either copy can go as long as one stays; a copy is labelled "Same question (and answer) as …", owner 2026-10-29).
- Starting a buyer or listing tags the person **Buyer** or **Seller**.
- **BAC** is treated like commission % (owner 2026-12-22): everyone who works deals sees and edits both on deal and contract forms; the commission dollar total is owner only.

### 7.2 Statuses (editable)
- Buyer: Consult scheduled → Consult complete → Rep signed → Showing homes → Submitting
  offers.
- Seller (listing): Consult scheduled → Consult complete → Listing signed / Prep → Coming
  soon → Active.
- **Under Contract/Pending** columns (editable, each held until a contract date is met):
  **Inspection** (until Inspection deadline) → **Pending** (until Closing), then the
  automatic **Closed in {year}** column (owner's choice, 2026-10-14). A contract sits in the
  first column whose date is still open; with nothing open it sits in the last column.

### 7.3 Pipeline page (board; drag to move)
- Tabs: **Buyers · Sellers · Under Contract/Pending**, each with counts.
- **Ticker** *(owner request 2026-11-24)*: a row of counts at the top of Pipeline for the stages each person picks
  ("Edit ticker": tick any buyer, seller or Under Contract stage; saved per person, AppSetting
  `pipeline.ticker.<userId>`). Each shows the number of clients in that stage (Under Contract also the dollar total);
  clicking one opens its tab. Empty stages on the board are about half as wide, so stages with clients get the room.
- **Card line** *(owner request 2026-12-17)*: on Buyers and Sellers, "Cards show: … · Change" picks up to **three**
  things each card shows under the name, in order: **Next task** (default, with due date and who; its own line),
  **Deal notes**, or the answer to any question on the buyer / seller file (dates as "Jan 5, 2027", money with $; the
  answers share one line, " · " between). Two money answers picked one after the other (e.g. Price range low, then high)
  show as a range, "$500k–$550k" (one amount if only one is filled in; a text answer written like "$500k" counts). Buyers and sellers are set separately, Save / Cancel,
  saved per person (AppSetting `pipeline.cardLine.<userId>`). Commission and BAC are never offered.
- **Drag to move** *(owner request 2026-11-24)*: on Buyers and Sellers, drag a card to another stage; it moves at once
  and saves the same way as changing the status on the client's page (that stage's checklist starts, activity logged);
  a line says "<name> moved to <stage> (N checklist tasks added)". Under Contract is grouped by contract dates, so it
  doesn't drag.
- **Fits on one screen** *(owner chose Option A, 2026-10-28)*: every stage is a column, empty or not, all sharing the
  page width evenly, **all in one row with no scrolling** (owner request 2026-11-24; this replaced the two rows for
  more than 6 stages): cards are trimmed to one line each (name, then the next task and date; hover for the whole
  text); on a phone they stack; every card shows (owner request 2026-11-24; no "+N more"). Column
  headers show the count, and the dollar total only when there is one.
- Compact cards: client (sellers: the address, then the client; days on market removed, owner request 2026-12-17) with a health dot (on track /
  something overdue / behind), then the next task (red when late) with assignee initials. Deal notes show on hover.
- Clients under contract appear only on Under Contract/Pending (both sides together), not on
  Buyers/Sellers.
- Under Contract/Pending ends with a **Closed in {current year}** column (newest first,
  resets each January). No closed list on the other tabs.
- Clicking a card opens the client.
- **Edit stages** on the board: rename, reorder (← →), add, delete; Under Contract columns
  also pick their "until" date. Save / Cancel. Renaming moves everyone in that stage and
  keeps attached templates; deleting is blocked while clients are in the stage.

### 7.4 Purchase agreement form
- **Step 1:** Who do you represent? Buyer / Seller (defaults from the file).
- **Step 2:** the first section on its own (The property).
- **Step 3:** everything else, with a preview of which checklist will start and how many
  tasks.
- Editing an existing PA shows all sections on one page.
- Forms are **fully editable in Admin → Purchase agreement forms** (separate Buyer side and
  Seller side): sections and questions can be added, renamed, reordered, removed; question
  type, hint text, required, dropdown options, and **"Show only if"** (question or whole
  section appears only after a certain Yes/No or dropdown answer).
- Questions marked **Used by automations** feed the Pipeline, calendar or templates; they
  can be edited or removed (dependent steps then wait). Address and price can't be removed.
- **Default buyer-side form:**
  - The property: Address*, Property type, Year built, HOA?, New construction?
  - The contract: Purchase price*, Earnest money, Seller contributions, Commission %, BAC ($)
  - **Buyer New Construction** (only if New construction = Yes): Builder, Builder rep,
    Builder rep email/phone, Lot/plan, Estimated completion, Buyer registered with builder?,
    Upgrades/notes
  - Key dates: Close date, Final Acceptance, Inspection deadline, Written Statement (or
    N/A), HOA doc rescission (only if HOA = Yes)
  - Notes: Inspection appointment (date + time), Referral fee (Yes/No; Yes asks Referral % and
    Referral to), Earnest money to (a dropdown of the client's first names, e.g. "Emma" or "Vy"),
    Material defect clause? (Yes/No; Yes asks the amount) *(owner request 2026-10-26; saved forms
    were upgraded once, and earlier typed answers moved to the new questions)*. Admin → forms
    offers the **Client name** question type for any other question like it.
  - Buyer's lender (name, email, company), Buyer's title (company, contact, email/phone),
    Seller's agent (name, email), Seller's TC (name, email/phone), Seller's title (company,
    contact)
- **Default seller-side form:** same property, dates and notes; contract adds Buyer's
  financing (Conventional/FHA/VA/Cash/Other); people sections are Buyer's agent, Buyer's
  lender, Buyer's title, Seller's title.
- Commission shows as "2.7% · $8,424" for the owner ("See commissions"); others see just "2.7%" (owner 2026-12-22).
- **Deal box layout** *(owner-approved mockup 2026-10-28; the same for buyer and seller deals, before and after a
  contract)*: one header with the Buyer/Seller chip, the street (or the buyer file's name), city and price once, and
  the status: a status picker before a contract; "Under contract" or "Pending" plus "Next: Inspection deadline Nov 2
  (in 5 days)" after. Top right: **Mark pending** (then **Mark closed**) and **Fell through** on a contract, **Submit
  offer** on a buyer deal without one, and **More ▾** (Edit contract, Edit buyer/seller file, Delete). Below: Send
  text · Send email; the key dates as a timeline (met dates checked, the next one highlighted, countdowns; not
  clickable, dates change with Edit contract); a **Notes** box (the deal's facts three across, price left out since
  it's in the header, then the deal notes) beside a **People** box (lender, title, agents with email and phone, from
  the contact picked or what was typed); the Contract to Close checklist (its heading names the deal's Under Contract column, e.g. "Contract to Close · Inspection" / "· Pending", owner request 2026-10-29) with a progress bar (all checklists have
  one). An empty file checklist is hidden while under contract.
  Key dates count as met only when marked (Mark pending, or the date's status), never just because they passed;
  Final Acceptance is the one exception (owner 2026-10-29). So a contract goes pending only via Mark pending.
  **Mark pending** (two clicks) marks met the "until" dates of every Under Contract column before the last one
  (the inspection deadline), which moves the deal to the Pending column; a deal also becomes pending by itself
  once those dates pass. A key date that has passed counts as Met unless it was marked otherwise; moving a
  pending date (editing the PA) marks it Extended and shows the original date.
- **Mark closed:** contract → Closed, file → Closed, person → Past Client; buyer side sets
  homeiversary to the close date; starts post-close template.
- **Fell through:** contract ends; file returns to its pre-contract status.

### 7.4b Field map *(owner request 2026-12-09)*

Admin → Deals → **Field map** (also a tab in Deal questions) lists every fact HQ reads from deal questions (property
address, price, property type, year built, HOA, new construction, commission, BAC, referral %, seller contributions,
earnest money, financing, material defect, the contract dates, inspection appointment, consult, rep expires, photos,
active date, lender, title company), with plain "used for" tags (Pipeline cards, Checklists, Calendar invites, Sales,
merge fields, Weekly emails, Contract box, ShowingTime) and one dropdown per form: Buyer contract, Seller contract,
Buyer file, Listing file. The list lives in `src/lib/fieldMap.ts`; Deal questions marks those questions "HQ uses this: <fact>"
(linking here).

- Picking a different question gives it the fact's internal key, so every feature reads it with no other change. The
  question that held the fact gets a key of its own ("Not asked" does the same).
- Saved answers move with their question on every deal of that form (all at once, so two questions can swap; an answer
  already under the key is kept when the moved question had none). "Show only if" rules on that form follow the key.
  Open contracts then re-date and re-check their checklists, redo calendar invites and update their sale.
- A key gone from every form: `{merge_field}`s in text/email templates and calendar invite rules point at the new one
  (an invite that would double another is kept but turned off).
- 🔒 Built in (own columns or tables: address, price, Final Acceptance, Inspection deadline, Written Statement, HOA doc
  rescission, Close date, commission, BAC): reword in Deal questions; not swappable.
- Only questions of the right kind are offered; one question can't supply two facts. Rewording a question never
  breaks a link.

### 7.5 Submit offer (Relay built in) *(owner decision 2026-10-19)*
- The Relay app's offer flow now lives in HQ. **Submit offer** is on every contact (Pipeline card)
  and on each buyer deal that isn't under contract yet (hidden once it has a purchase agreement; owner request 2026-10-28).
- Laid out like Relay *(owner request 2026-10-19)*: full screen on a phone; client card; the
  required terms as small tiles in three columns, each with a check circle that fills when the term
  is heard; optional clauses as checkboxes; one big round mic (**Tap to record** / **Listening… tap
  to stop**). Tapping to stop organizes right away; **Type instead** switches to a text box.
- Talk (browser speech-to-text; never auto-restarts, like Relay) or type the terms; **Organize**
  sends them to Claude with Relay's own instructions (same fields: property, price, earnest money,
  closing, inspection, seller-paid costs, financing, down payment, buyer broker comp, appliances;
  optional escalation, material defect, appraisal guarantee, expiration, written statement, sale
  contingency, FHA/VA terms, notes). Keep talking to fill gaps ("Still needed: …"); **Review**
  shows the note in Relay's "RELAY: OFFER INSTRUCTIONS" format; **Submit offer**.
- Submitting: saves the offer on the buyer deal (starts a buyer deal at Submitting offers if there
  is none; asks which one if there are several), puts the note on the timeline @mentioning the rest
  of the team (bell), moves an earlier-status deal to **Submitting offers**, and starts every task
  template set to **"When an offer is submitted (every offer)"** (each offer gets its own tasks;
  the loan type feeds the FHA/VA condition). The FUB "Offer" tag isn't used.
- **Telling the team** *(owner request 2026-10-19)*: whoever was @mentioned gets a bell notification
  that **pops up with a chime** over any HQ page (Open contact / Dismiss; once per device; stays in
  the bell until read) and an **email with the offer note** from the connected Gmail (skipped if
  Gmail isn't connected; a failed email never undoes the offer).
  *Offer alerts (owner 2026-12-23):* Admin → Deals → **Offer alerts** picks who gets every offer alert (bell, pop-up, phone
  notification and that email): team checkboxes (a ticked person gets them even when they submitted it) and other addresses (email only, e.g. an assistant bot's inbox). Subject
  "New Offer Submitted – <client>". Until it's saved, everyone except the submitter gets it (as before).
- The buyer deal lists **Offers submitted** (view the note). **+ Add purchase agreement** starts
  filled in from the latest offer (address, price, earnest money, seller contributions, close date,
  financing, material defect, written statement).
- Needs ANTHROPIC_API_KEY (same as Ask Claude).

### 7.5b Request paperwork *(owner request 2026-11-04)*

- **Request paperwork** on every deal (buyer and seller, before and after contract) asks a teammate
  (Alyssa by default; "Send to" picks anyone) to write a form up in ClickContracts.
- Forms (owner's list): **Buyer rep** (owner request 2026-11-11: starts, expires, compensation, area/price range; no address; its steps are on the task and editable in Admin → Paperwork steps; the default form on a buyer deal before it's under contract), **Touring agreement** (owner request 2026-11-13: homes they'll tour, starts, expires, compensation), **Listing contract** (list price, starts, expires), **Amendment** (what's
  changing), **Change form** (new list price, other changes), **Cancellation** (why), **Cancel &
  relist** (new list price, starts, expires), **Other** (which form). Each has the property address,
  filled in from the deal (contract address, or the listing address) along with the price; plus
  **Notes** with a Talk (mic) button. Needs an address or a note.
- Sending makes a task for them **due right away** (today, the current time), titled "Write up
  <form> in ClickContracts · <client>", with the details in its notes; a **bell alert** (pops up);
  a note on the contact's timeline ("Asked Alyssa for an amendment in ClickContracts" + details); and
  a **text to their cell** from their HQ number (when texting is on and they have an HQ number and
  cell). Replying **YES** to that text checks the task off, like Ask by text.
- When someone else checks it off (HQ, the alarm pop-up, or YES by text), whoever asked gets a bell
  alert and a text: "Alyssa wrote up the amendment for <client>: ready to sign in ClickContracts".
  HQ doesn't connect to ClickContracts itself.
- **Steps** *(owner request 2026-11-05)*: each form comes with step-by-step instructions, filled in with the
  request's details, as **checkboxes on the task** (and previewed in the pop-up under "Steps on the task"). A blank
  value reads "____"; the listing contract date says "find it on the signed listing contract".
- **Only what she can't look up** *(owner 2026-11-05)*: the pop-up never asks for things Alyssa finds herself in
  ClickContracts (MLS #, listing contract date, current price, old expiration date). The property address comes
  from the deal and shows next to the client's name; it's only asked for when the deal has none.
- **Change form** (NorthstarMLS Listing Change Form and Contract Amendment): "What's changing?" boxes — Price change,
  Expiration date change, Temp. not available for showing, Back to Active, Cancelled, Something else — and only the
  new values: new list price; new expiration date; off-market date; other changes. A price change asks for just the
  new price. Steps for unchecked boxes are left out; the steps tell her where to find the rest (search the listing
  for the MLS number; the listing contract date is on the signed listing contract). Cancellation asks for the
  off-market date and why; Cancel & relist for the off-market date, new price and new listing dates.
- **Counteroffer** *(owner request 2026-12-08)*: the Minnesota Realtors Addendum to Purchase Agreement: Counteroffer. Asks the purchase agreement date, then "What's changing?" boxes matching the form (Purchase price, Earnest money, Cash %, Mortgage financing %, Closing date, FHA/lender repairs, Seller-paid closing costs, Seller contribution to buyer's broker, Other) and only the checked values; steps for unchecked boxes are left out. At least one box must be checked.
- **Admin → Paperwork steps** (Deals; "Edit task templates" permission): edit each form's steps (fill-ins like
  {address}, {newPrice}, {lcDate}, {client}, {notes}; Change form steps can be "Only for" one box), reorder, remove,
  "Use the starting steps". **+ Add a form** adds your own (a name and steps; it asks for the property address and
  notes) and it shows in Request paperwork and the text assistant. Explicit Save/Cancel; AppSetting
  `paperwork.steps`.
- **By text** (owner's cell to their HQ number): "have Alyssa do a price change for Lach to 409,900". The assistant
  looks up the forms and what the deal already knows, asks for anything missing, then texts back the request and
  waits for **YES** before sending. "undo" takes the task back.

### 7.6 Sales *(owner request 2026-11-22; owner only; replaces the Google Sheet sync and the master file)*

Top bar **Sales** (after Events), seen only by the owner. **Only the owner can see this tab and any commission data**:
the page is "not found" for everyone else, every Sales action refuses non-owners on the server, and sales never appear
in search, exports, the API, the text assistant or the Claude connector. Money lives in its own table (`SaleMoney`).
- **Sale**: client name (last names, "Sharpe/Nguyen"), property address, city, ZIP, close date, side (buyer/seller),
  status (Pending / Closed / Fell through), source, initial source, lender, referred from, on time, linked contacts.
  Money: sale price, list price, seller contributions, commission %, gross commission, fees, net (commission after
  split and fees), split %, commission paid. Columns follow the master file's DATA tab.
- **Dashboard**: pick This month / This quarter / This year (and a year); every card follows that choice. Cards
  *(owner request 2026-11-22: "make what shows editable with different cards")*: **Customize** adds cards from a list
  (number tiles: Pending, Closed, Volume, Gross commission, Net income, Commission owed, Average sale price, Buyers vs
  sellers, Sale-to-list; tables: Every year, By lead source, By initial lead source (owner 2026-12-09: where the referral chain started; a sale with no initial source counts under its own source), By referral; charts include By initial lead source; charts: Volume / Sales / Net income by year,
  Month by month this year vs last, Volume by lead source; lists: Pending deals, Owed commissions), moves them (← →),
  sizes them (Small, Medium, Half width, Full width) and removes them (✕); Save / Cancel / "Start over with the usual
  cards". Saved in AppSetting `sales.dashboard`. **Open on** in Customize *(owner request 2026-12-12)*: the year the
  dashboard opens on: This year (changes on Jan 1, the default), Next year, or Always a fixed year (AppSetting
  `sales.startYear`); the Year dropdown still switches for a look. The usual cards: the six number tiles, Every year, By lead source,
  By referral. Charts show the numbers on hover. Each number tile also has **Below:** — what shows under the number:
  the usual line, % change vs last year, difference vs last year, last year's number, average per sale, % of volume,
  split %, number of sales, gross commission or nothing (only the choices that fit that tile).
- **Pending sales count** *(owner request 2026-11-25: "volume should just add all the sale prices together")*: every
  number (deals, volume, gross, net, averages, by source / referral, month by month) counts each sale dated in the
  period, closed or pending; fell-through sales never count. The **Pending** column says how many of those haven't
  closed yet; the Dashboard's first tile is **Sales** ("N still pending"). The commission tiles are **Commission not paid**
  (sales in the period not marked paid, pending ones included) and **Commission paid** (closed and marked paid); the
  list card is "Commission not paid" too. The Paid tile was added once next to Not paid on the saved dashboard.
  The first three tiles are **Sales** (closed + pending), **Closed sales** and **Pending sales**, all for the period:
  a pending sale counts only in the year (month, quarter) it's set to close (added once to the saved dashboard).
- **New years appear automatically** *(owner request 2026-11-25)*: every year that has a sale dated in it, closed or
  pending, shows everywhere (Summary rows, the Years and Year pickers, Every year, All sales' year filter). Summary
  and Every year have a **Pending** column (count · volume), so a year with only pending sales still shows.
- **Other income** *(owner request 2026-12-12)*: a Sales tab for money that isn't a sale's commission (revenue share, ARG checks, retainers, misc, insurance), by year, in columns the owner names, laid out like the yearly sheet. "Paste from your sheet" fills it from copied Google Sheet rows (heading row starting YEAR; Commission and TOTAL columns and the CAREER row are left out; a repeated heading gets the text above it). Save/Cancel. Summary's Total table, shown by year, adds Other income and Total income (Commission + Other income) so it matches the sheet's TOTAL. The owner's past amounts (2019–2026, without the 2018 $27,000 retainer already counted as sale commission) were loaded once on 2026-12-13 when the table was empty. Stored in AppSetting `sales.otherIncome`; owner only on the server; the activity log row has no dollar amounts.
- **Summary**: per year, Total / Buyer / Seller (deals, volume, average price, gross, gross %, net, split) plus Career,
  like the master file's SUMMARY tab. Closed sales only. **Show by** Year / Quarter / Month, and **Years**: every
  year or one year (Quarter and Month start on this year; the total row reads "2026 TOTAL", or CAREER for every year).
  Click a heading to sort (the total row stays last).
- **All sales**: filters (year, status, side, search) and an editable list; click a heading to sort by it (again to
  flip); **Columns** picks which of the master file's columns show (saved; "Back to the usual columns"); Edit opens every field and the linked
  contacts (gross and net recalculate from price, commission % and split; you can type over them). Remove is a
  two-step confirm (soft delete).
- **Import**: the DATA tab as CSV. Re-importing updates the same sales (matched by close date, side and street), so
  nothing doubles; a sale HQ already made from a contract (same street, within 45 days) is merged into it. Each sale is
  matched to contacts by property address and last names: sure matches are linked; unsure ones go to **Review** (pick
  a suggested contact, **Search…** any contact by name, "New contact", or "No contact"); sales with no possible contact create one
  ("Wagner & Schmidt", stage Past Client, the address for buyers).
- **From contracts**: adding a purchase agreement creates a Pending sale (price, commission % from the contract, the
  usual split = the newest closed sale's split, contributions, lender, source from the contact). Closing it marks the
  sale Closed with its close date; Fell through marks it Fell through, which takes it off the Sales tab (owner 2026-12-18); deleting the contract removes it; price or
  commission % changes update gross and net. A sale removed on the Sales tab stays removed. The first time the owner opens Sales, every open or closed contract
  already in HQ gets its sale.
- **Contact page → Past Sales card** (everyone): "N deals with Luke", each with address, side, close date and status.
  No money fields here: no commission, GCI or split. Fell-through sales are left off.
- **Referrals tab** *(owner request 2026-12-30)*: everyone who has referred the owner business (a contact's Referred by,
  linked or typed, and a sale's Referred from), most closed deals first: people referred (click to list them), closed and
  pending deals from them, volume, gross commission, last closing. Typed names not linked yet say "(not linked)" with a
  link to Admin → Link referrals. Owner only like the rest of Sales. `src/lib/referralBoard.ts` (tested).

## 8. Task templates and automations

- A **template** = phases of steps. Each step: name, timing (days before/on/after an anchor
  date), assignee, type (Task, Call, Text, Email), linked text/email template, condition,
  and optional "moves deal to {status}".
- **Anchor dates:** Start date, Phone call, Consult (the booked buyer/seller consultation, else
  the file's consult date), Final Acceptance, Inspection appointment (the purchase agreement's appointment date; owner
  request 2026-10-27), Inspection deadline, Written Statement, HOA Rescission,
  Closing. Steps can also be due **5 to 180 minutes before or after** (5, 10, 15, 30, 45, 60, 90, 120, 150 or 180; up to 3 hours added 2026-10-30; never past 11:59pm that day) the phone call
  or consult; they move with it. Steps timed from a date that isn't set yet **wait for it**; when
  the date is set or changes, the step's due date updates.
- **Conditions:** Always, HOA property, Built before 1978, New construction, Written statement included *(owner request 2026-10-20; not marked N/A on the contract)*, YES / NO material defect clause *(the contract's "Material defect clause?" answer; blank counts as no)*, FHA/VA loan,
  Condo/townhome. *(Later: Lead source is…, for the Stacie Rihl referral step.)*
- **Triggers:** when a buyer/listing moves to a status; when a buyer-side or seller-side PA
  is added; **when a contract goes pending** (each side; fired by Mark pending, steps timed from that day or the
  contract dates, owner request 2026-10-29); when a contract closes (each side, or **either side**: "When any contract
  closes (buyer or seller)", owner request 2026-10-31, with "Only when" **Buyer side** / **Seller side** for the steps
  that belong to one side; a step this person already got from that checklist in the last 90 days is skipped, so a
  client who sells and buys gets shared steps like birthdays and past-client tags once; post-close steps keep their
  dates on "Update the open deals" and no side-only step is added there, since the side isn't known after closing);
  *Editing a contract* re-checks "Only when" conditions (owner request 2026-10-29): if a changed answer (material
  defect, HOA, financing, year built, written statement…) flips a step's condition, open steps that no longer apply
  go to Trash (automatic sends turned off) and steps that now apply are added. Done steps stay. **when a phone call is booked**; **when a
  Buyer consult is booked**, **a Seller consult**, or **either one**; or none.
  Consult checklists can use **When done: move deal to…** too (buyer stages for a buyer consult, seller stages for a
  seller consult, both for either; owner request 2026-10-29). On an "either consult" checklist, a stage both sides
  have (e.g. Consult complete) shows once as "(buyer or seller)" and moves whichever deal the consult was for. A "When done" move also happens when the step is checked
  off by an automatic send or a scheduled text/email, not only by hand.
  Booking a consult again (after deleting or moving on from one) restarts that consult checklist's steps timed from the
  consult that were already done or deleted, dated from the new consult; open ones just move to it, and steps timed
  from the start date don't repeat (owner request 2026-10-29).
- **Text assistant** *(owner request 2026-10-30)*: a team member texts their HQ number from their cell in plain English
  and Claude does it in HQ, then HQ texts back exactly what was done (the receipt is written by HQ, not Claude). It can:
  find contacts and answer questions about them (phone, email, deal, key dates, open tasks); say what's on a day;
  **book events** on a contact's page with a Google invite ("Jack Rotman swing by house today 10:30am" → "Rotman - Swing by house", named like every appointment with the last name(s) first, owner request 2026-10-30; the client is
  invited when it's a meeting with them, plus the speaker and any teammate named) or **on the calendar alone** when no
  contact is involved ("dentist Fri 3pm"); a **buyer consult, seller consult or phone call** is booked as that type, like
  the Book button (owner report 2026-11-10: a consult booked by text didn't start the buyer deal): its checklist starts and a
  consult with no open deal of that kind starts one at Consult scheduled; move or cancel appointments; add tasks; log notes, calls and texts; and
  **text a client** (now or scheduled), which always waits for a **YES** reply. It can also read and **change a
  purchase agreement's terms** (owner request 2026-11-02: "move Ortiz closing to 11/25 and price 495k"): HQ texts back
  each change as "Close date: Tue Nov 17 → Wed Nov 25" and saves only on **YES**, through the same save as Edit (any term
  on the form; checked the same way; a moved pending date is marked Extended; checklists re-date and re-check "Only
  when"; calendar invites and the owner's Sales tab update); "undo" puts the contract back, date marks included. It also
  **reads photos** the owner texts to the HQ number (owner request 2026-11-03): a booking confirmation or other
  appointment screenshot goes on the calendar by itself (date, time and address from the photo; "Haircut - Jesse's
  Barber Shop"), a business card becomes a contact, and a photo with no words is acted on when it's plain what it
  calls for, otherwise it asks. Up to 3 photos per text; photos from anyone else are handled as normal texts. It can
  also **add a sticky note to the owner's whiteboard** (owner request 2026-11-03: "put on my board: call Mike about the
  Hopkins lot"), in the first open spot, any of the five colors; "undo" takes it off. Saving the whiteboard from a page
  opened before the note keeps the note (and then shows it). A **couple or two people buying/selling together** become one contact
  ("Jack & Adonis Smith") with both phones and emails, never two (owner report 2026-11-03). It can **combine two contacts**
  (everything moves to the kept one, duplicate phones/emails kept once, blank details filled, the other to Trash; can't be
  undone by text) and **delete a contact** (to Trash; "undo" puts it back); both wait for **YES**. It never describes HQ
  features it wasn't told about. "**undo**" reverses the last thing it did
  in the last two hours (a text already sent can't be undone). It asks rather than guesses (which Jack? what time?),
  remembers the last 30 minutes of the conversation, logs everything in Activity, and **only answers the owner's own
  cell texting the owner's HQ number** (owner decision 2026-10-30); anyone else's texts, including other team members',
  are handled as before (their cells still get "task …", "contact …" and check-in replies). It can also **add a
  contact** (name, phone, email, partner type; it checks for an existing contact with that number or email first; undo
  moves it to Trash), then go on with the rest of the request ("yes, his number is 952-567-9827" adds Mason and prepares
  the text). **Every text it sends for the owner is a group text that includes the owner's own cell** (owner request
  2026-10-30), so the owner sees the conversation; the YES prompt says "Group text to Mason Albee + your cell". If group
  texting is off in Admin, it goes to the contact alone and the receipt says so. **Several contacts in one group
  text** *(owner request 2026-11-22: "group text Ryan and Aaron")*: every number of every contact named, plus the
  owner's cell, in one group (up to 8 numbers plus the owner); the YES prompt names them all. With group texting off it
  says so and offers to text each separately. The Claude app connector's send_text takes the same extra contacts.
  "task …", "contact …" and check-in replies keep working as before. Needs ANTHROPIC_API_KEY (same as Ask Claude); it
  can't email, move deals or change contracts yet.
- **Ask by text** *(owner request 2026-10-30)*: a Task or Call step with a due date can tick **Ask by text when it's
  due**. At its due time HQ texts whoever it's assigned to, on their cell (Admin → Integrations "calls ring") from their
  HQ number: 'HQ check-in for Hayley & Beau: "Consult done?" Reply YES if it's done (moves them to Consult complete), or
  NO to leave it open.' **YES** (also Y, yep, done, 👍) checks the step off, which runs its "When done" (e.g. moves the
  deal), and HQ confirms by text; **NO** leaves it open. A reply answers that person's latest question from the last
  three days; any other text is handled as usual. No HQ number or cell: no text, a bell note, and the step stays on their
  list. Typical use: "Consult done?" 30 minutes after Consult, When done → Consult complete.
  The step can instead ask **"Did you set a consult?"** (e.g. "Book consult?" 30 minutes after the phone call): a
  reply like "buyer Wed 7pm", "seller tomorrow 10am", "11/6 6:30pm" or "Nov 12 at 3" books a Buyer/Seller Consult on
  their page exactly like Book (usual length, their emails and the team invited, a seller consult at their address,
  Google invite, the consult checklist starts), checks the step off and confirms by text. Buyer/seller comes from the
  reply, else their one open deal; a missing day, time or type gets one question back, and the next reply only needs
  what was missing (it's read together with the earlier one, owner report 2026-11-02); NO leaves it open. Someone with no
  open deal of that kind gets one started at **Consult scheduled** (else the first stage) with the consult date filled
  in, tagged Buyer/Seller, and that stage's checklist starts, the same as + Add buyer (owner request 2026-11-02).
- **Updating deals already using a checklist** *(owner request 2026-10-29)*: after saving a checklist that open deals
  already use, HQ offers **Update the N deals**, listing each one by name (the person, and the contract address, showing
  or deal when there is one; owner request 2026-11-03). Only deals still going count (and get updated): steps left on a
  closed, fell-through or deleted contract or deal are skipped, the same as on the Tasks page. Their open steps take the new name, type, phase, timing, message,
  "when done" and automatic send (re-dated from their dates); new steps are added; steps removed from the checklist, or
  whose "Only when" no longer fits, go to Trash. Done steps, steps someone deleted, dates set by hand, who a step is
  assigned to, and tag/stage steps are left alone. "Not now" keeps the old behavior (only deals that start it later).
- Templates are listed, created, edited and deleted in Admin → Task templates, with a steps
  editor.
- Seeded templates (from the FUB review, simplified): the five buyer status templates, five
  listing status templates, Buyer/Seller Under contract, Buyer/Seller Post-close, Phone call
  booked. New lead follow-up, Open house follow-up and Past client yearly check-in are kept
  without triggers (§17).
- Email/Text steps show **Draft email / Draft text**. In v1 this opens a pre-filled draft
  (merge fields from the person and contract) to review and send. Automatic sending is a
  later phase (§14).
  Built: the step picks its message template from a dropdown; Draft shows the filled-in
  message (template can be switched; empty merge fields are flagged) with **Copy** and **Open
  in email** (the person's email app). Gmail drafts replace Open in email once Gmail is
  connected.
  Merge fields (2026-10-16): client names, the team, and **every question on the purchase
  agreement and buyer/listing forms** (a new question becomes a merge field automatically),
  grouped in Admin → Text & email templates. Money, dates and times are written out
  ("$389,000", "Friday, November 20", "10:00am"). Commission, BAC and commission amount
  ({commission}, {bac}, {commission_amount}) fill in for everyone except {commission_amount}, which fills only for the owner ("See commissions", owner 2026-12-22).
  *Blank fields (owner 2026-12-22):* a line that is just a label and a field ("BAC being charged: {bac}") is left out
  when there's nothing on file, instead of showing an empty label. The composer shows a yellow "⚠ Missing" box naming
  what's blank, and Send asks once ("Send anyway?") before sending without it. Automatic checklist emails/texts still
  don't send with anything blank; they tell you what to fill in.
- **Change stage** step *(owner request 2026-10-21)*: sets the contact's stage (e.g. Past Client) when the template runs, like Add/remove tags (no task; noted on their timeline). The editor hides Assignee and Due on these steps and says so (owner 2026-10-29).
- **Automatic tag changes on close** *(new)*: a step type "Add/remove tags" so closing adds
  Past Client, Email Newsletter, Mailers, Petty Homes Event List, Real Estate Health Check
  and removes Buyer / Seller / Under contract.
- **How it behaves (built 2026-10-14):**
  - A file gets each template once; moving back to a status doesn't add its steps again.
    Template edits apply to deals that reach that point afterwards; existing tasks stay.
  - Steps timed from a contract date can't be re-dated by hand; they move with the contract.
    Waiving a date closes its open steps. Fell through removes the contract's open steps;
    Mark closed checks them off and starts the post-close template as the person's tasks.
  - Steps from closed files or ended contracts no longer show as open tasks.
  - "When done: move deal to…" only moves a file that isn't under contract. Closing a
    contract is always done with Mark closed.
  - Duplicating a template makes a by-hand copy so two templates don't both start.
  - Templates can also be applied by hand from a contact's Tasks card (start date, optional
    file). Admin → Task templates is open to roles with "Edit task templates".
  - "When a phone call is booked" templates start once booking calls is built (§10).

## 9. Tasks

- **One task list everywhere:** tasks typed on the Tasks page, a person's own tasks and
  checklist steps from their files are the same records. Checking one off anywhere checks it
  off everywhere.
- **Checked tasks slide off** *(owner request 2026-12-31)*: a checked task shows struck through for about a second,
  then slides off its list into Done today (reopen it there).
- **Done today** *(owner request 2026-10-28)*: at the bottom of Today, a folded "▸ Done today N" lists every task
  someone checked off since midnight Central (newest first) with the contact, who checked it off and the time. It
  follows the Me / Everyone / teammate picker: a person's list shows what they checked off and their own tasks someone
  else checked off; it always shows (with "Nothing checked off yet today" when empty) and starts over at midnight. Clicking the check reopens the task. Steps
  closed automatically (a waived date, a deal that fell through) aren't listed.
- **Assignment alerts** *(owner request 2026-10-23)*: when someone adds a task for a teammate (quick add with
  @name, the Create task pop-up, or adding while viewing their tasks) or changes a task's assignee to a teammate,
  that person gets a bell notification and, when Gmail is connected, an email to their pettyhomes.com address
  ("New task from Luke: …", with the contact, due date and a link to the task). Tasks you give yourself and steps
  created by task templates don't send alerts.
- **Order stays put** *(owner 2026-10-23)*: tasks sort by due date, priority and time, then title and contact, so
  same-day tasks keep their places when the board refreshes after a check-off (a repeating task's next copy shows
  right next to the one just checked).
- **Today** view: a board of columns side by side for Clients, Due for a touch, Important
  dates, Recurring, Misc, plus any user lists set to show on Today. Overdue items marked in
  red. Opening a task slides details over the board; clicking anywhere outside it closes it, like the × (unsaved edits keep it open with a reminder; owner request 2026-10-21). On a laptop or bigger every Today column (up to 6) fits on one row with compact cards (title, contact, due date, initials) *(owner request 2026-10-21)*.
- **Upcoming** *(owner request 2026-10-20)*: under Today in the sidebar; every task due after
  today from every list, grouped by day (Tomorrow, then each date). Follows the Everyone / Me /
  teammate filter.
- Quick add while the filter shows a teammate makes the task **theirs** (shown as "For Alyssa"
  before you add; an @name in the text still wins). Everyone or Me → the person typing.
- **Due for a touch is the owner's list** *(owner request 2026-10-21)*: it shows for Everyone or the owner, never in a teammate's view (Alyssa's Today has no touch column).
- **Lists (sidebar):** Today, Upcoming, then built-in lists and user lists in one order.
- A contact opened from Tasks shows **‹ Prev · 3 of 12 in Today · Next ›** to step through the people
  in the list you came from, in the order shown *(owner request 2026-10-20)*.
  - Built-in: **Clients** (grouped by client, click name to open), **Due for a touch**
    (people past their follow-up frequency **since their last text**; **last text counts the owner's texts only** *(owner 2026-11-06: "it should not count if alyssa texts someone")*: texts sent from or received on the owner's HQ number, and texts the owner logs or checks off; a teammate's texts still count as **last contact** (bulk **Mark texted** sets it for anyone who uses it); texts are the touch, owner decision 2026-10-14 — calls and emails don't restart it; the card shows "Last text …"; **Log text** records a text on their timeline and restarts the clock, as do logging a text on the timeline, checking off a text task (incl. "Text Happy Birthday"; it's logged on the timeline as a text, not "Task done"), the bulk action **Mark texted**, and the last text date pulled from Follow Up Boss; **Spread out** *(owner request 2026-10-15)*: "Show 5 a day" gives everyone due right now a day to appear — the first 5 today, the next 5 the next weekday, and so on — without faking texts, so timelines and "Last text" stay true; anyone not texted stays on the list; **Undo spread out (N waiting)** puts everyone back right away; **weekdays only** *(owner request 2026-10-24)*: the list shows Monday to Friday and is empty on Saturday and Sunday; spreading skips weekends (started on a weekend, the first batch is Monday), and clicking Spread out again re-spreads everyone due, including people already waiting), **Important dates** (each birthday/homeiversary task shows the
    name and mailing address with **Copy**, for writing the card without opening their page; a birthday is addressed to just the
    birthday person with their last name ("Lena Ortiz"), a homeiversary to the mailing name; owner request 2026-10-27), **Recurring**,
    **Misc** (any task with no client).
  - User lists: create, rename, delete (tasks are kept).
  - **Edit columns / Edit:** reorder every list, untick "On Today" to hide one from Today,
    rename/add/delete user lists. Save / Cancel.
- **Leads** *(owner request 2026-12-29)*: a built-in Today column next to Due for a touch. Due-for-a-touch people
  whose stage is picked for it (Tasks → Leads → Change; at first, stages named like FSBO, Canceled, Expired, Withdrawn)
  show under Leads instead, so clients, leads and sphere touches are separate. Same Log text button and Monday–Friday
  rule; the owner's list like Due for a touch. AppSetting `touch.leadStages`.
  Spread out and Undo spread out work per column *(owner report 2026-12-29)*: spreading Due for a touch never
  hands its daily slots to Leads people, and Leads has its own Spread out. Both follow-up lists always show their Spread out bar
  (greyed out when no one is due), each with its own "a day" number remembered on that computer *(owner 2026-12-29)*.
- Tasks sort themselves: linked to a client → Clients; repeating → Recurring; birthday or
  homeiversary → Important dates; `#list` → that list; anything else → Misc.
- **Task notes** *(owner request 2026-12-17)*: once saved, notes show as text (web links clickable) with an Edit button; Save closes the box.
- **Quick add** has a calendar button beside Add to pick the due date (it wins over a date typed in the words; × clears it; owner request 2026-12-08). A **Repeat** button beside it opens the same repeat choices as the task panel (Daily, Weekly, every weekday, Custom: days of the week, day of the month, 2nd Tuesday…), so a task can repeat from the moment it's added (wins over a repeat typed in the words; × clears it; owner request 2026-12-17). Natural language: "call lender re Ortiz Fri 9am", "rent check every
  month", `#list`, `@alyssa`, today/tomorrow/weekday/next week. A name after re/for/with links the contact only when it's obvious: the only contact with that name, or the only one that also has the next word ("for Jack and Megan" → Jack & Megan Schultz, "for Jack Rotman"). If it could be several people it links no one, keeps the words in the title and goes to Misc, and the reply says so (owner request 2026-10-30).
- Contact names on task rows and Due for a touch highlight on hover and open the contact (owner request 2026-10-15); clicking elsewhere on a task opens its details.
- Assignee filter: Everyone / Me / each team member; the choice is remembered on each device (owner request 2026-10-15).
- Task details: title, due date (steps timed from a date like "Closing + 1 day" can be given their own date; then they stay put instead of moving with that date; owner request 2026-10-21), time (12-hour, 15-minute steps; the Create task pop-up has the same picker), repeat (daily, weekly, every other week, monthly, quarterly, yearly; quick add understands "every other week", "biweekly", "quarterly" and "every quarter"; quarterly added 2026-11-01; **Every weekday (Mon–Fri)** and **Custom…** added 2026-12-16: every N days, weeks, months or years; weeks on chosen weekdays; months on a day of the month (1–31 or the last day) or the 1st–5th/last weekday, e.g. the 2nd Tuesday. Picking a pattern moves the due date to the first day that fits, shown before Save; the next copy lands on the next day that fits),
  list, assignee, linked person (**Unlink** beside it takes a plain task off its contact on Save, so it moves to Misc; deal checklist steps and Important dates tasks stay linked; owner request 2026-12-08), checklist source and timing, notes (behind "+ Add notes"
  until used), delete. Save changes / Cancel. No priority or subtasks (owner decision
  2026-10-14; subtasks already on a task still show so nothing is lost).
- Deleting a task (two-step) moves it to Trash; an Admin can restore it within 30 days.
  Checking off a repeating task creates the next one; checked-off tasks stay visible (struck
  through) until you switch lists, so a mis-click can be undone.
- **Important dates tasks** come from each person's birthdays and homeiversary and the rules
  in Admin → Date reminders, titled with capitals: birthdays add whose it is ("Text Happy
  Birthday · Lena"), homeiversaries are just the action ("Send Homeiversary Card")
  (default: text happy birthday/homeiversary on the day to
  everyone; send card 7 days before to Past Clients). Shown up to 60 days ahead. A homeiversary set from a closing first comes up a year later (no card for the closing itself; owner report 2026-10-20). They also show on
  the contact's Tasks card, where checking one off works the same (owner report 2026-10-17). On the contact's Tasks card, checked-off tasks drop to the bottom (crossed out, so a mis-click can be undone) until the page reloads (owner request 2026-10-21). The card shows **Overdue** first, then **Today**; later tasks and ones waiting for a
  date sit under **▸ Upcoming (N)**, closed until clicked (owner request 2026-10-28).
- **Task alarms:** a task with a set time rings for the person it's assigned to when it comes
  due: a pop-up over every page (Done · Snooze 5 min · Open contact · Dismiss), a chime that
  repeats every 2 seconds, a flashing tab title, and a desktop notification once they click
  "Turn on". A task that came due in the last 3 hours (computer asleep) still rings. HQ must
  be open in a browser tab, and the browser only plays sound after one click on the page.
  Moving the task to a new time rings again.
- **Ask Claude** *(owner request 2026-10-14)*: a mic button in the top bar on every page. Say
  (or type) what to add — "remind me to call the Ortizes Tuesday at 2", "note on Sam: they
  want a bigger yard, @Alyssa send them listings", "log a call with Pat, left a voicemail".
  Claude looks up the contacts by name and proposes tasks (title, contact, assignee, day,
  time) and notes / logged calls / logged texts (with @mentions, which notify the teammate).
  **Nothing saves until you review the cards** (edit, untick, Start over) and click Save;
  saving uses the normal Add task / Add note rules (permissions, activity log, bell). On a
  contact's page, "them" means that contact. If a name matches several people, Claude asks
  instead of guessing. Talking uses the browser's speech-to-text (Chrome, Edge, Safari);
  elsewhere type, or use the phone keyboard's mic. Off until `ANTHROPIC_API_KEY` is set in
  Railway (Admin → Integrations); what's said and the matching contact names go to
  Anthropic's API to be read (not used for training) and aren't logged in HQ.

## 10. Appointments

- Contact page **+** menu: **Book phone call, Book Buyer Consult, Book Seller
  Consult, Book showing, Other appointment**.
- **Admin → Appointment types** *(owner request 2026-10-27)*: the five built-ins (Phone Call 30 min, Buyer Consult,
  Seller Consult, Showing, Appointment 60 min) can be renamed and given a different starting length, not removed
  (the call and consults start task templates); add your own (e.g. Listing Appointment, Final Walkthrough) with a
  name and length. Your own show in + Book before "Other appointment" and book like it.
- Title fills in as **"Last Name - Appointment"**, or "Last/Last" for a couple with
  different last names (e.g. "Ortiz/Brooks - Phone Call"). Editable; Other requires a name.
- Times are picked in 15-minute steps (also the PA inspection appointment, which starts
  at 12:00pm). Appointments can be edited; moving a booked call moves its steps.
- Fields: date, start, end (call 30 min, others 60), location (phone number for calls,
  property address for showings), invitees (client + team, tick to include). Each email on the contact is
  its own choice (e.g. Megan and Jaylen), all ticked to start; untick anyone who shouldn't get the invite
  *(owner request 2026-10-24)*. **+ Add someone** *(owner request 2026-11-03)* invites anyone else: search any contact in HQ and pick
  one of their emails, or type an email address; they show as a removable chip and get the Google invite too.
- The contact page Appointments card lists upcoming appointments, then "Past appointments
  (N)"; contract dates show as "From contract". Delete is two-step.
- **Phone call** also starts every template triggered by "When a phone call is booked"
  (default: initial phone call scheduled email today; call reminder text and hold phone call
  on the call day; schedule consult the day after) and logs it on the timeline. Can also be
  booked from Add person.
- **Moving or cancelling a phone call** *(owner request 2026-11-02)*, in HQ or by text to the HQ number: moving it
  re-times the open steps timed from the call (minutes-before reminders move with it; automatic sends keep their
  picked time on the new day). Cancelling it, when the person has no other call, removes the call's checklist steps
  that haven't happened yet (timed from the call or from a "Phone call booked" checklist), including scheduled
  automatic texts/emails; done and sent ones stay. "undo" by text puts them back. Changes made directly in Google
  Calendar don't come back to HQ; move or cancel the call in HQ.
- **Cancelling a buyer/seller consult** works the same way *(owner report 2026-11-02)*: with no other consult left, the
  steps from "a consult is booked" checklists that haven't happened yet are removed (automatic texts/emails and check-in
  texts included; done and sent ones stay) and other consult-timed steps wait for a date; with another consult on,
  they move to it. "undo" by text puts them back. A deal started for the consult stays.
- **Buyer/Seller Consult** for someone without that file offers "Also start a
  buyer/listing at Consult scheduled" and opens that form with the consult date filled in.
- **From the contract:** inspection appointment, inspection deadline (11:59pm), Written
  Statement deadline and "Close Date HOLD" appear automatically while a contract is active.
- **Google Calendar** *(built 2026-10-15, ahead of Phase 3 at the owner's request)*: an Admin
  connects once (Admin → Integrations → Connect Google Calendar; one connection for the team,
  on the connecting Admin's calendar). Booking, editing or deleting an appointment updates its
  event and emails the ticked invitees. While a contract is active, its inspection
  appointment, inspection and Written Statement deadlines and Close Date HOLD are calendar
  events that invite **only the team and the client** (never lenders, title, the other agent
  or other partners; owner decision 2026-10-14); they update when dates change and are
  removed when the contract closes or falls through. If Google is unreachable, HQ still saves. New events show
  teammates as already **going** (their invite is accepted for them, owner request 2026-11-03); clients and partners
  answer for themselves. Every guest, clients included, sees the event's description, so contract-date events say just the property address and appointments have none (owner 2026-11-03).
  Deleting an appointment's event **in Google Calendar** deletes the appointment in HQ too, within about 3 minutes
  (owner request 2026-11-17); only the connected calendar counts (a teammate removing it from their own calendar
  doesn't), and contract-date events aren't affected.
  Until connected, appointments are stored in HQ only.
- *Later:* booking a call for someone who already has one upcoming becomes **Reschedule
  call** *(decided, §17)*.

### Weekly emails *(owner requests 2026-11-04)*

- **Admin → Weekly emails**: three reports HQ builds from the deals and emails once a week, like the ones the assistant
  wrote by hand. Each has its own on/off (off until turned on), day and time (default Monday 8:00am Central), sender (a
  teammate's own Gmail, else HQ's connected Gmail), recipients (the owner by default), a preview as it would go out today
  and **Send a test now** (to everyone in its To box); if one can't send, the owner gets an alert. Addresses are Google Maps links.
- **Contingency deadlines** ("Weekly Contingency Report - Week of November 2nd"): the deadlines still open on every
  active contract (Inspection, Written Statement unless N/A, HOA doc rescission when there's an HOA; met and waived left
  out) for **This Week** and **Next Week** (Monday–Sunday), each split into **BUYERS** / **SELLERS** ("NONE" when empty),
  each "SHARPE/NGUYEN | Tuesday, 11/03", the address and the deadline.
- **Closings** ("Weekly Closing Report - …"): **This Week** (including ones already marked closed this week, shown
  **CLOSED**), **Next Week** and **Further Out** (and active contracts with no closing date), buyers / sellers, each
  "BUYER | Friday 11/06 | Weesner" and the address.
- **Listings** ("Weekly Listing Report - …"): open listings not under contract, by stage: **Active/Coming Soon** (stages
  named Active or Coming soon; "Coming Soon - goes active <date>" from the Active date), **Upcoming** (other listing
  stages, with photos and active dates) and **Withheld/No Timeline** (stages named withheld, hold, paused or no timeline);
  consult stages are left out. Each the seller's last name and the address.

### Tasks → Scheduled *(owner request 2026-11-03)*

- A page for everything waiting to go out, for **every contact**: scheduled texts and emails, automatic checklist texts
  and emails, and check-in texts to the team, soonest first, each with when, the contact (linked), who it's to, who it's
  from and which checklist; click to read it in full; Cancel / Turn off as on the contact page; filters Everything /
  Texts / Emails / Check-ins / Didn't send. Linked as **Scheduled** in the Tasks sidebar, under Upcoming. Each contact's own
  Scheduled box stays on their page.
- Purchase agreement people (owner report 2026-11-03): "Save as contact" links an existing contact only when it's a
  partner of that section's type (a Lender for Buyer's Lender) by email or name, else any partner; a client who shares
  the email (a lender who's also a client) is never linked.

### Showings from ShowingTime *(owner request 2026-11-01)*

- *(Owner report 2026-11-23)* The real cause: some ShowingTime emails are HTML only, and HQ's HTML-to-text left
  "Buyer&#x27;s" undecoded, so "Buyer's Agent Details" wasn't found. HTML-to-text now decodes numbered characters.
  Also: a listing's "SHOWING CONFIRMED" email with no **Listing Contacts** section was skipped
  (HQ looked for the agent only up to that heading); the agent is now read up to whatever follows. A confirmation /
  cancellation HQ still can't read is logged as **Didn't work** and alerts the owner (bell), never skipped quietly.
- *(Owner report 2026-11-23: a buyer's agent got the same text twice)* A showing is "already in HQ" when it has the same
  ShowingTime number **or** the same side, date, start and street (two reads at the same moment wait for each other);
  showings saved twice were cleaned up once (the copy
  and its unsent texts removed).
- **Admin → Showing emails** *(owner request 2026-11-23: "somewhere I can track this feature")*: each inbox HQ reads
  (the shared Google connection and anyone's own Gmail) with "Read OK, last <time>" or why it couldn't read; and every
  ShowingTime email HQ read (newest first, last 80) with what it did: **Added** (the showing, which contact, how many
  checklist steps started, or "already past"), **Updated** (cancelled / rescheduled), **Skipped** and why (not a
  confirmation HQ knows, not our listing, our own agent, already in HQ), or **Didn't work** and the error. **Look again
  (last 3 days)** reads Gmail now; anything already in HQ is skipped. Subjects and outcomes only, never the email.

- HQ reads ShowingTime's emails in the Gmail it already syncs (now also on the app's own minute timer, at most every 3
  minutes, so it works when nobody has HQ open). Only **"SHOWING CONFIRMED | …"** (also "2ND / 3RD … SHOWING CONFIRMED", a repeat visit, owner report 2026-11-09) (and the "CONFIRMED / CANCELLED / RESCHEDULED | Showing | <address> | <day>, <m/d> <time>" style some offices send, owner report 2026-11-13: a cancellation in that style was missed and the offer text still went; a cancellation is matched to its showing by house number, street, day and time, on either side) (someone showing one of our
  listings, "Presented by" a team member) and **"YOUR SHOWING CONFIRMED | …"** (a showing we booked for a buyer, owner
  request 2026-11-03) start anything. Walk-throughs, agent previews, appraisals and feedback emails are ignored.
- **Showings we book for a buyer** (owner request 2026-11-03): the **listing agent** ("Listing Presented By") is found or
  added the same way, the showing is saved on them (Showings card: "we showed their listing"), and checklists that start
  **"When a showing we booked for a buyer is confirmed (ShowingTime)"** run on them. A starter checklist, made once,
  **"Buyer showing · ask about offers"**: an automatic text from the assistant to the listing agent 60 minutes before the
  showing, text template "Ask listing agent about offers": "Hi {first_name}, this is {my_first_name}, {agent_name}'s
  assistant. {agent_first_name} is showing {showing_address} today. Can you let us know if you have any offers when you get
  the chance? Thank you!" (texts still wait out quiet hours). When the listing's instructions say **no text messages**
  ("emails only", "do not text"), its automatic texts don't send and stay as tasks ("email or call them instead").
  YOUR SHOWING CANCELLED / RESCHEDULED work like the listing-side ones.
- The buyer's agent is found by email or mobile; if they aren't in HQ they're added (Realtor, their company, mobile and
  office phones, email, stage Industry Partners). The showing is saved on the agent (address, MLS ID, date, start–end,
  the seller when the listing contact is in HQ, "Total # of Showings") with a timeline note, and checklists that start
  **"When a showing is confirmed on one of our listings (ShowingTime)"** run on the agent, but only for showings still
  ahead. The same email in two inboxes is read once (ShowingTime's confirmation number).
- Checklist timing can be minutes before/after **Showing** or **Showing ends**. A text/email step can tick **"Use the
  listing's own template (matched by address)"**: the text template whose name has the showing's house number, first
  street word and "Showing" (not "Feedback"), like "SPC 8841 Nicollet Buyer Agent Showing Text"; other templates for
  the listing ("MLS Favorite") are skipped; the step's picked template is the fallback. Automatic sends go to "Client(s)",
  which on these steps is the agent. Merge fields: {showing_address}, {showing_date}, {showing_time},
  {showing_agent_company}.
- **SHOWING CANCELLED** turns that showing's texts off (steps to Trash) and marks it Cancelled. **SHOWING RESCHEDULED** is
  a request: the old time's texts are turned off and it shows "Moved"; the new time starts fresh when its "SHOWING
  CONFIRMED" arrives.
- The agent's contact page has a **Showings** card (address, day and time, Confirmed / Shown / Cancelled / Moved, the
  seller linked, "Showing N on this listing").

## 11. Messages (texting) — built, off until Twilio is connected

- **Send text → + Add:** send the same text to another contact or a typed number too; each gets their own
  text (US business texting can't do group texts), and replies come back separately *(owner request
  2026-10-20)*. In the + Add search (texts and emails), each number and email shows whose it is from its label, e.g.
  "612-839-1903 (Gayleem)" on a couple, and the added chip reads "Gayleem · 612-839-1903" (generic labels like
  Mobile or Home aren't shown) *(owner request 2026-10-28)*.
- Two-way SMS from **each team member's own business number** *(owner decision 2026-10-20: Luke and
  Alyssa each have a number)*, plus missed calls. No email here (email stays in Gmail).
- **Texting as a teammate** *(owner request 2026-11-21, owner only)*: in Messages, switching to a teammate's texts lets
  the owner reply, react and start group texts from that teammate's HQ number; on a contact (and Draft text), a **From**
  picker under the message box chooses whose number it goes from. Each text still records who sent it. Schedule is only
  offered from your own number. Teammates still only text from their own number. Replies come back to that teammate's
  number (their bell).
- **Messages layout** *(owner-approved cleanup 2026-10-28; folders like FUB at the assistant's request)*: three
  columns filling the screen height. Left: + New message, whose texts, then folders **Inbox · Unread · Scheduled ·
  Archived** with counts. Middle: search, then the conversations (initials, 👥 for a group, a red "!" for a missed
  call, name, last message, time, unread count), or under Scheduled the texts set to go out from that number (to whom
  by name, when, the message, Cancel; "Not sent" with the reason). Right: initials and name (no number for a saved
  contact) with Call, Archive and ⋯ (Delete); the thread scrolls and the reply box stays at the bottom: a one-line
  box that grows as you type, with Template, 📷, 😊, Schedule and Send beside it and the from-number, count and + Add
  in small print under it.
  On wide screens a fourth column, **Contact** / **In this text · N** *(owner request 2026-10-28)*, shows each
  contact in the conversation (link to their page) with stage, assigned to, and each open buyer / seller deal: its
  status, or "Under contract · closing Nov 17" with the address. Teammates' cells aren't listed. Group replies use the
  same one-line box.
- **Messages page:** conversations on your number (switch to a teammate's to read theirs; you can only
  send from your own); **+ New message** (find a contact, pick their number) and **All / Unread / Archived** tabs
  *(owner request 2026-10-20)*; **Archive** on a conversation works like email *(owner request 2026-10-28)*: it
  leaves All and Unread for Archived (and is marked read), and comes back to the inbox by itself when a new text
  or missed call comes in; **Move to inbox** undoes it; archiving never deletes anything (Delete still does); unread counts on the Messages tab; bubbles show Sending / Sent / Delivered / Not
  delivered with the reason; refreshes every 15 seconds. **Send text** on a contact's timeline and in
  **Draft text** on checklist steps (template, "/name" in the message; the task is checked off).
  Draft text lists each of the contact's numbers with whose it is ("Emma 952-607-6774", from the phone's label, else
  the contact's name), all ticked; two or more go as one group text (group texting on), else one text each.
  **Copying the owner in** *(owner request 2026-10-28)*: when a teammate (Alyssa) uses Draft email or Draft text,
  the owner is added and ticked to start (untick to leave out): their email, or in a group text their cell from
  Admin → Integrations ("calls ring"); in Messages that cell shows as their name.
- Incoming texts and missed calls show a **small card in the bottom-right corner** with one chime for the number's
  owner; it never blocks the page *(owner request 2026-10-28)*. One row per conversation (newest message, "+N more",
  Open), at most 3, then "And N more in the bell"; × dismisses; it hides by itself after 20 seconds unless the mouse
  is on it (the bell keeps everything). When HQ is in a background tab and the browser allows notifications, a
  desktop notification shows too. Nothing pops up for the conversation already open, and opening a conversation
  clears its alerts in the bell *(owner request 2026-10-27)*.
- **Calls** to a number ring HQ in that person's browser while HQ is open (Answer / Decline pop-up), and their cell
  too if one is set in Admin → Integrations (Luke), showing the caller's number (if the carrier refuses that, it
  rings again showing the business number); whoever answers first takes it. Not answered in 20 seconds → the caller
  hears "Sorry we missed your call, please text this number". Unanswered calls are logged as missed calls in
  Messages and on the contact's timeline.
- **Calling from HQ** *(owner request 2026-10-27, like FUB)*: **Call** in Messages and a phone number on a contact
  call from the person's HQ number through the computer's (or phone browser's) microphone and speakers; no cell is
  involved. A call bar shows the timer with Mute, Keypad and Hang up. With recording on, the person called hears
  "This call may be recorded" as they pick up. The call goes on the contact's timeline ("Alyssa called from HQ
  (952-…) · 4 min", or No answer). HQ creates its own Twilio API key and calling app the first time (secret stored
  encrypted), so there's nothing to set up. Without an HQ number, Call falls back to the device's dialer.
- **Answered calls** *(owner request 2026-10-22)* go on the contact's timeline: "Answered: Called Luke's business
  number (952-243-7646) · 4 min", and count as contact. Calls from a number not on a contact are kept and land on
  the timeline when the number is linked or added from Messages.
- **Call recording** *(owner request 2026-10-22)*: on by default, with an Admin → Integrations → Texting switch.
  Callers first hear "This call may be recorded." (MN needs only one side's consent; the notice covers callers
  from all-party states). Recording starts when the call is answered (missed calls aren't recorded); a **▶ player**
  under the call on the timeline plays it for signed-in users only (HQ passes the audio through from Twilio, never
  a public link). Recordings are stored in Twilio (about $0.0025 a minute; first 10,000 stored minutes free);
  delete them in Twilio → Monitor → Call recordings if ever needed.
- HQ only texts phones saved on the contact, or back to someone who texted that number. Texts sent and
  received go on the contact's timeline ("Sent:" / "Received:") and count as their touch.
- Threads sorted like iMessage; unknown numbers can be added as a new person or linked to an
  existing one; delete thread (two-step); call back; make task / follow-up task.
- Texts appear on the contact's timeline.
- **Off by default.** Until Twilio keys are present in Railway, Messages shows "Texting not
  connected" with setup steps, and "Send text" on contacts is hidden; "Log text" still
  works.
- **Turning it on:** owner creates a Twilio account, buys a number per person, completes carrier
  business-texting registration (A2P 10DLC), adds TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in Railway,
  then picks each person's number (and enters a cell to forward calls to) in Admin → Integrations. The
  number is a **drop-down of the numbers in the Twilio account** *(owner request 2026-10-22)*; one already
  used by a teammate is greyed out with their name. If Twilio can't be reached it's a typed box. Saving points
  the number at HQ in Twilio. Steps in docs/ops.md.
- **Group texts** *(owner request 2026-10-22; FUB had them)*: Admin → Integrations → Texting switch ("Group
  texts", off until turned on). A group text that includes a team number reaches HQ as a plain text listing the
  group's other people (Twilio's OtherRecipients); with the switch on HQ keeps it as **one thread** marked GROUP
  (the same people = the same thread), each message labelled with who sent it. **Send to group** replies to
  everyone from that person's number through a Twilio Conversation made for the group on the first reply (Twilio
  allows 10 people, us included). **+ New message** → two or more contacts' numbers → **Send to N people** starts
  one. On a contact, **Send text** starts with every one of the contact's numbers as a chip with its label
  ("612-555-0101 (Sam)") and the owner's cell, each with × to leave it out (a removed number stays as a dashed
  "+ number" to add back; owner request 2026-10-28), and sends one group text (group texting off: one text each). Group messages go on the timeline of every contact in the group, once per
  contact even when a couple's two numbers are both in it. A text Twilio delivers twice (plainly, SM… or MM… for picture/group texts, and through the group's
  Conversation, IM…, even at the same moment) is saved and alerted once; doubles saved before 2026-10-24 were
  removed once. People who replied STOP block sending to
  their group; the daily limit counts group texts. Turning the switch off closes HQ's Conversations; earlier split
  threads stay as they were. Deleting a group thread in Messages also ends its Conversation. Twilio's Conversations
  fee: first 200 people a month free, then about $0.05 per person a month.
  Admin → Integrations warns under a number when Twilio says it can't receive MMS, and (switch on) lists **Recent
  incoming texts and calls (troubleshooting)**: time, plain or Conversation, last 4 digits of the numbers, field
  names, never message text; calls show whether HQ rang the cell and how that went (answered, no answer, failed + error code).
- **Photos** *(owner request 2026-10-23)*: photos texted to a business number (one-to-one or group) show in
  Messages (HQ passes them through from Twilio to signed-in users only; a photo with no words says "📷 Photo" in
  lists, alerts and timelines). **📷** on the text boxes (Send text, Messages, Send to group) attaches up to 5
  JPG/PNG/GIF photos; they upload to the file storage and go as picture texts (MMS). In a group text each extra
  photo is its own message. Needs File storage connected.
- **Names, not numbers** *(owner request 2026-10-28)*: recipients show as names everywhere a text is written or
  scheduled: a number's label when it names someone ("Emma"), else the contact's name, "Your cell" / "Luke's cell"
  for a teammate's cell; the number only shows on hover, or when two chips would read the same.
- **Template pickers** open upward when they're near the bottom of the screen, like the Messages box (owner report 2026-11-11).
- **Scheduled texts** *(owner request 2026-10-28)*: **Schedule** sits next to every Send text (contact page, deal,
  Messages, group texts, and Draft text on checklist steps). It opens a calendar date and a time in 30-minute steps
  from 8:00am to 8:00pm Central (quiet hours), at least 5 minutes ahead and within a year. The text goes out from the
  scheduler's own number within a minute of that time, even if nobody has HQ open (the app checks every minute; no
  separate worker needed), to the same people it would have gone to then (two or more numbers = one group text when
  group texting is on). It goes on the timeline when it sends, counts toward the daily limit, and still respects
  STOP. A checklist step scheduled from Draft text is checked off when it sends. The contact page lists **Scheduled
  texts** (when, to whom by name, by whom, the message shortened; click it to read the whole text) with **Cancel** for the person who scheduled it or anyone allowed to
  delete records; one that couldn't send shows "Not sent" with the reason for a week, and the scheduler gets a bell
  alert. The **Scheduled** box is its own section at the top of the contact page's middle column, above the deal tabs
  (owner request 2026-10-30; **on a phone it's right under the contact info**, owner request 2026-11-07), whenever anything is set: one-off scheduled texts and emails, automatic checklist
  texts/emails, and check-in texts from "Ask by text" steps (to whom: the teammate's cell, with the question it will
  ask; **Turn off** stops the text and keeps the step). **Not a task while it's set to send** (owner request 2026-10-30, so nobody sends it twice by hand): an automatic checklist text/email, an "Ask by text" step until its check-in text goes out (and it doesn't ring as an alarm while the text waits for your reply either, owner report 2026-11-02), and a step someone scheduled a text or email for (Draft → Schedule), stays off the Tasks page, the contact's Tasks card, alarms and the Pipeline "next task" until it sends (then it's checked off). It still shows in the Scheduled box and on the deal's checklist; if it fails, is turned off or the scheduled send is cancelled, it's a normal task again. **Turn off** is for that one person only and sticks, even through "Update the open deals"; it can't be switched back on (send it by hand from Draft, which also checks it off). Each automatic or check-in row names the checklist it came from ("Automatic text from the "Consult scheduled" checklist: …"). Automatic and check-in steps still waiting for their date show
  "No date yet" / "Waits for its date" and start counting down once the date they're timed from is set. One whose send time has already passed (e.g. a 9:00am email on a call booked at 9:22am) shows "Sending now" and goes out within a minute (owner report 2026-11-02). Steps added before 2026-10-30 that lost this while waiting for a date get it back once on deploy (only ones due after today start waiting to send).
- **Appointment merge fields** *(owner request 2026-10-29)*: text and email templates can use the person's upcoming
  appointments (today's only if not started yet): {next_appointment} ("Tuesday, November 3 at 2:00pm"), its date,
  time, type and location, and {next_consult} (buyer or seller), {next_showing}, {next_phone_call}. Listed under
  "Appointments" in the merge field picker.
- **{hq_link}** *(owner request 2026-11-02)*: "Link to this contact in HQ (team only)", under Team: the contact's page in
  HQ, for texts/emails to teammates (e.g. an automatic step that tells Alyssa about a new lead). Only signed-in
  teammates can open it. Client phone, email, street, city and first names are listed under Client.
- **Scheduled emails** *(owner request 2026-10-29)*: **Schedule** sits next to Send email (contact page and Draft email
  on checklist steps), with the same calendar date and 30-minute times as texts. It goes out from the scheduler's Gmail
  within a minute of that time (same minute timer), with its recipients, signature choice and attachments, goes on the
  timeline, and checks off the checklist step it came from. The contact page's Scheduled list shows it ("Email:
  subject…") with Cancel; one that couldn't send shows "Not sent" with the reason and a bell alert.
- **Automatic texts and emails from checklists** *(owner request 2026-10-29)*: in Admin → Task templates, a text or
  email step that has a due date can be set to **Send automatically**. Each step picks the time (5-minute steps, owner request 2026-11-04;
  8:00am–8:00pm Central, on the step's due date; a step timed in minutes before/after an appointment uses that time; or **Right away** (owner request 2026-11-02): within a minute of the checklist starting when the step is due that day, 8:00am on a later day, texts still waiting out quiet hours),
  **from** whom (whoever the step is assigned to, or a named teammate: texts go from their HQ number, emails from
  their own Gmail when connected) and **to** whom: the client(s), any of the deal people on the contract (lender,
  title, agents, TC), Luke and/or Alyssa (their cell for texts). It sends on its own, no approval, using the step's
  message template filled in for that person and deal at send time. Because it rides on the step's due date, it moves
  when the contract date it's timed from changes. When it sends, the step is checked off by the sender, and it goes
  on the timeline (texts to two or more numbers go as one group text when group texting is on; texts still respect
  STOP, quiet hours and the daily limit). Anyone with nothing on file is skipped and noted on the step. It doesn't
  send (and the step stays open to do by hand, the sender and assignee get a bell alert) when no template is picked,
  a merge field the template needs is blank, or nobody has a number/email. Automatic **texts** wait out quiet hours (before 8am / after 8pm Central) and go at 8am; emails go any time (owner 2026-11-01). Upcoming automatic steps show on the
  contact page's Scheduled list (and texts in the sender's Messages → Scheduled) with **Turn off**, which keeps the
  step as a normal one to do by hand; clicking one shows the message it will send, filled in for that person now (with
  any details still missing). An automatic step always keeps its picked time, even when the consult or call it's timed
  from moves. The checklist marks them "Auto" (red "Auto · not sent" with the reason when
  one failed).
- **Templates in group texts** *(owner request 2026-10-28)*: the Template box and "/name" work when replying to a
  group and when starting one from + New message. Your own details fill in; client details (like a first name)
  can't for a whole group, so they're left blank and listed to type in before sending.
- **Text commands** *(owner request 2026-10-24)*: a text from a team member's own cell (the "calls ring" cell in
  Admin → Integrations) to their own HQ number that starts with **task** adds a task with the same wording as the
  Tasks box quick add ("task call lender re Ortiz Fri 9am", tomorrow, next week, every month, #list, @alyssa), and
  HQ texts back what it added ("Added "call lender" to Clients, due Fri Oct 30."). **help** texts back the list.
  **contact** (or "new contact" / "add contact") then a name, number and email in any order adds a person assigned
  to the sender ("contact Jane Smith 612-555-1234 jane@gmail.com"; all-lowercase names get capitals) and texts
  back a link to them; if that number or email is already in HQ it links the existing person instead
  *(owner request 2026-10-27)*.
  Commands don't alert or go on a timeline; other texts (and "task" texts from anyone else) are normal texts.
- **Reactions** *(owner request 2026-10-22)*: an iPhone tapback sent to a business number arrives as a text like
  Loved “See you tomorrow!”; HQ shows it as a small icon (❤️ 👍 👎 😂 ‼️ ❓, or the emoji in "Reacted 🎉 to …") on
  the message it quotes in that thread, with no new bubble or alert ("Removed a heart from …" takes it off). If the
  quoted message isn't found it shows as a normal text. **Sending reactions** *(owner request 2026-10-28)*: a ☺ button
  under each message in Messages (your own number) offers ❤️ 👍 😂 ‼️ ❓ 👎. It sends a text in the iPhone wording
  (Loved “…”, long messages shortened with “…”), which phones that understand it show as a reaction and others show
  as that short text; HQ shows it as an icon on the message (no new bubble, still counts toward the daily cap).
  Clicking the same one again sends "Removed a heart from “…”" and takes it off. A 😊 button on the text boxes adds
  emoji to a reply.
- **Admin → Integrations → Texting** on/off switch to pause sending anytime.
- Safety when on: honor STOP/opt-out automatically (a STOP reply tags them **Text Unsubscribed**; START or
  YES removes it); never text people tagged Text Unsubscribed. **Email Unsubscribed** only stops emails *(owner
  2026-10-24: two clearly named tags; Follow Up Boss's "Unsubscribed" merged into Email Unsubscribed, and smart
  lists using the old names were updated)*; quiet hours 8am–8pm Central apply to
  **automatic** texts only — texts you type send right away *(owner decision 2026-10-20)*; daily limit of
  **200 texts per number** (Admin → Integrations). Webhooks from Twilio are checked with Twilio's signature.
- Texts from Luke's personal phone can't be read by HQ; use "Log text".

## 12. Google Workspace

- **Sign-in** (Phase 1): Google, pettyhomes.com only.
- **Calendar** (Phase 3): appointments and contract deadlines create events with invites.
- **Calendar invites** *(owner request 2026-10-19)*: Admin → Calendar invites lists each contract
  date that goes on Google Calendar: **on/off**, **title** with fields ({last_name},
  {first_name}, {client_name}, {address}, {street}; example shown), **which date** (any Date or
  Date-and-time question on the purchase agreement forms, so adding a question like "Sewer
  scope" makes it available), **time** (all day, the time entered on the form, or a set time in
  15-minute steps), **length** for timed ones (1–8 hours; the inspection appointment is 3 hours, others 1,
  owner request 2026-10-26), **deals** (buyer, seller or both) and **invite** (team and/or
  client; partners never). The starting four match what HQ did before (Inspection at the
  appointment time, Inspection Deadline at 11:59pm, Written Statement Deadline, Close Date HOLD)
  and keep the events already made. Contact Appointments cards follow the same settings. New and
  changed contracts use the settings right away; **Refresh calendar invites** updates the rest.
  **Matching dates across the two forms** *(owner request 2026-12-09)*: in Admin → Deal questions → Purchase
  agreement, every date question has a dropdown: **Its own date** or **Same as Buyer/Seller: <question>**. Matched
  questions share one answer key, so Calendar invites lists the date once and one rule covers both sides (a seller
  "Inspection appointment" added separately showed up twice). The built-in contract dates (Close date, Final
  Acceptance, Inspection deadline, Written Statement, HOA doc rescission, and other dates HQ itself uses such as
  Inspection appointment) are locked: match the other form's question to them instead. When a question's match
  changes and the form is saved, answers already on that side's contracts move to the new key (an answer already
  under the new key is kept) and open contracts get their calendar invites redone. Rewording a question only changes
  its label; its key, invites, checklists and Sales stay as they were. Editing a contract also redoes its invites.
- **Sending email** *(built 2026-10-16)*: one Google connection (Admin → Integrations) covers
  Calendar and Gmail send. Timeline has an **Email** tab (To: the person's addresses as
  checkboxes, optional template with merge fields, Subject, Message, **Send email**, one click;
  owner request 2026-10-27, only mass emails ask twice). **Preview** under the message (email box and Draft email) shows it as
  it will look: images, clickable images and links, bold, lists *(owner request 2026-10-27)*. Draft email / Draft text has **Larger** next to × (owner request 2026-10-30): a wide box with a tall message so the whole email shows; **Smaller** goes back, and the choice is remembered on that computer. Task **Draft email** has **Send email** too, which also checks off the
  task. Mail goes from the connected account, lands in its Sent folder and shows on the
  timeline (filter: Emails). **+ Add** puts another contact's email or a typed address on it too *(owner
  request 2026-10-20)*; other contacts it went to get it on their timeline as well.
  On a deal (Send email and checklist **Draft email**), **Also send to:** has a checkbox per role on the
  purchase agreement (Buyer's lender, Buyer's title, Seller's agent, Seller's TC, Seller's title…) to add them in one
  click; a role with no email on the contract shows greyed out "(no email)", and Draft email has **+ Add** too *(owner request 2026-10-26)*. The contact's own emails are
  checkboxes, so an email can go only to title (or the lender) without the client; it still goes on the client's timeline.
- **Images in emails** *(owner request 2026-10-22; FUB had them)*: **Image** on the formatting bar (templates,
  timeline Email, mass email, Draft email) uploads a PNG/JPG/GIF/WebP (up to 5 MB) to the file storage and adds
  it to the message, e.g. a branded banner at the top of a market update. Emails show it full width (up to 600px);
  the plain-text copy leaves it out. Recipients load it from HQ's public /api/img address (long random names; only
  email images, never client files). The mass email preview shows the images. Needs File storage connected.
  **Clickable images** *(owner request 2026-10-27)*: after uploading, HQ asks for an optional web address the image
  opens; or put the cursor on an image and click **Link**. Stored as [![alt](image)](page); plain-text copies show the page address.
- **Finding templates** *(owner request 2026-10-15)*: the Template box is searchable (type
  any words of the name or folder; arrows + Enter). In the message, type **/** and a template
  name to drop it in where you're typing (fills the subject too if it's empty). **Clear**
  (two-step) wipes the subject, message and template to start over. Same in Draft email/text.
- **Couple names**: "Sam & Lena Ortiz", "Caitlin and Luke Pettersen" and "Ann + Bo Lee" are all
  read as two people for merge fields ("Caitlin & Luke"), greetings and appointment names.
- **Formatting** *(built 2026-10-16)*: email messages and email templates have a Bold / Link /
  • List bar (stored as **bold**, [words](https://…), "- " lines); web addresses become links.
  Emails go out as HTML with a plain-text copy. "Add my Gmail signature" (on by default)
  adds the connected account's Gmail signature.
- **Emails on timelines** *(built 2026-10-16)*: every few minutes while anyone has HQ open,
  emails in the connected Gmail to or from a person's saved addresses (last 30 days on the
  first run) go on their timeline as Email entries ("From …" / "To …" · subject, the new
  message without the quoted thread, "Show full email"), and count as last contact. Needs
  Gmail read access (Reconnect Google). Only the connected account's mailbox is read.
- **Send from your own Gmail** *(owner request 2026-10-27)*: anyone can click **Send from my own Gmail** under an
  email box (Google asks once; it must be their own pettyhomes.com account). Then emails, drafts and mass emails they
  send from HQ go out as them, with their name and signature, land in their Sent folder, and replies go to them;
  their mailbox also feeds timelines (one copy kept when two team mailboxes have the same email). Anyone not
  connected still sends from the shared connected Gmail. System emails (task assignments, offer alerts) stay on
  the shared account.
- **Gmail** (still to build):
  - "Draft email" creates a Gmail draft with the template filled in and attachments from
    the person's Files.
- Smallest scopes needed: sign-in profile; Calendar events; Gmail read (metadata and
  messages for matching) and compose/send.
- Admin → Integrations shows Connected / Not connected with connect/disconnect, and **Reconnect Google** always; when
  Google stops letting HQ in (sign-in revoked or expired) it says so in red above the button (owner 2026-11-22).
- **Send again** *(owner request 2026-11-22)*: a scheduled text or email, or an automatic checklist send, that shows
  "Not sent" in the contact's Scheduled box has a Send again link; it goes back in line and sends within a minute.
- **Messages threads** show the newest 500 texts (oldest first); before 2026-11-22 a long thread showed its first 500.

- **Sales sheet**: removed 2026-11-22 (owner request); sales now live in HQ's own Sales tab (§7.6).
- **Address lookup** *(owner request 2026-10-21)*: address boxes (contact Address, purchase agreement
  and buyer/listing Property address) suggest full US addresses as you type (Google Places; Twin Cities
  first); picking one fills street, city, state and ZIP. You can still type anything. Off until
  GOOGLE_MAPS_API_KEY is set (Admin → Integrations), then they're plain text boxes.

### Claude app connector *(owner request 2026-11-17)*

HQ is a connector the owner adds in the Claude app (Settings → Connectors → Add custom connector, address
`https://<HQ address>/api/mcp`, shown with a Copy button in Admin → Integrations → Claude app (moved from My settings, owner request 2026-11-19)). Owner only.
- **Sign-in:** Claude opens HQ's Allow page; the owner must be signed in to HQ (Google, as usual) and press Allow.
  Teammates see "Owner only". HQ only sends the sign-in back to Claude's own address (claude.ai / claude.com), or to
  this computer for testing. Codes are one-use and last 5 minutes (PKCE required); access lasts an hour and renews
  itself for 60 days of use. Only hashes of the codes and tokens are stored.
- **What Claude can do:** find contacts, contact details, a day's schedule, list the text conversations on the
  owner's HQ number, read one (doesn't mark it read), send a text, text the owner's own cell (text_me), add a task, add a note, add a contact. These use
  the text assistant's own code, so they behave the same (and show in its "undo"). A text Claude sends goes from the
  owner's HQ number, typed (so quiet hours don't hold it), as a group text with the owner's cell when group texts are
  on; STOP still blocks it. Texts send without asking first (owner decision 2026-11-17: Claude double-checks the contact, times and
  addresses, then sends when asked); text_me only ever goes to the owner's own cell.
- **Contact details (owner request 2026-12-17):** add_contact can also set stage, follow-up (every N days), assigned to
  (default the owner), type (Client / sphere or a partner type) and address (street, city, state, zip; becomes the
  mailing address). It still returns an existing contact unchanged when the phone or email is already in HQ.
  **update_contact** changes only the fields sent: name, main phone, main email, stage, follow-up, assigned to, type,
  mailing address (other addresses, phones and emails stay; a phone or email already on another contact is refused).
  It never deletes a contact. Values must already exist in HQ (stages, follow-up options, teammates, types); otherwise
  nothing is saved and the reply lists the choices. Saved like the contact page's Details, with an activity-log row.
- **Read-only views (owner request 2026-12-17):** Claude can also read the rest of HQ. None of these create,
  change or delete anything (a test checks the code has no writes): **sales_pipeline** (sellers and buyers by stage:
  address, stage, list date, list price, days on market / in stage), **list_transactions** and
  **transaction_details** (purchase agreements: side, price, key dates and their status, partners, form answers),
  **list_tasks**, **list_notes** (notes, calls, texts, emails on the timeline), **list_contacts** (filter by stage,
  source, tag, search), **list_listings**, **file_details** (a buyer or seller file with its answers),
  **list_appointments**, **list_showings**, **list_events**, **list_sales**, **read_whiteboard** (owner only),
  **event_waitlist**, **list_documents** and **read_document** (reads the words of a PDF, Word .docx or text/CSV file
  on a contact's Files card, or shows Claude a photo; scanned PDFs with no text and old .doc files can't be read yet).
  Commission, BAC and Sales numbers are included because the connector is owner only (re-checked on every call).
- **Disconnect:** Admin → Integrations → Claude app → Disconnect (two-step) stops every token right away. Connecting and
  disconnecting are in the activity log.

**Clickable links** *(owner request 2026-12-17)*: web links (http(s):// or www.) in timeline notes, texts, emails, deal notes, task notes and event notes open in a new tab.

## 13. Admin

**Layout (owner-approved redesign 2026-10-29):** clicking Admin opens an **Admin home** page with five groups, each
page listed with a one-line description: **Team** (Users & permissions, Activity, Trash), **Texts & emails** (Text
templates, Email templates: separate pages, each with its own folders), **Deals** (Pipeline stages, Deal questions,
Checklists, Calendar invites), **Contacts** (Stages, sources & follow-up, Tags, Custom fields, Date reminders,
Appointment types), **Connections & tools** (Integrations, with Google / Texting & calls / File storage status; Tools
menu; Import from Follow Up Boss). Counts show
for Trash, templates and checklists. Inside a page the left menu has the same groups and "‹ Admin home". Plainer names:
Client statuses → **Pipeline stages**, Task templates → **Checklists**, Buyer and seller forms + Purchase agreement
forms → **Deal questions** (two tabs; the purchase agreement tab has **Buyer** / **Seller** and, on Seller, **Copy from
Buyer**: either **copy one section** (added at the bottom, leaving out questions the seller form already asks) or
**copy everything** (replaces the seller questions; two clicks). Copies are fully editable; nothing changes until Save). Users &
permissions shows each person as a row (initials, name, email, status, role, Edit, Remove) and each permission as an
on/off switch per role with a one-line explanation.

Sections (left menu, older wording below):
- **Team:** Users & roles (invite, edit name/email/role, remove — owner protected); roles
  (add, rename, remove when unused) and permissions grid.
- **Deals:** Client statuses (Buyer Pipeline, Seller Pipeline, Under Contract/Pending
  Pipeline — rename, add, remove, reorder, link templates); Purchase agreement forms; Task
  templates.
- **People:** Date reminders (type, task, days, before/on/after, assignee, kind, applies
  to); Custom fields; Tags (live counts; rename and delete update everyone); Stages,
  sources & follow-up.
- **Messaging:** Text templates; Email templates (subject, body, merge fields,
  attachments). *(Built 2026-10-15 as Admin → Text & email templates: name, folder, subject,
  body, merge-field buttons, preview with sample details; open to "Edit text and email
  templates". Attachments come with the Files card and Gmail drafts.)*
  *(Owner request 2026-12-17: an email template can hold files (Attachments, under the message; same 10 files /
  24 MB limit). Picking the template on a contact, in Draft email or in a mass email brings its files along
  (switching templates swaps them; files added by hand stay, and any can be removed before sending), and a
  checklist step that sends the email automatically attaches them too.)*
- **Task templates have folders** to organize the list *(owner request)*; same side panel as Text & email
  templates below (folders on top, searchable list, drag to move).
- **Text & email templates** *(owner request 2026-10-15)*: folders listed at the top of the side
  panel (click one to open just its templates, click again or Show all to go back); below, a
  searchable list of all templates (searches names and folders). The Folder box suggests
  existing folders; + New template starts in the open folder.
  **Drag a template onto a folder** (or "No folder") to move it; **+ New folder** adds an empty
  folder to drag into.
- **Connections:** Tools menu; Integrations (Google Workspace, Texting/Twilio, Follow Up
  Boss, File storage, Ask Claude, later website lead form).
- All Admin edits use the unsaved-changes Save / Discard bar.

### Website leads *(owner request 2026-11-01; FUB ends 2026-11-30)*

- The WordPress site (Elementor Pro form) sends each submission to HQ by the form's **Webhook** action, at a private
  link shown in **Admin → Integrations → Website leads** (Copy link; **New link** makes a fresh one and the old one stops
  working, two-step). The link has a long random code; it can only add leads and reads nothing.
- A lead whose phone or email is already in HQ gets a timeline note ("Website lead form", what they wrote, other
  answers, the page). Anyone new is added with Source **Website**, stage **Lead**, assigned to the owner, with that note,
  and checklists set to start **"When a website lead comes in"** begin (the replacement for FUB's "Website Sign Up").
- The owner gets a bell alert (pop-up) and a text to their cell from their HQ number with the name, phone/email, the
  message and a link to the contact. Form contents aren't logged.
- Switch-over: add the Webhook in Elementor → send a test → remove Follow Up Boss from the form.

## 14. Later phases (not in v1)

- **Automatic sending** of email/text steps with a per-step mode: Send automatically /
  Draft for review / Task only. Same safety rules as §11.
- **Drips:** Zillow Showcase (11 emails), Open House follow-ups (12), website welcome email.
- **Lead intake:** Zillow lead email capture. *(The website form is built: §13 Website leads.)*
- **AI assistant (optional):** read an uploaded PA PDF to fill the PA form; personalize
  drafts; suggest replies; summarize history. Drafts only, human approves.
- Weekly report emails to the owner; production report (closed volume and commission by
  year, Admin only) replacing the Master File; task reminders by email/push.
- Newsletter list sync to an email marketing service (e.g. Mailchimp).

## 15. Data import from FUB

- **Built 2026-10-14: Admin → Import from Follow Up Boss** pulls everyone straight from the FUB
  API (key `FUB_API_KEY` in Railway; read only), then: **Match** (every FUB stage, tag, source,
  agent and custom field with counts; each mapped or skipped; custom fields Mailing Name,
  Homeiversary, Referred By and Birthday 1–7 picked from the FUB fields), **Preview** (totals
  and sample people exactly as saved, incl. address and birthdays), **Import** (in groups with
  a progress bar; anyone already in HQ by FUB id, email or phone is left alone) and **Undo
  import** (removes the people that run added). Addresses come from the FUB address.
- **Relationships** *(2026-10-14)*: FUB relationships are pulled too. Each relationship type
  is matched to "Join their contact" (default for spouse/partner/husband/wife/co-buyer…:
  name becomes "Sam & Lena Ortiz" or "Sam Ortiz & Lena Brooks", the partner's phone and email
  are added and labeled with each person's first name), "Add to Kids" (default for child,
  son, daughter…: first names go on the contact's **Kids** line, e.g. "Mia, Leo") or "Leave
  out" (parents, others). **Add spouses/partners and kids** updates people imported before
  this (names only where not changed in HQ; kids only where the Kids line is empty).
- **Phone format** *(owner, 2026-10-14)*: every 10-digit number is saved and shown as
  952-250-4114 (existing numbers were reformatted; digits for matching are unchanged).
- With a spouse/partner joined: **Birthday 2** is named for the partner, and the **second phone
  and second email** on the FUB record are labeled with the partner's name (the button also
  fixes contacts joined before this rule; when the dates don't line up, a single unnamed
  birthday on a joined contact is taken as the partner's).
- **Last contact** *(2026-10-14)*: FUB's last activity date becomes the person's last contact,
  so the follow-up clock starts from their real history. **Update imported contacts** (after
  Load again) brings these in for people already imported, along with partners, kids and
  partner birthdays. People texted from a personal phone that FUB never saw: select them on
  People and use the bulk action **Mark contacted** (a date, default today).
- **Templates** *(built 2026-10-14)*: step 5 on the import page previews and copies every FUB
  email and text template (name, subject, wording; email HTML kept as bold/links/lists;
  folder from the name prefix BPC/BUC/SPC/SUC/Leads; FUB merge fields like
  %contact_first_name% → {first_name}; FUB's BUY/SELL custom fields (address, purchase price,
  final acceptance, inspection, written statement, HOA rescission, close date, seller
  contributions, commission, BAC) → the purchase agreement's merge fields, filled from the
  buyer- or seller-side contract; %contact_rels_first_name% → {partner_first_name} (with
  %contact_first_name% then → {primary_first_name}); contact email/phone/street/city, sender
  first name and mailing name have HQ fields too; website-lead fields like %inquiry_address%
  have no HQ match and are listed so they can be edited). Names
  already in HQ are skipped; **Remove copied templates** undoes it.
- **History** *(built 2026-10-14)*: step 6 copies each imported contact's FUB **notes, calls and
  texts** (not the realtor database) onto their timeline with the original dates and author;
  last text / last contact update. Runs in small groups with a progress bar; running it again
  adds only what's new; **Remove copied history** undoes it. Email history comes from Gmail.
- Contacts have a **Kids** line on the Details card (editable; also a People column). Kids
  are not separate contacts.
- *(Original plan)* Contacts via FUB CSV export (no API needed): names, phones, emails, address, stage,
  source, tags, birthdays (Birthday 1–7 → Important Dates), homeiversary, mailing name,
  referred by.
- Map FUB "N Day Sphere" stages to follow-up frequency; Past Client tag/stage → Past Client.
- Active deals entered fresh as files/PAs (BUY/SELL custom fields → PA form).
- Notes, email and text history need the FUB API: owner stores the key in Railway (never in
  chat); import is a one-time script, run on a copy first.
- Templates (95 email, 59 text) imported from FUB folders BPC/BUC/SPC/SUC/Leads; one-off and
  dated ones archived.
- Dry run → owner review → real import. Nothing in FUB is changed.
- **Matching decisions (owner, 2026-10-14):** FUB stage Lead → HQ stage Lead. Anyone with the
  FUB tag **Past Client** → HQ stage **Past Client**, keeping the follow-up frequency from
  their old "N Day Sphere" stage (e.g. 90 Day Sphere + Past Client tag → Past Client, every
  90 days). Other "N Day Sphere" people → Sphere with that follow-up. The import screen lists
  every FUB stage/tag/source/agent with counts so each can be matched or skipped, shows a
  preview, and has **Undo import**. FUB stage **Industry Partners** (8,090) and **Realtor** →
  HQ stage Industry Partners with Type **Realtor**, unless their source (or a tag) says
  otherwise: lender/mortgage → Lender, title → Title, inspector → Inspector, attorney →
  Attorney (the matching screen shows each such source/tag so it can be set). FUB stage
  **Petty Homes Admin** → skipped.

## 16. Build phases

Each phase ships behind pull requests with a Railway preview; the owner approves before
merge. Each phase is usable on its own.

| Phase | Scope | Done when |
|---|---|---|
| 0 | Repo scaffold, Railway project (app + Postgres), Google sign-in, CI, backups, `docs/ops.md` | Owner and Alyssa can sign in; nobody else can |
| 1 | People, smart lists, contact page, notes and @mentions (bell), Tasks (all of §9 except checklist steps), Admin (users/roles, stages, sources, tags, custom fields, date reminders, tools), search, trash, activity log, export, phone layout | Daily CRM use alongside FUB |
| 2 | Worker service and file bucket, client files, statuses, PA forms + Admin editor, task templates and automations, Pipeline board + stage editing, appointments (HQ only), files, Important dates tasks, tag steps | Transactions run in HQ |
| 3 | Google Calendar and Gmail (timeline, drafts with attachments, mention emails), Drive backup export | Email and calendar connected |
| 4 | Messages + Twilio (built off; turned on when owner connects) | Texting live when ready |
| 5 | FUB import, cut-over checklist, FUB cancelled | Fully moved |

## 17. Decisions (owner approved 2026-10-13)

1. **FUB agent database (8,000 imported agents):** leave behind at import; can be imported
   later.
2. **Phone use:** contact page and Today get a phone-friendly layout in Phase 1.
3. **Reschedule call:** booking a call for someone with one upcoming becomes "Reschedule
   call" — moves the call, updates the invite, re-dates the open "Phone call booked" tasks.
4. **Templates with no trigger** (New lead follow-up, Open house follow-up, Past client
   yearly check-in): keep; deletable in Admin.
5. **Deleting a status with a template attached:** warn first, naming the template.
6. **Hold phone call** task shows the call time on the contact's Tasks card and Tasks page.
7. **Worker service and file bucket** move from Phase 1 to the start of Phase 2, when files
   and automations need them (owner approved 2026-10-13). Until then Trash is cleaned up on
   app start and when Trash is opened.

## 18. Open questions

None right now. New ones get added here.

**Parked ideas** *(owner, 2026-10-28: tabled for later; nothing built yet)*:
- Follow-up sequences that send texts/emails on a schedule and stop on reply (like FUB Action Plans; needs the worker).
- Merge duplicate contacts (possible-duplicates list + Merge).
- Business dashboard: built as the owner-only Sales tab (§7.6, 2026-11-22).
- Calendar page (everyone's appointments and contract dates for the week).
- Caller ID: sync HQ contacts to Google Contacts so phones show names (Connect Google Contacts; per person).
- Call transcripts + summaries (Twilio transcription + Claude; ~$2/month at current volume).

- **Admin groups** *(owner requests 2026-11-23)*: Team · **Features** (things HQ does on its own: Weekly emails, Mass
  emails and Mass texts reports (also on People), Showing emails, Checklists, Paperwork steps, Date reminders, Calendar
  invites) · Texts & emails (templates) · Deals · Contacts (incl. Appointment types) · **Connections & tools**
  (Integrations, both imports, Tools menu, Top bar). Page addresses are unchanged. Admin home shows just the names; each
  group and page has an ⓘ to hover (or tab to) for what it does.

- **Email message box shows formatting** *(owner request 2026-11-23)*: in every email editor (contact Email tab, Draft
  email, mass email, email templates) bold looks bold, links look like links, bullet lists and images show as you type;
  B / Link / • List / Image and Ctrl/Cmd+B format the selection; pasting keeps the words only. Messages are still
  stored as HQ's light formatting (**bold**, [words](link), "- " bullets, ![image](address)), so templates, merge
  fields and sending are unchanged. The "/" template shortcut is now only in text boxes; emails use the Template
  picker. **Preview** is a button next to Send (contact Email tab and Draft email): a pop-up with From, To, Subject
  and the email as it will arrive.

- **Print labels for card tasks** *(owner request 2026-11-24)*: Tasks → Today → Important dates has **🖨 Labels**: the
  open card tasks' names and addresses (the same name as on each task: one person, or the household for a child's
  birthday) laid out for Avery 5160 / 8160 sheets (1" × 2⅝", 30 a sheet), no logo, long names shrink to fit; "Start at
  label #" for a partly used sheet; people with no mailing address are skipped and counted. Prints from the browser
  (Letter, 100%). **Or straight onto envelopes** (owner request 2026-11-24): pick the size, A7 (7¼" × 5¼"), #10 (9½" × 4") or A2
  (5¾" × 4¼"), landscape, one a page,
  the recipient in the middle and the return address small at the top left (editable in the pop-up, remembered in
  AppSetting `cards.returnAddress`; starts as "Petty Homes" and the mass-email mailing address). The last choice
  (labels or envelopes, and the envelope size; A2 to start) is remembered on that computer. *Envelopes print from a PDF (owner 2026-12-29)*, so the browser never adds its date, time or page title.

- **Attach from their files** *(owner request 2026-11-25)*: the contact's Email tab and the Draft email pop-up have
  📎 Attach file (upload) and **📁 From their files** (pick from the contact's Files card; a copy is attached, the file
  stays on the card). Draft email can now attach files too.

- **Instagram posts from Canva templates** *(owner request 2026-11-26)*: Admin → Features → **Post templates**: upload a
  Canva design downloaded as a PNG with a transparent background, with the house photo and the changing words deleted
  (stored with HQ's email images). On it, drag the **house photo** box (the photo goes behind the design, filling the
  box) and **text boxes** (Title / your own words fixed in the template; Beds, Baths, Garage stalls, City, Street
  address, Price, Review text, Reviewer name, Stars filled in on the deal), each with size, color, font (Mukta Mahee,
  Montserrat, Lato, Playfair Display, Arial), line-up and bold; long text wraps and shrinks to fit its box; a live
  preview (Try a photo). Save / Cancel; Remove is two-step. AppSetting `posts.templates`. On a deal, **Make post**:
  pick the template and the photo (from their Files card, or upload), check the filled-in words (beds/baths/garage from
  the deal's answers by name, city and street from the address, price, first name), see it, **Download post** (PNG).

- **Make post checklist step** *(owner request 2026-12-19)*: Admin → Checklists has a step type **Make post** with a
  **Post template** picker (the templates from Admin → Post templates). On the step's due date, from 8:00am Central, HQ
  draws the post on the server (same drawing as Make post: deal address and price, using the contract's address and
  price when there is one), saves it to the contact's Files card as "Post - <template> - <street>.png", notes it on the
  task and pings the assignee (bell; Open downloads it). The house photo is the photo starred **★ Cover photo** on the
  Files card (☆ Make cover on any photo; one per contact), else the newest photo there. With no photo the assignee is
  told to add one, and adding or starring a photo makes it right away. The task stays open to post and check off.
- **See HQ as a teammate** *(owner request 2026-11-26)*: My settings (⚙) → **View as Alyssa**: HQ shows exactly what
  she sees (her tasks, Messages, permissions; no Sales, Whiteboard or commissions) with a blue banner and **Back to my
  view**. Look only: every action refuses while it's on, calling in the browser and task pop-ups stay off, and it
  ends after 8 hours. Cookie `hq_view_as`, honored only for the owner.
- **Commissions are the owner's only** *(owner rule, enforced 2026-11-26)*: "See commissions" only ever reaches the
  owner, whatever a role says. *Changed 2026-12-22 (owner):* commission % and BAC now show and are editable for the team on
  the contact page's deal and contract forms (Submit PA, Edit contract, deal file) and fill in merge fields, so Alyssa can
  enter them; the commission dollar total, the Sales tab, the Pipeline board, exports and the Claude connector stay owner only.
- **Referred by from sales** *(owner request 2026-11-26)*: a sale's "Referred from" fills its contacts' **Referred by**
  when theirs is empty (or still matches what the sale said before); done once for past sales too.

- **Schedule texts from any number** *(owner request 2026-11-26)*: Schedule sits next to Send text wherever you can
  text (contact page, Messages, group texts, Draft text), including when the owner sends from a teammate's number
  (From picker / line switch): it goes from that number at the time picked (`ScheduledText.line`).
- **Offers under contract** *(owner question 2026-11-26)*: once a deal has an active purchase agreement, its "Offers
  submitted" list folds into one line, **Earlier offers (N)**, that opens to show them.
- **Edit contract** is its own button next to Request paperwork on a deal under contract (owner request 2026-11-26), no
  longer under More.
- **Edit buyer / seller under contract** *(owner question 2026-11-26)*: the Status shows **Under contract** or **Pending**
  (matching the deal, owner 2026-12-02; the contact's Pipeline card too) (set by the
  purchase agreement); the stage the deal goes back to if it falls through is behind "If it falls through, back to…".
- **Overdue tag on tasks** *(owner request 2026-11-27)*: a late task shows a red **Overdue · N days** tag next to its
  date on the Tasks page (the contact's Tasks card already groups them under "Overdue").
- **Email spacing** *(owner report 2026-11-28: sent emails had doubled blank lines and big gaps around lists)*: the
  message box no longer adds a blank line each time it saves (raw line breaks inside it are ignored; three or more
  line breaks in a row become one blank line), and bullet lists in the email have no extra space above or below, so
  the email spaces exactly like the box.
- **Files with Request paperwork** *(owner request 2026-12-01)*: the pop-up has 📎 Attach file (saved to the contact's
  Files card) and 📁 From their files (up to 10); the task's notes and the timeline note list them by name, so whoever
  writes it up opens them from the Files card.
- **Deal buttons in the top right** *(owner request 2026-12-02)*: Mark pending / Mark closed, Fell through, Request
  paperwork, Edit contract, Make post and More sit beside the address in the deal box's top right (smaller), wrapping
  there; on a phone they go below the address.
- **Sales follow contract edits** *(owner 2026-12-02)*: every save of a contract copies its price, commission %, list
  price and seller contributions onto its sale (gross/net re-figured at the sale's split); before, contributions only
  moved when the price or commission changed. A one-time pass caught up existing sales.
- **Deal box layout** *(owner-approved mockup `mockups/deal-at-a-glance.html`, 2026-12-02)*: every button shows in the
  top right (Edit buyer/seller file and Delete no longer under More); no price beside the address and no "Next:" words
  once there's a contract (the timeline shows it); done dates show just the ✓ (no "Met"). "Notes" is now **Deal at a
  glance**: under contract it shows only price and seller paid closing costs (no commission for anyone, owner 2026-12-22), then your notes
  and the post wording; before a contract it shows the file's answers. People: the role on top, the name under it, then
  email/phone, with Email / Call / Text buttons. The two cards are equal width.
  People → Email opens HQ's email box (on the contact page, logged on this client's timeline) addressed to just that
  person; the client can be ticked back on.
- **Future projections** *(owner request 2026-12-02, from the master file)*: a Sales dashboard card (full width, added
  once at the bottom). Rows (the master file's formulas): Current year = this year's sales × 365 ÷ (days since Jan 1 + 30), 12 month (last 12 months), 6 month (last 6 × 2), 3 month (last 3 × 4);
  columns Sales, Volume, Income (net). Matches the master file's numbers on 2026-12-02.
- **Sales dashboard layout** *(owner-approved `mockups/sales-dashboard.html`, 2026-12-02)*: four big numbers (Sales,
  Volume, Gross commission, Net income), four small (Commission paid / not paid, Closed, Pending), then "Where the year
  is headed" (Future projections) and By lead source (with bars) side by side. Cards keep their own height; big
  amounts in tables read as $26.6M. Saved dashboards were moved to this layout once; extra cards stay after it. New
  card size "Big".
- **Cards only on labels** *(owner 2026-12-02)*: on Important dates, only card tasks show the mailing name/address
  and go on Labels; text, email and call reminders (by type, or a title starting "Text…", "Email…", "Call…") don't.
- **Buyer's new address on close** *(owner request 2026-12-02)*: Mark closed on a buyer deal makes the home they bought
  their Home + mailing address (contact page, labels, merge fields); an old "Home" becomes "Previous home"; other
  addresses stay; if it's already on file it just becomes the mailing one.
- **Summary newest first** *(owner 2026-12-02)*: the Summary tables list the newest year (or quarter/month) at the top.
- **Faster People lists** *(owner 2026-12-02)*: the People page keeps its contact rows in memory for up to a minute,
  cleared by any saved change, so switching smart lists doesn't rebuild 8,000+ contacts each click. Smart list rows
  are dragged by their ⠿ grip only, so a click that moves slightly still opens the list.
- **Closed sales keep their money** *(owner 2026-12-02)*: contract edits change a sale's price/commission/contributions
  only while it's pending; once closed, the Sales tab numbers are the owner's. A contract with no commission never
  zeroes the sale's. (Fixes the Rotman sale the catch-up zeroed; put back once from the master file.)
- **Referral fee %** *(owner request 2026-12-02)*: each sale has a Referral fee % (Edit sale, and a column under
  Columns). Net = gross × (1 − referral %) × split %; it's figured when price, commission, referral or split change
  and can still be typed over. A sale made from an HQ contract takes the contract's **Referral %** answer (asked when
  Referral fee = Yes; owner 2026-12-09); a contract with none keeps one typed on the Sales tab.
- **Invites only when asked** *(owner 2026-12-02)*: an appointment booked by texting HQ goes on the owner's calendar
  and the contact's page; the contact gets a calendar invite only when that text says "invite" ("…and invite them",
  "send Jeff an invite"). Checked in code, not left to the assistant.
- **A showing moved to a new time** *(owner report 2027-01-02)*: a second confirmation for the same house, day and side
  at a different time moves the saved showing (no second showing). Its open steps are made again for the new time;
  any step already sent or done isn't sent again.
