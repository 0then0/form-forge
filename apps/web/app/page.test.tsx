import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/auth/session", () => ({ getSession: mocks.getSession }));
vi.mock("@/components/language-select", () => ({ LanguageSelect: () => null }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));

import MarketingPage from "./page";

describe("MarketingPage", () => {
  it.each([
    [null, "/login"],
    [{ user: { id: "user-1" } }, "/app"],
  ])(
    "routes the main action according to the session",
    async (session, href) => {
      mocks.getSession.mockResolvedValue(session);

      render(await MarketingPage());

      expect(
        screen.getByRole("link", { name: "Open workspace" }),
      ).toHaveAttribute("href", href);
      expect(
        screen.getByRole("link", { name: "View on GitHub" }),
      ).toHaveAttribute("href", "https://github.com/0then0/form-forge");
      expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(4);
    },
  );
});
