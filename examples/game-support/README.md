# Shared capability examples

Persistence, fullscreen, gamepad and clocks/randomness each build their own `druid-game` guest. Their React entries supply the title and storage identity to [host.tsx](host.tsx). Their Rust entries select the example and use the lifecycle handlers in [guest.rs](guest.rs).

[runtime.rs](runtime.rs) handles WIT rendering and input. [simulation.rs](simulation.rs) holds the puzzle and arena rules and their checkpoint tests. Run `npm run test:games` from the repository root to exercise those rules.
