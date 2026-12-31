# Supported OpenUI components
Public App uses shared sections only. Other hosts add their own section. Local custom components require your own host.
Read lines 1–12 first. Options, actions and examples on lines 118–139. Ranges include both ends.
- 15–27 Layout · Box, Stack, Row, Grid, GridItem, AspectRatio, ScrollArea, Container, Responsive, Sticky, Spacer, Fill, Separator
- 30–46 Content · Heading, TextContent, Card, Badge, CopyText, CardHeader, CardContent, CardFooter, Item, CardTitle, CardDescription, Icon, Avatar, Image, Link, Code, Markdown
- 49–57 Actions · Button, Tabs, Navigation, ButtonGroup, Breadcrumb, DropdownMenu, ContextMenu, MenuItem, ContextMenuItem
- 60–73 Forms · Field, Input, NumberInput, PasswordInput, Textarea, Select, Switch, Checkbox, InputGroup, Form, RadioGroup, ToggleGroup, Combobox, Slider
- 76–90 Feedback · StatusMessage, Empty, Progress, Spinner, Skeleton, Alert, Toast, Collapsible, Accordion, Dialog, AlertDialog, Sheet, Drawer, Tooltip, Popover
- 93–97 Data · Chart, Graph, Terminal, LogView, Table
- 100–107 Browser · ScrollView, Canvas, CanvasApp, Video, Keyboard, Pointer, Viewport, Overlay
- 110–111 Deployment-linked App · Resource, HostControl
- 114–115 Private dashboard · Resource, HostControl

## Layout
Box(children: any[], options?: BoxOptions) — Neutral wrapper for bounded styling and custom layout.
Stack(children: any[], options?: BoxOptions) — Vertical flow with gaps between children.
Row(children: any[], options?: BoxOptions) — Horizontal flow that wraps and centers items vertically.
Grid(children: any[], options?: BoxOptions) — Responsive columns. Defaults to one column and two from md.
GridItem(children: any[], options?: BoxOptions) — Set span inside a Grid. Keep span within the current column count.
AspectRatio(children: any[], options?: BoxOptions) — Reserve a stable aspect ratio for media. Defaults to video.
ScrollArea(children: any[], options?: BoxOptions) — Scroll overflowing content within a bounded dimension.
Container(children: any[], options?: BoxOptions) — Centered, padded content within the app.
Responsive(children: any[], at: "narrow" | "wide") — Show content in narrow or wide containers.
Sticky(children: any[]) — Stick inside the layout on wide screens.
Spacer() — Flexible space.
Fill(children: any[], padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid fill layout with fixed responsive behavior.
Separator(padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid horizontal separator.

## Content
Heading(text: string, options?: {level?: "h1" | "h2" | "h3" | "h4"}) — Druid section heading.
TextContent(text: string, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Plain text inheriting the Druid theme.
Card(children: any[], options?: {title?: string, description?: string, padding?: "none" | "xs" | "sm" | "md" | "lg"}) — Druid card containing a titled section.
Badge(text: string, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid metadata badge.
CopyText(text: string) — Copy visible text to clipboard on activation.
CardHeader(children: any[]) — Group child components.
CardContent(children: any[]) — Group child components.
CardFooter(children: any[]) — Group child components.
Item(children: any[]) — Group child components.
CardTitle(text: string) — Title inside CardHeader.
CardDescription(text: string) — Supporting copy.
Icon(name: "activity" | "copy" | "database" | "refresh" | "server" | "settings" | "terminal" | "trash" | "play" | "stop" | "more" | "loading" | "expand" | "check", label: string) — Named icon.
Avatar(fallback: string, src?: string) — Square avatar with fallback.
Image(src: string, alt: string) — Responsive image.
Link(label: string, href: string) — External web link.
Code(text: string) — Literal preformatted text.
Markdown(text: string) — Plain paragraphs with bold and inline code. HTML stays escaped.

## Actions
Button(label: string, action: ActionExpression, options?: {icon?: "refresh" | "play" | "settings" | "trash", variant?: "default" | "secondary" | "outline" | "ghost" | "destructive" | "link", size?: "default" | "sm" | "lg" | "xs", loading?: boolean, disabled?: boolean, ariaLabel?: string}) — Trigger an action. Use variant secondary, outline, ghost or destructive for alternate emphasis.
Tabs(items: {value: string, label: string, disabled?: boolean, icon?: "dashboard" | "settings" | "archive" | "book" | "message"}[], value: string, onChange: ActionExpression, label: string, children?: any[], options?: {variant?: "line" | "default", disabled?: boolean, links?: {label: string, href: string, icon?: "dashboard" | "settings" | "archive" | "book" | "message"}[]}) — Controlled Druid tabs with optional icons and external navigation links. Children contain the selected panel composed in the document.
Navigation(label: string, active: boolean, children: any[], padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg", layout?: "adaptive") — Navigation landmark. The adaptive layout stacks touch controls and uses a row on short screens. Inactive groups are visible but inert.
ButtonGroup(children: any[]) — Group related buttons.
Breadcrumb(label: string, children: any[]) — Navigation path.
DropdownMenu(label: string, children: any[]) — Menu of actions.
ContextMenu(label: string, children: any[]) — Right click or long press.
MenuItem(label: string, action: ActionExpression) — Action in matching menu.
ContextMenuItem(label: string, action: ActionExpression) — Action in matching menu.

## Forms
Field(label: string, description: string, children: any[], errors?: string[], disabled?: boolean, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — An accessible Druid field with a label, help text and validation feedback.
Input(value: string, onChange: ActionExpression, disabled?: boolean, placeholder?: string, min?: number, max?: number, step?: number | "any", padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid text input. Change actions receive the edited string as value.
NumberInput(value: string, onChange: ActionExpression, disabled?: boolean, placeholder?: string, min?: number, max?: number, step?: number | "any", padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid number input. Change actions receive the edited string as value.
PasswordInput(value: string, onChange: ActionExpression, disabled?: boolean, placeholder?: string, min?: number, max?: number, step?: number | "any", padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid password input. Change actions receive the edited string as value.
Textarea(value: string, onChange: ActionExpression, disabled?: boolean, placeholder?: string, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid multiline text input.
Select(options: {value: string, label: string, disabled?: boolean}[], value: string, onChange: ActionExpression, disabled?: boolean, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid single-choice select.
Switch(checked: boolean, onChange: ActionExpression, disabled?: boolean, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid switch. Change actions receive a boolean value.
Checkbox(checked: boolean, onChange: ActionExpression, disabled?: boolean, padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Druid checkbox. Change actions receive a boolean value.
InputGroup(children: any[]) — Group an input with adjacent controls.
Form(label: string, submit: ActionExpression, children: any[], pending?: boolean) — Submit controlled fields.
RadioGroup(label: string, items: {label: string, value: string}[], value: string, onChange: ActionExpression) — Controlled choice. Sends value to the change action.
ToggleGroup(label: string, items: {label: string, value: string}[], value: string, onChange: ActionExpression) — Controlled choice. Sends value to the change action.
Combobox(label: string, items: {label: string, value: string}[], value: string, onChange: ActionExpression) — Controlled choice. Sends value to the change action.
Slider(label: string, value: number, min: number, max: number, onChange: ActionExpression) — Range control. Sends a numeric string.

## Feedback
StatusMessage(text: string, kind?: "info" | "success" | "warning" | "error", padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Accessible status or error feedback.
Empty(label: string, children: any[]) — Empty state.
Progress(label: string, value: number) — Percentage.
Spinner(label: string) — Busy indicator.
Skeleton() — Loading placeholder.
Alert(text: string) — Important message.
Toast(text: string) — State-controlled notification.
Collapsible(label: string, children: any[]) — Expandable content.
Accordion(label: string, children: any[]) — Expandable content.
Dialog(label: string, children: any[], close: string) — Open labeled content and return focus to trigger on dismiss.
AlertDialog(label: string, children: any[], close: string) — Open labeled content and return focus to trigger on dismiss.
Sheet(label: string, children: any[], close: string) — Open labeled content and return focus to trigger on dismiss.
Drawer(label: string, children: any[], close: string) — Open labeled content and return focus to trigger on dismiss.
Tooltip(text: string, children: any[]) — Help for a focusable trigger.
Popover(label: string, children: any[]) — Floating content.

## Data
Chart(label: string, series: {name: string, value: number}[], options?: {unit?: "bytes" | "percent" | "number", kind?: "area" | "bar" | "line" | "pie", limit?: number, limitLabel?: string, empty?: string}) — Responsive named series with optional limit line.
Graph(nodes: {id: string, label: string, status?: string}[], edges: {source: string, target: string}[], onSelect: ActionExpression) — Select a node by ID. Incoming edges list its dependencies.
Terminal(label: string, session: string) — Host-resolved interactive session. Pass a session key.
LogView(label: string, lines: string[], follow?: boolean) — Search and follow the most recent 2000 lines.
Table(label: string, columns: string[], rows: string[][]) — Scrollable text table.

## Browser
ScrollView(id: string, axis: "horizontal" | "vertical", children: any[], paged?: boolean) — An instance-local scroll container. Paged children fill the viewport.
Canvas(id: string, width?: number, height?: number, label?: string) — A WASM-controlled drawing surface. Width and height are backing pixels, not layout styling. Use its instance-local id with the canvas WIT interface.
CanvasApp(id: string, wasmUrl: string, width?: number, height?: number, label?: string, fill?: boolean, activity?: "inactive" | "standby" | "active", statusAction?: string) — An independently hosted canvas-only WASM application. Layout width/height default to 640x360. Relative URLs resolve against the parent WASM. Each app has its own state and resources; overlays do not send commands to it.
Video(id: string, label?: string) — A WASM-controlled video surface, matched by instance-local id to the video WIT interface.
Keyboard(id: string, codes: string[], children: any[], label?: string) — A focus-scoped keyboard region. Send only the listed physical codes to the guest's exported keyboard.handle-event. Native controls and typing remain unaffected. Inert without a running keyboard-enabled guest.
Pointer(id: string, events: "down" | "up" | "move" | "enter" | "leave" | "click" | "double-click" | "wheel" | "cancel" | "blur"[], children: any[], label?: string, preventContextMenu?: boolean, coordinateReference?: string, pointerLock?: boolean) — A region-scoped pointer listener. Events are typed mouse/pen/touch input to the guest's pointer.handle-event, with region-relative CSS coordinates. Moves coalesce once per pointer/frame; down/up and wheel are immediate. Enable pointerLock for relative FPS mouse movement on click. Captures drags, ignores native controls and stays inert without a pointer-enabled guest. Cancel/blur release held state regardless of selected events.
Viewport(surface: any, children: any[], fill?: boolean) — A drawing surface with in-viewport UI. Surface determines its dimensions; compose Overlay children for accessible game HUDs and menus. No clipping or positioning outside this viewport.
Overlay(position: "top" | "bottom" | "center", children: any[], interactive?: boolean, align?: "end") — Controls inside a Viewport, anchored top, bottom or center. Center panels are width-bounded and scroll within the viewport. Set interactive=false for a click-through HUD. End alignment fits the panel to its content and leaves the rest of the surface available for input.

## Deployment-linked App
Resource(source: "endpoints", children?: any[], padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Publish player-facing addresses to $connections.items (name, ip, open).
HostControl(source: "availability" | "metrics" | "backups" | "create-backup" | "update" | "tasks", children?: any[], padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Existing platform controls. availability wraps ready children. metrics publishes $metrics with cpu and memory series, cpuLimit, memoryLimit, cpuLabel, memoryLabel and empty.

## Private dashboard
Resource(source: "identity" | "endpoints", children?: any[], padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Publish $identity (name, release, version, status) or $connections (items and empty).
HostControl(source: "availability" | "metrics" | "backups" | "create-backup" | "update" | "management" | "tasks" | "editor" | "ssh" | "preview", children?: any[], padding?: "none" | "xs" | "sm" | "md" | "lg", margin?: "none" | "xs" | "sm" | "md" | "lg") — Existing platform controls. availability wraps ready children. metrics publishes $metrics with cpu and memory series, cpuLimit, memoryLimit, cpuLabel, memoryLabel and empty.

## Options and notation
Arguments are positional. ? marks optional arguments. Use inline action objects for guest handlers. Example from the starter
```text
$message = "Ready"
root = Stack([TextContent($message), Button("Say hello", {type:"Greet", params:{}})])
```
BoxOptions accepts scalar values or overrides by container width in px (base=0, sm=480, md=768, lg=1024, xl=1280). Example `Grid([left,right],{columns:{base:1,md:2},gap:"md"})`.
- `display` — `block|flex|grid`
- `direction` — `row|column`
- `wrap, grow` — `boolean`
- `align` — `start|center|end|stretch|baseline`
- `justify` — `start|center|end|between|around`
- `columns, span` — `integer 1–12`
- `gap, padding, margin, radius` — `none|xs|sm|md|lg|xl|2xl|integer 0–96`
- `width, height, minWidth, maxWidth, minHeight, maxHeight` — `none|xs|sm|md|lg|xl|2xl|integer 0–2048|auto|full|fit`
- `surface` — `background|card|muted|accent|transparent|glass|hero`
- `border` — `none|subtle|strong`
- `shadow` — `none|sm|md|lg`
- `overflow` — `visible|auto|hidden`
- `ratio` — `square|video|wide`

Terminal needs a matching session and host resolver, provided in the internal dashboard with a daemon. Browser events require corresponding guest exports.
For local examples read reference/examples/{monitor,settings,list}.openui. Their actions require guest handlers. In a browser see [monitor](examples/monitor.openui), [settings](examples/settings.openui) or [list](examples/list.openui).
