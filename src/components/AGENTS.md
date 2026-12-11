# src/components/AGENTS.md

Convenções locais de componentes. Complementa o `AGENTS.md` da raiz (contrato canônico); em conflito, a raiz prevalece. Racional de design: `docs/DESIGN.md`.

## Structure

| Path | Purpose |
|---|---|
| `app-sidebar.tsx` | Layout-level sidebar navigation (register new modules here) |
| `common/` | Reusable widgets and layout pieces used across modules (e.g. `TopNavbar`, `MobileBottomNav`, `DashboardHeader`, `EnvironmentBadge`, `EmptyState`, `PostIt`, `BulletinBoard`, `CategoryPicker`, `MoneyInput`, `ModuleMetricWidget`, `RequireAuth`, `SplashScreen`, `ThemeToggle`, `WeatherWidget`, `FadeIn`, `AnimatedNumber`, `*CardV2`) |
| `modals/` | Forms, sheets and dialogs (`TransactionSheet` + `transaction-sheet/`, `PaymentCardSheet`, `BankAccountSheet`, `SettingsModal`, `GlobalSearchModal`, `TaskFormModal`, `payment-modal/`, …) |
| `modules/` | Full feature views rendered by the router: `Dashboard`, `DashboardV2`, `Tasks`, `Calendar`, `Financial`, `FinancialV2` (top-level `.tsx`) and folders `Shopping/`, `financial/`, `financial-v2/`, `notifications/`, `tasks/` |
| `onboarding/` | Onboarding flow UI (state in `OnboardingContext`) |
| `profile/` | Profile, avatar and security forms |
| `settings/` | `SettingsNav` + `panels/` (`GeralPanel`, `AparenciaPanel`, `ContaPanel`, `SegurancaPanel`, `DadosPrivacidadePanel`, `LocalizacaoClimaPanel`, `SobrePanel`), rendered by `modals/SettingsModal` |
| `skeletons/` | Loading skeletons (`DashboardSkeleton`, `FinancialSkeleton`, `CalendarSkeleton`, `ListSkeleton`, …), exported from `skeletons/index.ts` |
| `ui/` | shadcn/Radix primitives (barrel `ui/index.ts`) and `ui/animated-icons/` — treat as vendor-like, edit rarely |

Many components have a sibling `*.stories.tsx` (Storybook). Keep stories working when changing a component's props.

## Naming & files

- PascalCase, descriptive nouns. Modal/sheet names end with `Modal`, `Sheet` or `Dialog` (`SettingsModal`, `PaymentCardSheet`, `AdjustBalanceDialog`).
- Skeletons: `<Module>Skeleton`.
- New components are always `.tsx` (there are no `.jsx` files left).

## Module components

- Each module is the page view rendered by `src/App.tsx`, lazy-loaded with a skeleton as `Suspense` fallback.
- Keep layout logic in the module; extract to `common/` (or a module subfolder) only when reused.
- Data: global data via `useApp()`; feature data via services (`src/services/`). **Estado atual:** todos os módulos chamam services diretamente (não via `AppContext`), embora a regra anterior dissesse "modules never call services directly". O padrão vigente é o do código; a decisão de manter ou mudar está pendente com o proprietário (`docs/memory/MEMORY.md`). Nunca importe `src/mocks/data.ts` nem chame `fetch` em componente.
- Text via i18n (root `AGENTS.md` §6.6).
- Nest roles (`modals/NestManagerModal.tsx`) mirror the API matrix and gate the **requests**, not only the UI: Owner/Admin edit name/description/icon, see the join code and manage invites (list, invite, resend, revoke); a Member must not call `getNestCode`/`getNestInvites` (the API refuses them). Only an Owner removes members, never self or another Owner. The last Owner cannot leave (they delete the nest). Invite `status` is the API's effective status (Expired for a pending invite past `expiresAtUtc`, Cancelled = revoked).

## Form & modal conventions (mandatory)

The new-transaction sheet (`modals/transaction-sheet/`) is the reference implementation. New sheets/modals with forms must match it — do not invent a per-screen style. Forms use `react-hook-form` + `zodResolver`.

### Choosing a picker control

Pick by **the nature of the data**, not by how many options exist today:

| Data | Control |
|---|---|
| Closed enum / fixed domain — card type, payment method, priority, unit | Radix `Select` |
| User-owned records — accounts, members, products | Searchable combobox (`Popover` + `Command`) |
| Categories (unified tree by scope) | `common/CategoryPicker` |

A closed enum stays a `Select` even with 20 entries; a user list stays a combobox even with 2.

**Never use a native `<select>`** — it ignores theming. Use Radix `Select` from `@/components/ui`:

```tsx
<Select value={value} onValueChange={onChange}>
  <SelectTrigger id="field-id" className="border-border/40 bg-muted/30">
    <SelectValue placeholder={t('...')} />
  </SelectTrigger>
  <SelectContent>
    {options.map((o) => (
      <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
    ))}
  </SelectContent>
</Select>
```

`SelectItem` cannot have an empty-string `value` (Radix throws). Represent "none selected" with the trigger `placeholder`.

**Field conventions:**
- Labels: `className="text-xs text-muted-foreground uppercase tracking-wide"`
- Inputs and select triggers: `className="bg-muted/30 border-border/40"`
- Each field wrapped in `<div className="space-y-1.5">`

**Combobox trigger:** `Button variant="outline"` with `role="combobox"` and `className="w-full justify-between font-normal"`; selected value in `text-foreground`, placeholder in `text-muted-foreground`. Popover: `className="w-[--radix-popover-trigger-width] p-0" align="start"`.

Shopping dialogs (`modules/Shopping/dialogs/ItemFormDialog`, `BulkEditDialog`) own type-to-open keyboard handling and a "none" sentinel item — match that pattern for similar context-specific pickers.

**Scroll inside overlays:** every portaled Radix primitive with a scrollable list that can open inside a Dialog/Sheet (Popover/Command, Select, DropdownMenu…) must use `useEscapeScrollLock` (`@/hooks/useEscapeScrollLock`, callback ref + capture listeners) so wheel/touch scrolling is not swallowed by the parent's scroll lock. Contexto e validação pendente: `docs/PENDING-overlay-scroll-category-picker.md`.

**Every Sheet/Dialog needs a title primitive** — `SheetTitle`/`DialogTitle`, never a plain `<h2>`. If it should be visually hidden, wrap it in `VisuallyHidden.Root` (see `SettingsModal`).

**Explain non-obvious required fields:** `HelpCircle` (lucide, `size={14}`) right of the label inside a `Tooltip`, with `aria-label` on the trigger button. See the linked-account field in `PaymentCardSheet`.

**Never leave a form unsatisfiable.** If validation requires a value, the UI must provide a way to supply it:
- Load the data the field needs (e.g. `PaymentCardSheet` loads bank accounts via `bankAccountService` before requiring one).
- Render the control unconditionally when the field applies — do not gate it on `list.length > 0`.
- When the list is genuinely empty, show guidance on what to create first instead of a silently disabled submit.

## Styling

- `cn()` from `@/lib/utils` for conditional classes; shadcn primitives from the `@/components/ui` barrel.
- Theme tokens only (CSS variables via Tailwind theme, `darkMode: 'class'`); no hardcoded colors. Verify light and dark.
- Toasts via `sonner` / `useToastNotifications`; services throw `ApiError`, the component surfaces it (see `@/utils/errorUtils` `resolveErrorMessage`).

## Motion

- Shared Framer Motion variants live in `@/lib/animations` (e.g. `pageVariants`, `cardVariants`, `listContainerVariants`, `listItemVariants`, `modalVariants`, `fadeVariants`, `fadeUpVariants`, `scaleVariants`, `transitions`, `getTransition`, `getStaggerDelay`). Prefer them over inline variant objects; add new shared variants there.
- Gate motion with `usePrefersReducedMotion` (exported by `@/lib/animations`; also `@/hooks/usePrefersReducedMotion`).
- There are no `AnimatedCard`/`AnimatedList`/`AnimatedDialog`/`PageTransition` wrappers; use `motion.*` with the shared variants, or `common/FadeIn`.

## Animated icons

Prefer animated icons from `ui/animated-icons/` (`forwardRef` + `startAnimation`/`stopAnimation` handle) in interactive elements: navbar/sidebar buttons, action buttons, menu triggers, any clickable/hoverable element where motion adds feedback. Use static Lucide icons for decorative/informational icons, icons inside inputs, status indicators/badges, and spinners (`animate-spin`).

```tsx
const iconRef = useRef<SomeIconHandle>(null);

<button
  onMouseEnter={() => iconRef.current?.startAnimation()}
  onMouseLeave={() => iconRef.current?.stopAnimation()}
>
  <SomeIcon ref={iconRef} size={18} />
</button>;
```

For programmatic triggers (e.g. on data arrival), call `startAnimation()` directly.

## Skeletons

Provide a skeleton for every new module or heavy component; export it from `skeletons/index.ts` and use it as the `Suspense` fallback in `src/App.tsx`.
