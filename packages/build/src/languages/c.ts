import type { LanguageBuilder } from "./types";
import { prepareNative, linkNative } from "./native";

export const cBuilder: LanguageBuilder = {
  async build(context) {
    return linkNative(
      context,
      await prepareNative(context),
      context.entry,
      "c",
    );
  },
};
