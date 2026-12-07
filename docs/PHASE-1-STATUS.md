# BAS Studio Development Status

## Phase 1 — Desktop foundation
- [x] Electron desktop shell with context isolation and restricted preload bridge
- [x] React + React Flow workflow canvas
- [x] Action palette and node properties
- [x] Workflow JSON save/load
- [x] Local Playwright execution
- [x] Execution log streaming
- [x] Cloud runtime adapter boundary

## Phase 2B — Recorder foundation
- [x] Visible browser recorder
- [x] Selector picker
- [x] Multi-tab recorder controls
- [x] Named-tab workflow actions
- [x] Sensitive form values excluded from recording

## Phase 0 — Product realignment
- [x] Remove persistent browser profile UI and profile CRUD
- [x] Remove per-profile proxy configuration and proxy-pool manager
- [x] Remove profile IDs from recorder and workflow execution contracts
- [x] Replace persistent browser profiles with isolated temporary Chromium sessions
- [x] Preserve recorder, selector picker and multi-tab actions
- [x] Keep the proxy launch adapter seam for future per-thread workflow proxy support
- [ ] Run Windows typecheck/build and manual smoke tests

## Phase 2F — Execution controls
- [x] Asynchronous run sessions with stable run IDs
- [x] Live run-state notifications
- [x] Pause/resume between browser actions
- [x] Stop after the active Playwright action settles
- [x] Per-window execution ownership checks
- [x] Per-action navigation, selector and screenshot timeouts (100–120,000 ms)
- [x] Bounded retries for Open URL, Type Text, Select Option and Screenshot on transient failures
- [x] No automatic retries for click/tab actions with possible duplicate side effects
- [x] Workflow-wide execution deadline (0 disables; maximum 24 hours)
- [x] Browser-context cancellation when the workflow deadline expires
- [x] Workflow-level and per-action Stop/Continue failure policies
- [x] Failed actions logged and counted separately when execution continues
- [ ] Branch-based Try/Catch/Finally and custom recovery handlers
- [x] Single-step a paused workflow for one complete action
- [x] Run from selected action and run selected action only
- [ ] Persistent history and crash recovery

## Phase 2G — Scenario Editor foundation
- [x] Ordered Scenario list is the default authoring view
- [x] Optional Flow canvas remains available
- [x] Append actions from the Action Library; insert after the selected action
- [x] Insert recorded browser actions after the selected action in Scenario view
- [x] Reorder actions without breaking the single execution path
- [x] Duplicate and delete actions; protect the required Start node
- [x] Enable/disable actions; disabled steps are skipped and logged
- [x] Copy/paste individual actions in Scenario view
- [x] Keyboard shortcuts: Ctrl+C, Ctrl+V, Ctrl+D, Delete/Backspace and Alt+Arrow Up/Down
- [x] Multi-select actions with Shift+click ranges and Ctrl+click toggles
- [x] Copy/paste, duplicate, delete and reorder selected action blocks
- [x] Group adjacent actions by name and collapse/expand group sections
- [x] Run a whole group or enable/disable all actions in a group
- [x] Add per-action comments and bookmarks; preserve them in workflow JSON
- [x] Search actions by name, type or comment
- [x] Add collapsible action groups
- [x] Run from a selected action; earlier actions are skipped without modifying the saved workflow
- [x] Run only the selected action without modifying the saved workflow
- [ ] Restart execution state from a selected action and preserve step history

## Phase 2H — Browser navigation actions
- [x] Reload the active page with a configurable action timeout
- [x] Navigate backward/forward in the active tab history
- [x] Wait for DOMContentLoaded, Load or Network Idle
- [x] Validate load-state configuration and expose retry only for the idempotent wait action
- [x] Wait for navigation events initiated by Click, Press Key and Select Option actions; capture response URL/status or same-document navigation
- [x] Standalone Wait for Navigation action for the next main-frame navigation, including externally initiated navigation
- [x] Wait for Element (visible, hidden, attached, detached) with iframe targeting
- [x] Wait for URL using a Playwright glob pattern
- [x] Click, Double Click, Right Click and Hover element actions
- [x] Drag and Drop between source/target CSS selectors
- [x] Clear Field and Press Key actions
- [x] Scroll Page with direction and distance controls
- [x] Frame-aware CSS selectors for click, type, select, hover, clear and drag/drop in a selected iframe
- [x] Check checkbox/radio inputs and uncheck checkboxes
- [x] File upload through a selected local file and CSS file-input selector
- [x] Download triggered by a selected element and saved to a chosen destination
- [x] Native Windows file-open and save dialogs through a restricted preload bridge
- [x] Handle JavaScript alert, confirm, prompt and beforeunload dialogs from Click actions
- [x] Standalone per-tab dialog listeners for alert, confirm, prompt and beforeunload, with configurable responses and safe dismissal of unmatched dialogs
- [x] Wait for Popup: capture a popup opened by the active tab, register a named tab and switch execution to it
- [x] Configurable pointer modes: locator auto-waiting or coordinate-based Playwright Mouse API for click, double-click, right-click, hover and drag/drop
- [x] Configurable keyboard/text modes: page-focus or element-targeted key presses, Fill, sequential typing and Insert Text
- [x] Nested iframe chains using ordered CSS selectors, with validation and an eight-level safety limit
- [x] Frame-aware visual selector picking inside the selected iframe chain

## Phase 2I — Variables & expression foundation
- [x] Optional workflow-scoped variable definitions with unique names and IDs.
- [x] Typed String, Number and Boolean variables with validated initial values.
- [x] Set Variable action with literal or expression-based assignment.
- [x] Safe expression parser for arithmetic, comparison, equality and boolean operators; no eval or arbitrary JavaScript.
- [x] Dynamic `{{expression}}` interpolation in action text fields, labels and logs.
- [x] Preserve compatibility with older workflow JSON files that do not contain a variables array.
- [x] Live variable watch panel for workflow-scoped values, updated by Set Variable, For, For Each and error handlers.
- [x] Visual condition builder for If and While blocks, with typed comparisons and AND / OR composition.
- [x] General visual expression builder for variables, typed literals, operators and allowlisted functions across conditions, loops and Set Variable expressions.
- [x] Workflow scope resets on each run; session-global scope shares values by name across workflows until BAS Studio closes.
- [x] Variable groups organize variables in the editor and live watch panel.
- [x] Built-in safe expression helpers for text, numeric calculations, date handling, conversions and JSON arrays.
- [x] Structured nested If / Else / End If blocks with expression-based conditions.
- [x] Structured Switch / Case / Default Case / End Switch blocks with exact type-aware matching and no implicit fall-through.
- [x] For loops with inclusive numeric ranges, configurable signed steps and typed Number counters.
- [x] For Each loops over JSON arrays of primitive values, assigned to typed workflow variables.
- [x] While loops with safe expressions re-evaluated at each iteration.
- [x] Break and Continue with innermost nested-loop semantics.
- [x] A 10,000-iteration safety cap per loop; workflow-level timeout remains available.
- [x] Try / Catch / Finally blocks with nested error routing and optional String error variables.
- [x] Finally runs after success, caught errors, uncaught errors, and before Break / Continue exits an enclosing Try block.

## Current limitations
- Failure handling supports Stop or Continue, with structured Try/Catch/Finally blocks for workflow-level error recovery; custom retry/recovery policies are not implemented.
- The workflow runner uses an ordered Scenario sequence with structured conditional and loop blocks; graph-based branching and parallel execution remain unsupported.
- Global values are session-only (not persisted to disk); global variable names are type-locked for the BAS Studio session, and overlapping runs using the same global variable are rejected to avoid write races.
- Reusable functions currently support pure expression logic only; browser-action sub-workflows, resources and multithreading are not implemented yet.
- The cloud runtime is a not-configured adapter.
- Proxy configuration is not yet exposed as a workflow action/resource.

## Next phase
**Phase 2J — Resources and data management:** add resource definitions, user-input forms, file/data sources and secure secret storage.

## Manual acceptance checks
1. Start browser recording and confirm a visible Chromium window opens.
2. Confirm navigation, click, text entry and single-select actions are recorded.
3. Confirm selector picking works and Escape cancels it.
4. Confirm tabs can be created, selected and closed while keeping at least one tab open.
5. Stop recording and confirm the Chromium session closes and recorded actions are appended.
6. Add Listen for Dialog before a Click that triggers an alert; confirm the alert is accepted and the workflow continues.
7. Configure a Confirm-only listener, trigger an Alert and confirm the unmatched alert is dismissed with a warning; then trigger a Confirm and confirm the selected response is applied.
8. Configure a Prompt listener with text and confirm the prompt receives the configured response.
9. Confirm the listener persists across multiple dialogs, is replaced by a later listener on the same tab, and is removed when the workflow ends or tab closes.
10. Configure inline Click dialog handling while a persistent listener exists; confirm the inline response takes precedence for that click and the persistent listener is restored afterwards.
11. Target an element inside a nested iframe using `iframe[name='outer'] || iframe[name='inner']`; confirm the element action resolves the inner document and malformed/over-deep chains are rejected during validation.
12. Start recording, select a nested iframe chain in an action, open the selector picker and click an element inside the inner frame; confirm both the element CSS selector and full outer-to-inner frame chain are saved to the action.
13. For click, double-click, right-click, hover and drag/drop, test both Locator and Mouse API modes against a visible target; confirm Mouse API mode uses the target centre and Locator mode retains auto-wait/actionability behaviour.
14. For Type Text, verify Fill, sequential keyboard typing and Insert Text; confirm retries are rejected for non-idempotent typing modes.
15. For Press Key, test page-focus and CSS-selector target modes, including a selector inside a nested iframe.
6. Run a simple sequential workflow and confirm its Chromium session closes after completion.
7. Pause a workflow, step once, and confirm exactly one action completes before it pauses again.
8. Confirm the application has no Browser Profiles or Proxy Pools navigation or IPC methods.
9. Copy an action, paste it after another action, and confirm its ID is unique and its settings are preserved.
10. Confirm shortcuts are ignored while editing text fields and are disabled during run/record sessions.
11. Add a comment and bookmark to an action, save/reopen the workflow, and confirm both persist.
12. Search by action name, action type and comment; confirm filtering does not change execution order.
13. Shift-select a range, Ctrl-select individual actions, then copy/paste, duplicate, delete and reorder the block.
14. Assign the same group name to adjacent actions; collapse the group, run it, and toggle all its actions on/off.
15. Open a popup from a Click action, then run Wait for Popup; confirm the already-open popup is captured, assigned the configured tab name and becomes active.
16. Start Wait for Popup before opening a popup manually in Chromium; confirm it is captured and focused.
17. Add String, Number and Boolean workflow variables; save and reopen the workflow and confirm names, types and initial values persist.
18. Add Set Variable actions using literal and expression modes; verify typed assignment, unknown variable rejection, invalid expression errors and division-by-zero handling.
19. Use `{{name}}` and `{{price * quantity}}` in a Log message, URL and Type Text value; confirm current variable values are substituted at execution time.
20. Confirm older workflow JSON files without a `variables` property still load and run.
21. Confirm unknown function calls, property access, unsupported characters and arbitrary JavaScript are rejected; declared workflow functions and allowlisted built-in helpers are accepted.
22. Test nested If blocks with true/false conditions and confirm only the matching branch runs; verify parent-inactive nested conditions do not evaluate.
23. Test If with Else and without Else, plus malformed/unmatched Else and End If markers; malformed structures must fail validation.
24. Test Switch with string, number and boolean values, multiple Case blocks and Default Case; confirm exact type-aware matching and no fall-through.
25. Test nested Switch inside If and If inside Switch; confirm the parent branch state is respected.
26. Attempt to disable, run only, or partially run a structural marker; confirm the editor prevents unsafe operations or the runner rejects unbalanced partial blocks.
27. Test For Loop inclusive ranges, negative steps, mismatched step directions, zero-step rejection and the 10,000-iteration cap.
28. Test For Each with strings, numbers, booleans, empty arrays, malformed JSON, nested arrays/objects and incompatible variable types.
29. Test While with true/false initial conditions, variable updates, Break, Continue and the 10,000-iteration cap.
30. Test nested loops and Break / Continue inside nested If and Switch blocks; verify only the innermost loop is affected.
31. Test Try/Catch with successful and failing actions; confirm Catch is skipped on success and receives failures.
32. Test Try/Finally without Catch; confirm Finally runs and the original error is rethrown afterwards.
33. Test Try/Catch/Finally, nested Try blocks, errors inside Catch and errors inside Finally; confirm correct error propagation to outer handlers.
34. Test optional String error variables and confirm they contain the caught error message.
35. Test Break and Continue across Try/Finally blocks; confirm each enclosing Finally runs before loop control is applied.
36. Test safe expression helpers for string casing, trim, substring, replace, numeric rounding/clamping, date arithmetic/formatting and JSON array split/join/item/contains.
37. Confirm unknown functions, invalid argument counts/types, invalid dates, malformed JSON and oversized helper results fail with clear errors; confirm arbitrary JavaScript and property access remain rejected.
38. Run workflows that update variables through Set Variable, For, For Each and Try/Catch; confirm the live watch panel updates values and retains the final values after completion.
39. Build If and While conditions using String, Number and Boolean variables; combine multiple comparisons with AND / OR and confirm the generated expressions validate.
40. Use the visual expression builder in Switch, Case, For, For Each, While and Set Variable; insert typed literals, operators, variables and each built-in helper template, then run the workflow and confirm results.
41. Confirm workflow-scoped variables reset to initial values on every run, while session-global values persist across different WorkflowRunner instances and workflows.
42. Confirm global variables reject type changes during the app session and block overlapping runs that use the same global name; confirm unrelated global names can run independently.
43. Confirm variable groups appear consistently in the editor and live watch panel, and legacy variables without scope/group retain workflow/General defaults.
44. Create a workflow function with typed parameters, ordered local variables and a typed return expression; save/reopen and confirm its definition persists.
45. Call functions from If, Set Variable, loop expressions and dynamic text; verify argument count, strict argument types and strict return types.
46. Confirm each function call has an isolated scope: parameters and declared locals are available, workflow/global variables are not captured, and separate calls do not leak local values.
47. Call one workflow function from another; confirm recursive calls are rejected with a clear error and nesting cannot exceed 16 calls.
48. Remove or rename a function used by an expression; confirm the missing function fails safely with a clear error and arbitrary JavaScript remains rejected.
