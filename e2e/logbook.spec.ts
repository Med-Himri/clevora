import { expect, test } from "@playwright/test";
import { admin, addMember, addVehicle, createTestAgency, expectNoHorizontalScroll, login } from "./helpers";

test("cahier de suivi: a car's whole story (purchase, rentals, vidanges, papers); staff never see money", async ({ page }) => {
  const agency = await createTestAgency();
  const staff = await addMember(agency.agencyId, "staff");
  const carId = await addVehicle(agency.agencyId, { plate: "77777-A-6", brand_model: "Toyota Yaris" });
  const sb = admin();
  await sb.from("vehicle_finance").insert({ agency_id: agency.agencyId, vehicle_id: carId, purchase_date: "2025-01-10", purchase_price: 160000, mode: "cash" });
  await sb.from("oil_changes").insert({ agency_id: agency.agencyId, vehicle_id: carId, date: "2026-02-01", km: 15000, next_km: 25000, items: ["huile", "filtre_huile"] });
  await sb.from("charges").insert([
    { agency_id: agency.agencyId, vehicle_id: carId, date: "2026-03-05", category: "taxe", amount: 700, note: "Vignette" },
    { agency_id: agency.agencyId, vehicle_id: carId, date: "2026-03-10", category: "adblue", amount: 120 },
  ]);

  await login(page, agency.email, agency.password);
  await page.goto(`/fleet/${carId}`);
  await page.getByTestId("open-logbook").click();
  await page.waitForURL(/\/logbook/);
  const book = page.getByTestId("logbook");
  await expect(book.locator("[data-kind=purchase]")).toContainText("Achat de la voiture");
  await expect(book.locator("[data-kind=purchase]")).toContainText("160 000 MAD");
  await expect(book.locator("[data-kind=oil]")).toContainText("Vidange à 15 000 km");
  await expect(book.locator("[data-kind=charge]").filter({ hasText: "Taxe / vignette" })).toContainText("700 MAD");
  await expect(book.locator("[data-kind=charge]").filter({ hasText: "AdBlue" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Papiers only
  await page.getByRole("link", { name: /Papiers/ }).click();
  await expect(book.locator("[data-kind=oil]")).toHaveCount(0);
  await expect(book.locator("[data-kind=charge]").filter({ hasText: "Taxe / vignette" })).toBeVisible();

  // Staff: the story without money
  await page.context().clearCookies();
  await login(page, staff.email, staff.password);
  await page.goto(`/fleet/${carId}/logbook`);
  await expect(page.getByTestId("logbook").locator("[data-kind=oil]")).toBeVisible();
  await expect(page.getByTestId("logbook").locator("[data-kind=purchase], [data-kind=charge]")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Argent/ })).toHaveCount(0);
  await expect(page.getByTestId("logbook")).not.toContainText("MAD");
});
