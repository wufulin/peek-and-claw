# Contributing to Fluffyland (Peek & Claw)

Thank you for your interest in contributing! Whether you want to tune the off-axis projection, improve the 120Hz Rapier3D claw physics, design a new original plushie, or refine the multiplayer experience, pull requests are welcome.

## Development Setup

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173`. Tip: pass `?source=drag` or `?source=dummy-sweep` if you want to test without activating your webcam, and `?lang=en` / `?lang=zh` to test localization.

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

All user-facing UI strings live in `src/i18n/index.ts`. If you add new UI copy, please add both English (`EN_MESSAGES`) and Simplified Chinese (`ZH_MESSAGES`) entries so both locales stay complete.

## Pull Request Guidelines

- Keep PRs focused and well-scoped.
- For visual or physics changes, attach a short before/after screenshot or screen recording.
- Make sure CI (`Typecheck, Physics Suite & Build`) passes cleanly.
