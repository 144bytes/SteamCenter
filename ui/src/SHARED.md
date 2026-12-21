# Shared design layer

Every app using this template has the files below in `ui/src`, the same byte for byte. Their source is
the `ui-character` skill (`templates/ui/src`): a change is made there first, then copied to the projects in scope
(and to `desktop-app/templates/blank-app`, a new app's starting point).

```
SHARED.md
main.tsx
vite-env.d.ts
styles/index.css         order of the stylesheets
styles/tokens.css        colours, spacing, radii, type, motion - the only place values live
styles/base.css          page, text, focus, scrollbars, utilities; how motion is split (decorative / "still working")
styles/shell.css         sidebar, page scaffolding, cards (20 px in from every side) and their actions, empty state, toasts
styles/components.css    buttons, fields, tiles, charts, lists, cards that open, the table, badges, menu, meter, modal, log, busy
components/LogPanel.tsx
components/UpdateRows.tsx "Update automatically" and the version with "Check for updates" (three states), for Settings
components/ErrorCount.tsx "Errors: N" at the bottom of the sidebar, a click goes from one error to the next
components/LoadError.tsx  why a page's data could not be read, with "Try again" (for `useLoad`)
components/SubscriptionView.tsx the Telegram page: token, switch, subscribers, invitation (only in the apps with a bot)
components/BotStatus.tsx  the bot's state, on that page (only in the apps with a bot)
components/InviteModal.tsx the invitation code: copying, expiry, closing once someone is added (only in the apps with a bot)
components/ui/Controls.tsx  IconButton, SecretField (a stored secret: `saved` + `reveal`) and SettingsLayout
hooks/useAutoSave.ts    debounced inputs with a final flush
components/ui/AssignPicker.tsx "Choose … / Bind" in a card's foot: inactive when there is nothing left to choose
components/ui/Bulk.tsx    BulkBar: what can be done with the picked records of a list
components/ui/Busy.tsx    a spinner and the words for what is going on
components/ui/ButtonGroup.tsx buttons joined into one (a command and its `RowMenu framed`)
components/ui/Button.tsx  ActionButton: primary, secondary, outline, ghost, ghost-danger, danger, icon; as wide as its label (`icon`, `iconEnd`)
components/ui/Chart.tsx   Bars (columns with captions; `mini` in a row) and Spark (a small line); grey unless a tone says good, warn or bad
components/ui/DataTable.tsx every table: columns said as data, a frame like a card's, the actions last (one in sight + "…")
components/ui/EntityCard.tsx a card that opens: head (tick, pills, status, actions), then facts, sections and the foot
                           (`footer={{ left, right }}` - optional groups for primary actions, Delete in RowMenu)
components/ui/Fields.tsx  Field, FieldRow, TextInput, TextArea (both take `icon`), NumberInput, RangeInput, Select, Switch, Check, FormError
components/ui/icons.ts   Lucide, 16 px, stroke 1.5 - the one icon set
components/ui/index.ts
components/ui/List.tsx     ItemList, ItemRow; LinkTile - a tile that opens something (icon, title, line, chevron)
components/ui/Meta.tsx    Meta and MetaRow (the facts), NoValue (a muted "—" where there is no value)
components/ui/Modal.tsx
components/ui/Notice.tsx  a warning or a note inside a page or a card, with its actions
components/ui/PageHead.tsx PageHead and SectionHead (`sub` - a line under a section's title)
components/ui/RowMenu.tsx  "…" with a row's secondary actions: buttons never shrink, what doesn't fit goes here
components/ui/Settings.tsx SettingsGroup, SettingRow, NumberRow, SwitchRow
components/ui/Stat.tsx    StatGrid and Stat: tiles inside a card - a label, a value (`tone`), a caption
components/ui/Status.tsx  a status: a dot and a word; what is wrong with it in the dot's tooltip (StatusDot alone);
                          Badge (`tone`, `dot`) - a short mark on a record
components/ui/Tabs.tsx
components/ui/Tooltip.tsx a tooltip drawn into <body>, so nothing cuts it off
lib/clipboard.ts         copying, with a second way when the first is refused (only in the apps that copy text)
hooks/useAutoScroll.ts
hooks/useHashFocus.ts    the card, row or tab an address names: opened, scrolled to, lit up for a moment
hooks/useLoad.ts         data a page reads by itself: kept between visits, read anew when stale, changed or failed
hooks/useRise.ts         how a set of rows arrives: one after another, only when the rows are new to the eye
hooks/useSaveReport.ts
hooks/settingsQueue.ts
hooks/useSaveSettings.ts
hooks/useSortable.ts     drag to reorder a list
hooks/useSubmit.ts
hooks/useUpdate.ts       the one state of updating: the button and the check at startup share it (the store holds it)
pages/DiagnosticsPage.tsx
i18n/format.ts           dates and times in the interface's language, a 24-hour clock in both
i18n/translator.ts       the lookup over the app's dictionaries: keys, parameters, messages from the backend
```

Each app keeps its own:

- `styles/pages.css` - what only its pages have, built from the shared tokens (no colours or sizes of its own);
- `state/tones.ts` - which dot colour each of its states takes (the shared `Status` draws it);
  an app whose records carry problems of their own turns them into the words of `StatusNote` in a component of its
  own (outside `components/ui`) and draws them with the shared `Status`;
- `App.tsx` (its menu and its mark), its pages, `pages/TrayMenu.tsx`, `state/store.tsx`, `api/`, `i18n/` - all but
  `translator.ts` and `format.ts` - (the shared code reads the keys `common.*`, `list.*`, `diag.*`, `state.*`, `update.*`,
  `settings.auto_update`, `settings.version`, `settings.check_update`, `settings.checking`, `settings.updating`,
  `settings.up_to_date`, and `tg.*` with the bot page, so every dictionary has them),
  and components only it needs (outside `components/ui`).

The rules (from the ui-character skill): graphite greys, colour only for status and data, a 4/8 px grid,
Geist + Geist Mono, one icon set, motion on transform and opacity only - decorative motion only when the system
does not ask for less, while spinners and busy dots always move and always have words beside them. Geist Mono is
only for machine values (logs, addresses, IDs, keys, codes, timestamps); figures and amounts are Geist with
tabular figures.
