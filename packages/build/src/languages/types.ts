export interface LanguageBuildContext {
  entry: string;
  stagingDir: string;
  outDir: string;
  name: string;
  witDir: string;
  worldName: string;
}

export interface LanguageBuildResult {
  component: Uint8Array;
  dependencies: string[];
  watchDirectories?: string[];
}

export interface LanguageBuilder {
  build(context: LanguageBuildContext): Promise<LanguageBuildResult>;
}
