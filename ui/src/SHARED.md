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
styles/shell.css         sidebar, page scaffolding, cards (24 px in from every side) and their actions, toasts
styles/components.css    buttons, fields, lists, cards that open, the table, badges, menu, meter, modal, log, busy
components/LogPanel.tsx
components/UpdateRows.tsx "Update automatically" and the version with "Check for updates" (three states), for Settings
components/SubscriptionView.tsx the Telegram page: token, switch, subscribers, invitation (only in the apps with a bot)
components/ui/Controls.tsx  IconButton, SecretField (a stored secret: `saved` + `reveal`) and SettingsLayout
hooks/useAutoSave.ts    debounced inputs with a final flush
components/ui/AssignPicker.tsx "Choose … / Bind" in a card's foot: inactive when there is nothing left to choose
components/ui/Bulk.tsx    BulkBar: what can be done with the picked records of a list
components/ui/Busy.tsx    a spinner and the words for what is going on
components/ui/Button.tsx
components/ui/DataTable.tsx every table: columns said as data, a frame like a card's, the actions last (one in sight + "…")
components/ui/EntityCard.tsx a card that opens: head (tick, pills, status, actions), then facts, sections and the foot
                           (`footer={{ left, right }}` - optional groups for primary actions, Delete in RowMenu)
components/ui/Fields.tsx  Field, FieldRow, TextInput, TextArea, NumberInput, RangeInput, Select, Switch, Check, FormError
components/ui/icons.ts   Lucide, 16 px, stroke 1.5 - the one icon set
components/ui/index.ts
components/ui/List.tsx
components/ui/Meta.tsx    Meta and MetaRow (the facts), NoValue (a muted "—" where there is no value)
components/ui/Modal.tsx
components/ui/Notice.tsx  a warning or a note inside a page or a card, with its actions
components/ui/PageHead.tsx
components/ui/RowMenu.tsx  "…" with a row's secondary actions: buttons never shrink, what doesn't fit goes here
components/ui/Settings.tsx SettingsGroup, SettingRow, NumberRow, SwitchRow
components/ui/Status.tsx  a status: a dot and a word; what is wrong with it in the dot's tooltip (StatusDot alone)
components/ui/Tabs.tsx
components/ui/Tooltip.tsx a tooltip drawn into <body>, so nothing cuts it off
hooks/useAutoScroll.ts
hooks/useRise.ts         how a set of rows arrives: one after another, only when the rows are new to the eye
hooks/useSaveReport.ts
hooks/settingsQueue.ts
hooks/useSaveSettings.ts
hooks/useSortable.ts     drag to reorder a list
hooks/useSubmit.ts
hooks/useUpdate.ts       the one state of updating: the button and the check at startup share it (the store holds it)
pages/DiagnosticsPage.tsx
```

Each app keeps its own:

- `styles/pages.css` - what only its pages have, built from the shared tokens (no colours or sizes of its own);
- `state/tones.ts` - which dot colour each of its states takes (the shared `Status` draws it);
  an app whose records carry problems of their own turns them into the words of `StatusNote` in a component of its
  own (outside `components/ui`) and draws them with the shared `Status`;
- `App.tsx` (its menu and its mark), its pages, `pages/TrayMenu.tsx`, `state/store.tsx`, `api/`, `i18n/`
  (the shared components read the keys `common.*`, `list.*`, `diag.*`, `state.*`, so every dictionary has them),
  and components only it needs (outside `components/ui`).

The rules (from the ui-character skill): graphite greys, colour only for status and data, a 4/8 px grid,
Geist + Geist Mono, one icon set, motion on transform and opacity only - decorative motion only when the system
does not ask for less, while spinners and busy dots always move and always have words beside them. The signature,
the same in every app: machine values - figures, addresses, times, counters, the log - in Geist Mono with
tabular figures.
