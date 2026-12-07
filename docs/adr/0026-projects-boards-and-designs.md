# Projects, one Board per Project, and separate Designs

A brand's work separates divergent exploration from layered production by keeping **Boards** and **Designs** as distinct records inside a **Project** (or as loose **Drafts** until filed into a Project).

- **Project**: one campaign folder holding a brief, attachments, at most **one Board** (enforced by a partial unique index on `boards(project_id)` where `project_id is not null`), and any number of **Designs**.
- **Board**: the infinite moodboard organized into one or more **Board pages**, holding **pictures** (one kind, uploaded or AI-made; an AI-made picture, a **Take**, carries a server-written AI part with its state, prompt and refine version stack), sticky notes, **Sections** (boxes with their own place, size and colour, holding the pictures and notes whose middle is inside them), **Connectors**, and comments (with optional threaded replies, pinned relative to the item they are on). Pictures, notes, sections and connectors can be locked. Its canvas renders on shared CanvasKit WebGL primitives (camera, display-copy LODs, sections, connectors, presence): every item, its words (through the renderer's text layout), section names, the picked item's outline and name, comment pins and other people's cursors are drawn on it. A sticky note is typed on the canvas through the editor's **stage field**, its words, caret and selection drawn there, and a typing session is written once, as it ends. A thin frosted-glass DOM overlay holds only what a person clicks or types in at a fixed size: action bars, the bottom `Pages` pill/panel, popovers, the comment thread card and the AI prompt.
- **Design**: a pure editable document (`pages`, `frames`, `nodes`, `variables`, `guides`) opened in the Editor. Promoting a Take (or a size batch of Takes) with **Make editable** creates a new Design in the same Project, storing `sourceBoardId` and `sourceTakeId` on the Design and stamping `designId` on the Take.
- **Pages**: inside a Design, Page 1 holds all linked static sizes (`4:5`, `9:16`, `1:1`, etc.) so `linkId`s stay connected across sizes (ADR-0014); extra pages hold carousels, other structures, or Variants. Inside a Board, **Board pages** (`pages` map on `BoardContent`, optional `pageId` on every board item and on `BoardPresence`) let a team separate exploration rounds, campaigns, or concepts without leaving the Project's single Board.

## Considered Options

- **One unified Design document holding both Moodboard drafts and Editor pages**: rejected. Mixing flat explorations with editable frames clutters Home, Projects, Layers, Export, Undo, and Version Restore, and hides multiple ads as pages inside one file.
- **Multiple Boards per Project**: rejected for V1. One Board per Project removes "which board should this prompt go to?" friction while Sections on the infinite Board organize separate visual directions cleanly.
- **DOM-only Board canvas**: rejected. Boards hold 60–150+ high-res images; sharing Dazbee's CanvasKit WebGL surface, camera, and display-copy LOD worker keeps pan/zoom at 60fps with identical camera feel to the Editor.

## Consequences

- `projects` and `boards` join `packages/db/src/tables.ts`, and `designs` gains nullable `project_id`, `source_board_id`, and `source_take_id`.
- `ai_briefs` accepts either `design_id` or `board_id` (enforced by check constraint), and `ai_board_takes` + `ai_board_refines` track Board AI flow jobs without altering Design AI tables; Make editable seeds `ai_frames` on the promoted Design so layering starts directly.
- Boards sync live across multiple users on `apps/sync` (`?board=<id>`) with `board_saves`, `board_journal`, `board_journal_dead`, Board-scoped sync tokens (`POST /boards/:boardId/sync-token`), live cursors, drag previews, role enforcement, and fenced journal folding back into `boards.content`.
- Version Restore, Undo, Export, and MCP agents on a Design remain completely insulated from Board exploration state.
- Loose Drafts (`project_id is null`) use the exact same `boards` and `designs` tables and move into a Project without converting their content.
