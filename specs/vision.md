# Ship Fast Generation Vision

## The promise

Ship Fast generates a working, unmistakably tailored product in seconds. It must
not produce a generic product, a static mock, or a familiar template wearing the
user's words. The surprise comes from a product that is immediately useful,
visually coherent, and specific to the requested workflow—without making the
next generation look like the previous one.

The target is not decorative novelty. It is the combination of:

- **Grounded utility** — the first screen exposes the job the person came to do;
  primary interactions update real rendered state and error/empty/loading states
  are intentional.
- **Product-fit beauty** — visual rhythm, density, typography, palette, motion,
  and media serve the product's domain and interaction model.
- **System-level coherence** — controls are composed from a consistent component
  grammar and semantic design tokens; an app never looks like independently
  generated fragments.
- **Meaningful variety** — two generations can share a high quality bar without
  sharing a shell, navigation pattern, visual signature, or content hierarchy.
- **Speed with proof** — fast generation remains a product advantage, but a
  quality gate must reject an implausible or broken artifact before it reaches a
  user.

## Non-negotiable rules

1. **Infer structure from purpose, never from a keyword.** A to-do list needs
   capture, completion, filtering, priority, and persistence—not a chart or a
   sidebar because it was called SaaS. A dashboard earns a chart only for a
   question involving trend, comparison, distribution, or monitoring.
2. **Use a component grammar, not a hand-drawn UI.** Generate semantic,
   keyboard-reachable controls from shared token patterns: Button, Input, Label,
   Select, Tabs, Dialog/Drawer, Table, Badge, Empty, Toast, and Tooltip.
   Bespoke visual expression belongs in composition, typography, media, and
   motion—not in reimplementing standard affordances.
3. **Make navigation proportional.** No persistent navigation for one focused
   workflow. Use tabs or a compact top bar for 2–3 durable destinations. A left
   sidebar is justified only when the brief requires 4+ durable destinations.
4. **Make familiar interaction paths stable.** Generation may vary the visual
   signature and content hierarchy, but it must not make routine task flows
   harder to learn by rearranging familiar controls arbitrarily.
5. **Novelty must carry meaning.** Motion and visual effects must communicate
   state, hierarchy, or product character. They must never obscure the task,
   lower contrast, block input, or degrade reduced-motion mode.

## Generation architecture

The engine should create a compact, structured **design brief** before it writes
HTML. That brief is an intermediate artifact, not a template selector:

1. **Product model** — derive user, primary job, entities, actions, state,
   consequences, and a first-use success condition from the request.
2. **Information architecture** — choose screen count, navigation level, and
   density from the product model; require an explicit reason for every chart,
   rail, persistent navigation surface, or decorative treatment.
3. **Visual signature** — choose a fresh type relationship, spacing rhythm,
   surface/elevation treatment, palette behavior, and one restrained expressive
   device based on the brief and a per-session seed. Never choose from a fixed
   brand/vertical template.
4. **Component plan** — select only the primitives needed to complete the
   workflow. Define their states and responsive behavior before code generation.
5. **Artifact synthesis** — generate HTML plus stateful interactions; preserve
   the selected component grammar across all pages.
6. **Quality adjudication** — test compilation, workflow completeness,
   interaction/state mutation, responsive structure, accessibility basics, and
   prompt-fit. Repair or regenerate only the failing dimension.

This gives variety a durable source—the brief, information architecture, and
session-specific visual signature—rather than superficial random effects.

## Quality gates

Every generation should be evaluated against these observable questions:

| Dimension                | Artifact-level oracle                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Purpose fit              | Does the first viewport let a user begin the primary job?                                                              |
| Workflow depth           | Can the user complete the requested core action and observe the changed state?                                         |
| Component coherence      | Are comparable controls consistently tokenized, labelled, focused, and styled?                                         |
| Information architecture | Is navigation proportional to real destinations, with no unexplained rail or chart?                                    |
| Visual craft             | Is there clear hierarchy, deliberate density, responsive spacing, and one domain-fit expressive idea?                  |
| Accessibility            | Are controls semantic and keyboard reachable, labels visible, states not color-only, contrast/motion considered?       |
| Originality              | Does the artifact avoid copied example text, repeated fixed shells, and vertical-specific fallbacks?                   |
| Speed                    | Does the first useful, interactive artifact arrive within the product latency budget without skipping the above gates? |

Quality measurements must cover varied briefs: a to-do app, data-rich
operations product, creative portfolio, store, booking flow, calculator, game,
and content publication. A green compile is necessary but never sufficient.

## Competitive strategy

We do not try to win by promising a single “beautiful” style. We win through a
repeatable loop:

1. Build a curated evaluation suite of diverse briefs and explicit product
   success tasks.
2. Generate multiple seeded artifacts per brief.
3. Judge purpose fit, interaction completeness, visual coherence, originality,
   and latency separately; retain screenshots and structured verdicts.
4. Use failures to improve the design-brief schema, component grammar, and
   quality audits—not to add per-vertical hard-coded HTML.
5. Compare against competitor outputs with blind human preference tests and
   reproducible artifact evidence. A claim of superiority requires those paired
   measurements; it is not a marketing assertion.

## Research basis

- [Google Design: Leading by Design](https://design.google/library/leading-by-design)
  connects intuition, technical sophistication, and beauty to a design system.
- [Google Design: AI Prototyping—Test Before You Build](https://design.google/library/simulating-intelligence)
  supports using established design systems and testing product assumptions at
  appropriate fidelity.
- [Google Design: Predictably Smart](https://design.google/library/predictably-smart)
  explains why high-stakes paths need stable, habituable UI rather than novelty
  that forces repeated visual search.
- [shadcn/ui: Introduction](https://ui.shadcn.com/docs) documents the value of
  composable, open component code and beautiful defaults for AI-assisted work.
- [shadcn/ui: Component catalog](https://ui.shadcn.com/docs/components) provides
  the canonical primitive vocabulary used here as a cross-framework design
  reference.
- [UI/UX Pro Max](../../.codex/skills/ui-ux-pro-max/SKILL.md) was consulted for
  accessibility, feedback, responsive layout, motion, and component-consistency
  criteria.

## Evidence boundary

This document is a direction and evaluation contract. It does **not** claim Ship
Fast already outperforms Claude Code, Codex, or any other generator. That claim
remains unproven until the paired evaluation suite, human preference study, and
latency measurements described above are run and preserved as artifacts.
