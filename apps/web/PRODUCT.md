# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Three audiences, served equally:

- **Solo marketers:** one person making everything a brand needs, from ads in every size to social posts and everyday creative.
- **In-house brand teams:** a company's team sharing a brand kit and taking work through approval and publishing.
- **Digital marketing agencies:** running many clients, each of which is a brand inside the agency's workspace.

Each sign-up is a workspace with brands inside (ADR-0011, ADR-0013).

## Product Purpose

Dazbee is where a brand's creative gets made. It joins three things that usually live in separate tools: an AI flow that turns a brief into editable ads, a design editor built for many sizes at once, and the team workflow of brand kits, approval and publishing. Success is a person going from a brief to finished, on-brand ads in every size they need without leaving Dazbee.

## Positioning

- **Brief to editable ad:** the AI gives ads whose layers can be edited, not flat pictures.
- **Every size at once:** the editor is built around one design in many ad sizes, not one canvas resized by hand.
- **Concepts for every buyer:** one brief yields ad concepts aimed at each kind of buyer.

## Operating Context

- Work is organised as projects, boards and designs (ADR-0026). AI work happens on the board; the editor has no AI panel.
- A design holds pages, a page holds frames (one per ad size), and a frame holds layers (ADR-0014).
- Designs sync live between people's tabs (ADR-0015), and an AI agent can join a design through Dazbee's MCP server (ADR-0019).
- People work at a desktop browser for long sessions of making and reviewing ads.

## Capabilities and Constraints

- Terms come from `GLOSSARY.md` at the repo root; use its words on screen and in code.
- Exports are drawn on the CPU only, and fonts and images load from bytes Dazbee controls.
- AI use is metered as credits against a ledger of real cost (ADR-0023); pricing and plans are still being decided.
- Undecided: final pricing, plans and billing.

## Brand Commitments

- The name is Dazbee. The mascot is a 3D plush pom-pom bee (yellow, black and white); it is not used in empty states.
- Voice: plain words that say what the person gets, never how it is made. No internal system words on screen (such as "linked" or "layer engine"), and no helper lines that restate a button or a title.
- `mocks/` is out of date and no longer the reference: the app as it is now, and this file, set the look.

## Evidence on Hand

- No real users yet: there are no customers, testimonials, usage numbers or case studies. Never invent them.
- Test ad set used for AI work: 335 real ads with splits (kept outside the repo).

## Product Principles

1. One place for the whole job: brief, design, every size, approval and publishing.
2. Everything the AI makes stays editable by a person.
3. Calm, minimal screens: one primary action, options shown only on what is selected.
4. Work is never lost: every stored change is carried over, and agents' steps can be undone.
