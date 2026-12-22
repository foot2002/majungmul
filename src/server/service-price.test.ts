import { describe, expect, it } from "vitest";
import { parseServiceInput } from "./admin";

const base = {
  name: "베이직",
  status: "active",
  createLimit: 1,
  editLimit: 3,
  pointAmount: 4,
  monthlyPostLimit: 30,
  storageLabel: "1GB",
  makePriority: "normal",
};

describe("service price", () => {
  it("keeps a whole-won price on the service", () => {
    const parsed = parseServiceInput({ ...base, price: 27500 });
    expect(parsed.service?.price).toBe(27500);
  });

  it("allows a free service and rejects a negative or fractional price", () => {
    expect(parseServiceInput({ ...base, price: 0 }).service?.price).toBe(0);
    expect(parseServiceInput({ ...base, price: -1 }).error).toBe("금액은 0원부터 1000만 원까지예요");
    expect(parseServiceInput({ ...base, price: 10.5 }).error).toBe("금액은 0원부터 1000만 원까지예요");
  });
});
