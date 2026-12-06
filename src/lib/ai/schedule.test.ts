import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { parseSchedule } = await import("./schedule");

describe("parseSchedule", () => {
  it("reads the JSON answer", () => {
    expect(parseSchedule('Voici : {"monthly_payment":6213,"months":36,"first_payment_on":"2025-06-10","lender":"Wafasalaf","financed":180000}')).toEqual({
      monthly_payment: 6213,
      months: 36,
      first_payment_on: "2025-06-10",
      lender: "Wafasalaf",
      financed: 180000,
    });
  });
  it("accepts amounts written as text with separators", () => {
    expect(parseSchedule('{"monthly_payment":"6,213.00","months":"36","first_payment_on":"2025-06-10","lender":"","financed":"180 000"}')).toMatchObject({
      monthly_payment: 6213,
      months: 36,
      lender: null,
      financed: 180000,
    });
  });
  it("drops wrong values but keeps the good ones", () => {
    expect(parseSchedule('{"monthly_payment":-5,"months":36.5,"first_payment_on":"10/06/2025","lender":null,"financed":null}')).toBeNull();
    expect(parseSchedule('{"monthly_payment":6213,"months":500,"first_payment_on":"bad"}')).toMatchObject({ monthly_payment: 6213, months: null, first_payment_on: null });
  });
  it("not a schedule, or no JSON", () => {
    expect(parseSchedule('{"error":"unreadable"}')).toBeNull();
    expect(parseSchedule("je ne sais pas")).toBeNull();
  });
});
