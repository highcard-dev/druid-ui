export const guests = [
  ...[
    ["index", "src/view.openui"],
    ["checks", "src/checks.openui"],
  ].map(([name, document]) => ({
    entry: "guest/Cargo.toml",
    language: "rust",
    worldName: "browser-client",
    name,
    document,
  })),
  ...["orbit", "gl", "gpu", "audio", "video", "decoded", "clock"].map(
    (name) => ({
      entry: `guest/scenes/${name}/Cargo.toml`,
      language: "rust",
      worldName: "druid-canvas",
      name,
    }),
  ),
  {
    entry: "guest/invaders/Cargo.toml",
    language: "rust",
    worldName: "druid-game",
    name: "invaders",
  },
];
