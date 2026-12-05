# Mocks

Screen mocks for Dazbee, made from the Home mock's design system (light and dark, 1440 wide). They are pictures of intent, not code: nothing in `apps/` or `packages/` reads them.

Each screen comes as a PNG and as a static HTML file that opens in a browser (it loads Instrument Sans and DM Mono from Google Fonts and its pictures from `img/`). Folders 01 to 08 are the new screens, in the brief's order; 09 to 16 are today's pages, redrawn.

Below each folder are the choices made where the brief was silent.

## 01-home

- [Home, with Plan and Design explained, light](01-home/home-default-light.png) ([HTML](01-home/home-default-light.html))
- [Home, with Plan and Design explained, dark](01-home/home-default-dark.png) ([HTML](01-home/home-default-dark.html))
- [Home, new brand with nothing yet, light](01-home/home-empty-light.png) ([HTML](01-home/home-empty-light.html))
- [Home, new brand with nothing yet, dark](01-home/home-empty-dark.png) ([HTML](01-home/home-empty-dark.html))
- [Home, project picker open, light](01-home/home-where-light.png) ([HTML](01-home/home-where-light.html))
- [Home, project picker open, dark](01-home/home-where-dark.png) ([HTML](01-home/home-where-dark.html))
- [Home, size picker open, light](01-home/home-sizes-light.png) ([HTML](01-home/home-sizes-light.html))
- [Home, size picker open, dark](01-home/home-sizes-dark.png) ([HTML](01-home/home-sizes-dark.html))
- [After sending in Design: the board, light](01-home/home-sent-light.png) ([HTML](01-home/home-sent-light.html))
- [After sending in Design: the board, dark](01-home/home-sent-dark.png) ([HTML](01-home/home-sent-dark.html))

**Home: choices I made that the brief didn't cover**

1. Plan and Design are explained in a small card under the switch (it shows on hover, and the first time someone visits).
2. Plan: talk the idea through, Dazbee writes the project's brief and suggests rounds, nothing is made. It lands on the project page.
3. Design: makes 4 takes in the picked size. It lands on the project's board, in a new section.
4. After sending in Design, you land on the board scrolled to the new section, which is selected. A dark pill at the top says it's making 4 takes, with Stop.
5. If Drafts was picked, the takes go to a new draft board instead.
6. The size picker picks one size, because a round is one size. Resize covers the others.
7. The project picker opens downward so it never runs off the top.
8. Empty brand: the sidebar says No projects yet with New project. The picker falls back to Drafts. Recents turns into three starting points: brand kit, project, quick draft.
9. I named the new brand Fieldwork Coffee and gave it its own colours for the brand square.
10. Recents tabs gain Drafts. 'Concept board' is now just 'Board', as in your words.

## 02-projects

- [Projects, light](02-projects/projects-light.png) ([HTML](02-projects/projects-light.html))
- [Projects, dark](02-projects/projects-dark.png) ([HTML](02-projects/projects-dark.html))
- [Projects, making a new project, light](02-projects/projects-new-light.png) ([HTML](02-projects/projects-new-light.html))
- [Projects, making a new project, dark](02-projects/projects-new-dark.png) ([HTML](02-projects/projects-new-dark.html))

**Projects: choices I made that the brief didn't cover**

1. Each project card shows its board as a 2×2 of its latest takes, with the section count in the grey label. Below: name, design count and last change.
2. A project with no board yet shows a dashed frame: the board starts with the first round.
3. New project is both a button (top right) and the last card.
4. Drafts sit under the projects on this page too, so they're never lost.
5. Tabs: Active and Archived. Archiving is my addition.
6. New project is a dialog: Name, Brief, optional Reference pictures. 'Write the brief with Plan instead' goes to Home in Plan mode.
7. The dialog has no shadow, like the mock's menus. The page behind fades instead.

## 03-project-page

- [Project page, light](03-project-page/project-light.png) ([HTML](03-project-page/project-light.html))
- [Project page, dark](03-project-page/project-dark.png) ([HTML](03-project-page/project-dark.html))

**Project page: choices I made that the brief didn't cover**

1. The board is the hero: a live mini view of its sections, with who's on it and an Open board button.
2. The brief sits to the right in a card with Edit. It says if Plan wrote it.
3. Reference pictures sit under the brief, 3 across, with Add.
4. Designs: the grey label gives the first frame's size and how many sizes it has. Filters by kind of size.
5. 'Drafts you can move in' shows this brand's loose drafts, each with Move in.
6. Share and people avatars sit at the top right, like on the board.
7. The sidebar marks this project as current (blue square, bold).

## 04-board

- [Board, light](04-board/board-light.png) ([HTML](04-board/board-light.html))
- [Board, dark](04-board/board-dark.png) ([HTML](04-board/board-dark.html))

**Board: choices I made that the brief didn't cover**

1. The sidebar is folded to the rail here, so the canvas gets the room. It opens to the full sidebar.
2. A section is a white card (radius 20, like the settings sheet) with its name and round details above it. The round's brief sits inside the top.
3. A new round always lands as a new section below the last one. The prompt says so.
4. Sticky notes use the pale selection blue, so there's still only one accent.
5. Failed is grey and ink, not red, and has Try again.
6. Waiting is a dashed empty frame. Arriving fills in top-down with a percentage.
7. Version stack: sheets behind the picture and a v3 badge. Versions open from the action bar.
8. When a take is selected, its grey label turns blue instead of adding a size pill. The action bar sits under the take.
9. A take that was made editable shows an Open design chip.
10. Both live cursors are ink with name pills, as Ravi is on Home. Who's here shows as avatars, top right.
11. Tools down the left: Move, Hand, Sticky note, Section, Connector, Reference picture, Comment.
12. No cost is shown anywhere. The sidebar shows this month's usage as a meter.

## 05-refine

- [Refine a take, light](05-refine/refine-light.png) ([HTML](05-refine/refine-light.html))
- [Refine a take, dark](05-refine/refine-dark.png) ([HTML](05-refine/refine-dark.html))

**Refine: choices I made that the brief didn't cover**

1. Refine opens over the board. The board fades behind, so you keep your place.
2. Brush marks are the accent blue at half strength. Each mark gets a number, so the message can say '1: …, 2: …'.
3. Brush tools sit to the left of the picture: Brush, Eraser, three brush sizes, Undo the last mark.
4. The message box shows the marks as a chip you can clear, Fast/Precise, and the send button.
5. Versions sit on the right. The one showing is the take on the board. Any earlier one can be shown, or copied out as a new take.
6. The next version shows as an empty row at the top until it arrives.
7. The new round prompt hides while Refine is open.

## 06-resize

- [Resize, choosing sizes, light](06-resize/resize-pick-light.png) ([HTML](06-resize/resize-pick-light.html))
- [Resize, choosing sizes, dark](06-resize/resize-pick-dark.png) ([HTML](06-resize/resize-pick-dark.html))
- [Resize, the new section filling in, light](06-resize/resize-fill-light.png) ([HTML](06-resize/resize-fill-light.html))
- [Resize, the new section filling in, dark](06-resize/resize-fill-dark.png) ([HTML](06-resize/resize-fill-dark.html))

**Resize: choices I made that the brief didn't cover**

1. Resize opens a panel on the right of the board rather than a small menu, because up to 20 sizes need room.
2. Sizes are checkboxes in two columns, with quick picks (All social, Meta ads, Google display, Clear). The take's own size is shown but can't be picked.
3. A row of outlines previews the picked shapes.
4. The button says how many: Make 4 sizes.
5. The new section is named 'Sizes of <take>' and sits under the take's section, with a dashed blue arrow from the take it came from.
6. Takes in the new section keep their real shapes, all the same height.
7. A dark pill at the top shows progress, with Stop.

## 07-make-editable

- [Make editable, picking takes, light](07-make-editable/editable-pick-light.png) ([HTML](07-make-editable/editable-pick-light.html))
- [Make editable, picking takes, dark](07-make-editable/editable-pick-dark.png) ([HTML](07-make-editable/editable-pick-dark.html))
- [Make editable, confirming, light](07-make-editable/editable-confirm-light.png) ([HTML](07-make-editable/editable-confirm-light.html))
- [Make editable, confirming, dark](07-make-editable/editable-confirm-dark.png) ([HTML](07-make-editable/editable-confirm-dark.html))
- [Make editable, landing in the new design, light](07-make-editable/editable-landed-light.png) ([HTML](07-make-editable/editable-landed-light.html))
- [Make editable, landing in the new design, dark](07-make-editable/editable-landed-dark.png) ([HTML](07-make-editable/editable-landed-dark.html))

**Make editable: choices I made that the brief didn't cover**

1. Pick several takes with Shift. Each gets a blue frame, and the group gets one dashed box with handles and a '3 selected' label.
2. With several picked, the action bar shrinks to what works on many: Make editable (filled), More like this, Clear.
3. Confirming opens a dialog: the frames it will make, the design's name, which project it goes into (always the same project), and what will happen.
4. Takes of different ideas can't be combined; the button would say so. (Not drawn.)
5. You land in the editor with the new design. A note at the top of Layers says it came from 3 takes, frame names get a small link mark, and a pill offers Back to board.
6. Each take becomes a frame named for its shape (Square, Story, Landscape). Layers are split as headline, subline, button, logo, cut-out can, background.

## 08-snapshot

- [Snapshot, picking a frame in the editor, light](08-snapshot/snapshot-pick-light.png) ([HTML](08-snapshot/snapshot-pick-light.html))
- [Snapshot, picking a frame in the editor, dark](08-snapshot/snapshot-pick-dark.png) ([HTML](08-snapshot/snapshot-pick-dark.html))
- [Snapshot, landed on the board, light](08-snapshot/snapshot-board-light.png) ([HTML](08-snapshot/snapshot-board-light.html))
- [Snapshot, landed on the board, dark](08-snapshot/snapshot-board-dark.png) ([HTML](08-snapshot/snapshot-board-dark.html))

**Snapshot: choices I made that the brief didn't cover**

1. Snapshot is the camera button at the top of the editor's right panel, next to Share and Export.
2. It opens a small panel: pick the frame (with thumbnails), then which section of the project's board: a new Snapshots section, or one that exists.
3. The panel says the design doesn't change.
4. A design in Drafts has no board, so Snapshot would offer 'Move into a project first'. (Not drawn.)
5. On the board the snapshot is an ordinary take: label 'Take, snapshot, <size>', an Open design chip, and the usual action bar.
6. People on the board see a pill: 'Asha added a snapshot from the editor', with Show.

## 09-sign-in

- [Sign in, light](09-sign-in/signin-light.png) ([HTML](09-sign-in/signin-light.html))
- [Sign in, dark](09-sign-in/signin-dark.png) ([HTML](09-sign-in/signin-dark.html))

**Sign in: redrawn from today's page**

1. Kept the headline 'Make every size, from one brief, with AI.' and one Sign in button.
2. Today's page is dark only; it now has light and dark like everything else.
3. The right half is a small city in our own tones (blue-tinted sky and far blocks, grey near blocks, a soft orb for the sun or moon). The Harbour Coffee ad runs on its screens at three sizes: Story on a tower, Square on a rooftop billboard, Banner on a shopfront.
4. The design-tool feel comes from small touches only: each screen's name and size above it, the selected Story's blue outline, and Ravi's cursor. No rulers or handles.
5. The error sits under the button as a bordered line, grey not red.

## 10-welcome

- [Welcome, first brand, light](10-welcome/welcome-light.png) ([HTML](10-welcome/welcome-light.html))
- [Welcome, first brand, dark](10-welcome/welcome-dark.png) ([HTML](10-welcome/welcome-dark.html))

**Welcome: redrawn from today's page**

1. Same single field: website or name, with 'Open it'.
2. Daz's hello becomes a small grey pill above the heading. I didn't draw the bee.
3. The field is a selected frame, like Home's prompt.
4. 'We'll call it Harbour Coffee · Change' shows under it.
5. Four empty slots show what gets read: logo, colours, fonts, voice.
6. Before a brand exists the sidebar has only Home and Settings, and shows the workspace in place of a brand.

Canvas touches, as on Home (a clean page can carry them): rulers with the prompt's guides, the prompt's handles and its '820 × 84, hug' size, a 56 spacing mark, a blue line from the prompt to the Logo slot (the first thing Dazbee reads), and Daz's cursor at the Voice slot.

## 11-brands

- [Brands in a workspace, light](11-brands/brands-light.png) ([HTML](11-brands/brands-light.html))
- [Brands in a workspace, dark](11-brands/brands-dark.png) ([HTML](11-brands/brands-dark.html))

**Brands: redrawn from today's page**

1. For a workspace with several brands (an agency). The sidebar shows the workspace, with Brands and Settings.
2. Each card: latest work as the picture with the brand square on it, then name and counts.
3. A brand with nothing made shows a few soft shapes (one selected, with handles) with 'Nothing made yet' and a 'Make the first ad' link; no colour dots are shown.
4. New brand is a button and the last card.

Canvas touches without rulers: the selected Snickers card has handles and a '360 × 210, fill' size, the 16 gap between cards is marked, and Ravi's cursor is on Harbour Coffee. The brand colour dots above each card are gone.

## 12-designs

- [All designs, light](12-designs/designs-light.png) ([HTML](12-designs/designs-light.html))
- [All designs, dark](12-designs/designs-dark.png) ([HTML](12-designs/designs-dark.html))

**Designs: redrawn from today's page**

1. Kept today's shape filters (Square, Portrait, Story, Landscape) and added a project filter.
2. Designs show at their real shape in 5 columns.
3. The card's second line names the project, or Draft.
4. The ⋯ menu gains Move to project and Snapshot to board.
5. Designs isn't in the mock's sidebar, so I left the sidebar alone. You reach this from Recents. Tell me if it should be a sidebar item.

## 13-templates

- [Templates, light](13-templates/templates-light.png) ([HTML](13-templates/templates-light.html))
- [Templates, dark](13-templates/templates-dark.png) ([HTML](13-templates/templates-dark.html))

**Templates: redrawn from today's page**

1. Today's scope (This brand / Every brand) becomes a dark-pill switch, with shape filters beside it.
2. Hovering a card shows 'Use <name>'.
3. A line at the bottom says templates are saved from the editor.

## 14-brand-kit

- [Brand kit, light](14-brand-kit/kit-light.png) ([HTML](14-brand-kit/kit-light.html))
- [Brand kit, dark](14-brand-kit/kit-dark.png) ([HTML](14-brand-kit/kit-dark.html))

**Brand kit: redrawn from today's page**

1. Four cards: Logo, Colours, Fonts, Voice. Colours show name and hex.
2. Fonts show a sample line in the brand's voice.
3. Voice says Dazbee writes headlines in it.
4. 'Read from website' fills the kit again from the site.
5. No Latest designs list: the kit page is only the kit.

## 15-settings

- [Settings, members, light](15-settings/settings-light.png) ([HTML](15-settings/settings-light.html))
- [Settings, members, dark](15-settings/settings-dark.png) ([HTML](15-settings/settings-dark.html))

**Settings: redrawn from today's page**

1. Today's one long page is split by a small menu: You, Workspace, Members, Usage and billing, Notifications (the last two come from the mock's settings sheet).
2. Members shows each person with a role picker and ⋯ (Remove, Hand over Owner).
3. Invite: email, role as a dark-pill switch, and a line saying what the role can do.
4. Pending invites keep Copy link, Resend and Revoke, with the expiry in mono.
5. The gear in the sidebar shows as current.

## 16-editor

- [Editor, light](16-editor/editor-light.png) ([HTML](16-editor/editor-light.html))
- [Editor, dark](16-editor/editor-dark.png) ([HTML](16-editor/editor-dark.html))

**Editor: redrawn from today's page**

1. The left rail holds today's panels: Layers, Assets, AI, Brand, plus Pages and Versions.
2. Layers show one frame at a time, as the app's frame stepper does: ‹ Square, 1080×1080 · 1 of 3 ›, then that frame's layers. Clicking a frame on the canvas switches it too. The selected layer has a blue ring.
3. The edit panel matches today's app: the selected layer's name, a Text / Style / Arrange switcher, then for a text the Font section (font, size stepper, B I U S), Paragraph (icon groups for Align and Vertical, an icon group for List, small menus for Case and Direction) and Spacing (line height, letter and paragraph spacing, max lines, Box, Shrink to fit). Colour lives under Style, position under Arrange.
4. Nothing sits over or above the canvas: Back and the design's name top the Layers panel; Snapshot (camera), Share and Export top the edit panel. Tools float at the bottom with Undo and zoom.
5. Frames sit on the dotted canvas with names and sizes above, like Home's format slots.
