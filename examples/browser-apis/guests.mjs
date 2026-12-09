export const guests = [
  ...[
    ["index", "src/view.openui"],
    ["checks", "src/checks.openui"],
  ].map(([name, document]) => ({
    entry: "guest/Cargo.toml",
    language: "rust",
    name,
    document,
  })),
  ...["orbit", "gl", "gpu", "audio", "video", "decoded", "clock"].map(
    (name) => ({
      entry: `guest/scenes/${name}/Cargo.toml`,
      language: "rust",
      wit: `guest/scenes/${name}/world.wit`,
      name,
    }),
  ),
  {
    entry: "guest/invaders/Cargo.toml",
    language: "rust",
    wit: "guest/invaders/world.wit",
    name: "invaders",
  },
];
