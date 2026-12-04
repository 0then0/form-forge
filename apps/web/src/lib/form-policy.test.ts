import { describe, expect, it } from "vitest";

import { formPolicyMutationSchema, getIntakeState } from "./form-policy";
import { formatIntakeOpening } from "./public-form-messages";

const opensAt = new Date("2030-01-01T10:00:00.000Z");
const closesAt = new Date("2030-01-01T11:00:00.000Z");
const policy = {
  opensAt,
  closesAt,
  paused: false,
  maxAccepted: 2,
  acceptedCount: 1,
};

describe("intake window", () => {
  it("includes the opening instant and excludes the closing instant", () => {
    expect(getIntakeState(policy, new Date(opensAt.getTime() - 1))).toEqual({
      status: "scheduled",
      opensAt: opensAt.toISOString(),
    });
    expect(getIntakeState(policy, opensAt)).toEqual({ status: "open" });
    expect(getIntakeState(policy, new Date(closesAt.getTime() - 1))).toEqual({
      status: "open",
    });
    expect(getIntakeState(policy, closesAt)).toEqual({ status: "closed" });
    expect(getIntakeState(policy, new Date(closesAt.getTime() + 1))).toEqual({
      status: "closed",
    });
  });

  it("honors pause and quota and allows forms without scheduling", () => {
    expect(getIntakeState({ ...policy, paused: true }, opensAt).status).toBe(
      "closed",
    );
    expect(
      getIntakeState({ ...policy, acceptedCount: 2 }, opensAt).status,
    ).toBe("closed");
    expect(
      getIntakeState({ ...policy, opensAt: null, closesAt: null }, new Date(0))
        .status,
    ).toBe("open");
  });

  it("accepts omitted and cleared opening times and compares offsets by instant", () => {
    const input = {
      expectedRevision: "2030-01-01T00:00:00.000Z",
      policy: {
        paused: false,
        collectMetadata: false,
        maxAccepted: null,
        closedMessage: "",
        closesAt: closesAt.toISOString(),
      },
    };
    expect(formPolicyMutationSchema.safeParse(input).success).toBe(true);
    for (const opening of [
      null,
      "2030-01-01T13:00:00+03:00",
      "2030-01-01T10:00:00.500000Z",
    ]) {
      expect(
        formPolicyMutationSchema.safeParse({
          ...input,
          policy: { ...input.policy, opensAt: opening },
        }).success,
      ).toBe(true);
    }
    for (const opening of [
      "2030-01-01T14:00:00+03:00",
      "2030-01-01T12:00:00Z",
      "2030-01-01T10:00:00.5009Z",
    ]) {
      expect(
        formPolicyMutationSchema.safeParse({
          ...input,
          policy: { ...input.policy, opensAt: opening },
        }).success,
      ).toBe(false);
    }
  });

  it("includes the configured milliseconds in a scheduled opening notice", () => {
    expect(formatIntakeOpening("2030-01-01T10:00:00.500Z", "fr")).toContain(
      "10:00:00,500 UTC",
    );
  });
});
