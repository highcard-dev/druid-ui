export interface BuildOptions {
  entry: string;
  /** Rust entries point to Cargo.toml; other languages point to a source file. */
  language?: "typescript" | "rust" | "c" | "zig";
  document?: string;
  outDir?: string;
  /** Stage outside a served directory, on the same filesystem as outDir for atomic publication. */
  stagingDir?: string;
  name?: string;
  /** Guest root WIT file. Defaults to world.wit in the project root. */
  wit?: string;
}
export interface BuildResult {
  file: string;
  dependencies: string[];
  watchDirectories?: string[];
}
