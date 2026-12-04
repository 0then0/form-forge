// @vitest-environment node

import { expect, test } from "vitest";
import { preferredLocale } from "./locale";

test("honors language weights with optional whitespace", () => {
  expect(preferredLocale("fr; q=0.9,de;q=0.5")).toBe("fr");
  expect(preferredLocale("pt-PT ; q=0.8, en;q=0.5")).toBe("pt-BR");
});
