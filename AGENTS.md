# SwingSight

SwingSight analyzes private smartphone golf videos with a TypeScript application and an
asynchronous Python computer vision worker. Report available 2D measurements and abstain
from carry prediction unless a real approved model and sufficient footage support it.

## Architecture

Keep these boundaries clear:

- `src/`: React product interface and browser recording/playback.
- `shared/`: Zod API/result contracts and domain types.
- `server/`: Authentication, ownership, private storage, APIs, and job management.
- `db/migrations/`: Ordered, checksummed PostgreSQL migrations.
- `vision/`: CV adapters, extraction, leased background jobs, and offline model tooling.

`src/` must never import `server/` or access private files directly. `shared/` must remain
independent of application and vendor services. The API must enqueue work rather than
decode videos. Training ingestion must remain separate from application video storage.

Before changing features or model promotion, read `docs/machine-learning.md`. Before changing
storage, job execution, or deployment, read `docs/deployment.md`. Keep capability claims
consistent with `docs/status.md`; synthetic fixtures establish software behavior only.

Prefer simple, well-defined boundaries over unnecessary abstractions or infrastructure.

## Non-Negotiable Style Rules

- Never use em dashes.
- Always use Title Case for user-facing titles and labels, especially frontend content such
  as `Workflow Job Title`, `Workflow Steps`, and section headings.
- Never use ternary operators.
- Always use curly braces for `if` statements, even for single statements.

```ts
// Correct
if (ready) {
  return;
}

// Incorrect
if (ready) return;

// Incorrect
const status = ready ? 'Ready' : 'Pending';
```

- Comments must explain **why**, not **what**.

```ts
// Correct: Retry once because legacy applications may report readiness before controls become interactive.
await retry(action);

// Incorrect: Retry the action.
await retry(action);
```

- Never use a font weight, type size, or control height that is not part of the scale below.

## Engineering Principles

- Use strict TypeScript and avoid `any`.
- Prefer readable control flow over clever or compact code.
- Keep third-party and vendor-specific logic isolated from core domain logic.
- Keep secrets, credentials, tokens, and sensitive data out of source code, logs, stored
  files, and tests.
- Do not add infrastructure, dependencies, interfaces, or abstractions without a concrete
  need.
- Add tests for meaningful behavior and failure cases.
- Keep changes scoped to the task being implemented.
- Update documentation when behavior or architecture changes.
- Do not claim unfinished functionality is implemented.

## UI And Design

<!--
  Swap the typeface, token names, and pixel values for this project's own once they exist,
  and delete this section entirely for a project with no interface. The structure is the
  part worth keeping: one typeface, a short list of loaded weights, one type and density
  scale exposed as tokens, and call sites that reach for tokens instead of raw pixel
  classes.
-->

Keep the interface simple, premium, and operationally truthful. Build previews, cards,
dashboards, and landing page visuals out of real product components rather than mockup-only
markup, so what is shown is what actually ships.

Use one visual style throughout: subtle borders, clean SaaS feel, rounded cards, modern
spacing, and a restrained palette. Decoration is not a substitute for hierarchy.

### Typeface And Weights

Inter is the typeface for the whole product, consumer pages and internal dashboards alike.
Load it from Google Fonts in `src/index.css` and set it as `fontFamily.sans` in
`tailwind.config.ts`, with a system fallback stack behind it.

Only the 400, 500, 600, and 700 weights are loaded, so never use `font-thin`, `font-light`,
`font-extralight`, `font-extrabold`, or `font-black`. A weight that is not loaded gets
synthesized by the browser and renders as a smeared fake bold. Adding a weight means loading
it deliberately, not reaching for the class and hoping.

Weight carries hierarchy, not size alone:

- `font-normal` (400) for body copy and long form text.
- `font-medium` (500) for labels, buttons, table headers, metadata, and card or dialog
  titles. This is the default for dense UI chrome.
- `font-semibold` (600) for page headings and for the one value in a card that matters most.
- `font-bold` (700) for display and marketing headlines only.

Do not bold a whole row, card, or table to make it stand out, and do not stack bold on top
of a larger size and a stronger colour to say the same thing three times. One emphasis
signal per element.

At most one accent face beyond the sans stack, used deliberately and rarely. Register it as
its own Tailwind family rather than a one-off inline `font-family`.

### Type And Density Scale

The interface runs on one density and type scale, defined as CSS variables in
`src/index.css` and exposed through `tailwind.config.ts`. Reach for the tokens rather than
raw pixel classes:

- Type: `text-title` for card, dialog, and section titles (16/20 medium), `text-label` for
  labels, buttons, table headers, and metadata (13/16 medium), `text-body` for body copy
  (14 regular), `text-caption` for badges and footnotes.
- Text hierarchy: `text-ink` for default copy, `text-ink-subtle` for secondary copy. Do not
  hand-pick grey scale classes per call site.
- Controls: `control-sm`, `control-md`, `control-lg` set control height (28/32/40 on
  desktop, 32/36/44 below `sm` so touch targets stay usable), `control-icon` squares off
  icon buttons, and `rounded-control` is the control radius. These are component-layer
  classes, so a call site can still override the height with a plain `h-*` utility.
- Rows: `h-row` or `min-h-row` for data rows (40px), `h-row-lg` or `min-h-row-lg` for list
  rows carrying an avatar or a second line (44px).
- Badges: `h-badge` plus `rounded-badge` (20px tall, 6px radius) with a flat tone fill and
  saturated text, no border. Use the shared `Badge` variants rather than ad hoc pill markup.

Any new custom Tailwind class name must be registered in the `cn` helper in
`src/lib/utils.ts`, and guarded by a test. tailwind-merge otherwise reads an unknown
`text-*` class as a text colour and silently drops the real colour beside it.

### Forms

Numeric inputs stay `type="number"` but must not show native spinner arrows, must not change
on mouse wheel, must keep ArrowUp and ArrowDown stepping, and must stay visually blank while
editing. Never coerce `""` to `0` in `onChange`: hold `number | ""` at the form layer,
validate required fields on blur or submit, and normalize to a number (or null or undefined
when optional) before saving.

## Before Finishing

Run the relevant repository checks and fix all failures:

```bash
npm run lint
npm run format:check
npm run typecheck
npm run test:coverage
npm run build
```

Review the final diff for unnecessary code, unused dependencies, style violations, secrets,
and accidental scope expansion.
