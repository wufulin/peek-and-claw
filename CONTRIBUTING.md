# Contributing to Fluffyland (Peek & Claw)

Thank you for your interest in contributing! Whether you want to tune the off-axis projection, improve the 120Hz Rapier3D claw physics, design a new original plushie, or refine the multiplayer experience, pull requests are welcome.

## Development Setup

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173`. Tip: pass `?source=drag` or `?source=dummy-sweep` if you want to test without activating your webcam, and `?lang=en`, `?lang=zh`, `?lang=ja` or `?lang=ko` to test localization.

## Golden Rule: Real Physics Only

Fluffyland enforces a strict **no-scripted-motion** rule for the claw and plushie pile. During active gameplay, rigid bodies must move solely through Rapier3D forces, impulses, and joint motors—never by teleporting or overriding velocities (`setLinvel`, `setAngvel`, `setTranslation`, `setRotation`) outside setup/reset methods.

Before opening a PR, run the verification gates:

```bash
pnpm typecheck
pnpm test:physics
pnpm test:physics:p4
pnpm build
```

## Localization

Add UI copy to `EN_MESSAGES` and `ZH_MESSAGES` in `src/i18n/index.ts`, `JA_MESSAGES` in `src/i18n/ja.ts` and `KO_MESSAGES` in `src/i18n/ko.ts`. Keep interpolation placeholders consistent across languages. For collectible names and voice lines, use `plushText` in `src/i18n/plush.ts`.

## Pull Request Guidelines

- Keep PRs focused and well-scoped.
- For visual or physics changes, attach a short before/after screenshot or screen recording.
- Make sure CI (`Typecheck, Physics Suite & Build`) passes cleanly.
