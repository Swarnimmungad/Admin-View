# Shared UI

## Tokens
- `tokens.css` defines shared design variables used by Admin and Employee apps.
- Core tokens: `--su-bg`, `--su-card`, `--su-text`, `--su-text-muted`, `--su-accent`, `--su-shadow-*`, `--su-radius-*`.

## Base Styles
- `globals.css` provides shell/background, card, input, button, badge, and responsive grid primitives.

## Components
- `components/Card.tsx`
- `components/Button.tsx`
- `components/Input.tsx`
- `components/Badge.tsx`
- `components/Avatar.tsx`
- `components/IconButton.tsx`
- `components/StatCard.tsx`
- `components/SectionHeader.tsx`
- `components/Skeleton.tsx`
- `components/Layout/AppShell.tsx`
- `components/Layout/Page.tsx`

## Animation
- `../animation/gsap.ts`: GSAP + `@gsap/react` bootstrap.
- `../animation/useEntranceAnimation.ts`: mount stagger for cards/sections.
- `../animation/useHoverLift.ts`: hover lift microinteraction.
- `../animation/useRouteTransition.ts`: safe route transition hook.

## Usage
1. Import in app entry:
- `@shared/ui/tokens.css`
- `@shared/ui/globals.css`
2. Use shared primitives in page/layout components.
3. Use shared animation hooks with refs. Motion auto-reduces when `prefers-reduced-motion` is enabled.
