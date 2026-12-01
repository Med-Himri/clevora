import { expect, test } from "@playwright/test";
import { admin, addMember, addVehicle, createTestAgency, expectNoHorizontalScroll, login } from "./helpers";

test("cahier de suivi: Administratif (papers du → au) and Entretien; a new insurance becomes the car's; staff see no money", async ({ page }) => {
  const agency = await createTestAgency();
  const staff = await addMember(agency.agencyId, "staff");
  const carId = await addVehicle(agency.agencyId, { plate: "77777-A-6", brand_model: "Volkswagen Golf 4" });
  await admin().from("oil_changes").insert({ agency_id: agency.agencyId, vehicle_id: carId, date: "2026-02-01", km: 15000, next_km: 25000, items: ["huile", "courroie"] });

  await login(page, agency.email, agency.password);
  await page.goto(`/fleet/${carId}`);
  await page.getByTestId("open-logbook").click();
  await page.waitForURL(/\/logbook/);
  await expect(page.getByTestId("logbook-identity")).toContainText("Volkswagen Golf 4");
  await expect(page.getByTestId("logbook-identity")).toContainText("77777-A-6");

  // Administratif: add the insurance (du → au, assureur, n° de police, montant)
  await page.getByTestId("add-paper").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Assurance" }).click();
  await dialog.getByLabel("Du").fill("2026-11-15");
  await dialog.getByLabel("Au").fill("2027-11-14");
  await dialog.getByLabel("Assureur").fill("Wafa Assurance");
  await dialog.getByLabel("N° de police").fill("POL-555");
  await dialog.getByLabel("Montant payé (facultatif)").fill("4500");
  await dialog.getByTestId("logbook-save").click();
  await expect(page.getByText("Modifications enregistrées.")).toBeVisible();
  const paper = page.getByTestId("paper-row").filter({ hasText: "POL-555", visible: true });
  await expect(paper).toContainText("Assurance");
  await expect(paper).toContainText("15/11/2026");
  await expect(paper).toContainText("14/11/2027");
  await expect(paper).toContainText("4 500 MAD");
  await expect(page.getByTestId("logbook-admin")).toContainText("jusqu'au 14/11/2027");
  await expectNoHorizontalScroll(page);

  // It became the car's insurance (alerts, Assurance page) and an expense in Charges
  const { data: car } = await admin().from("vehicles").select("insurance_expires_on, insurer, policy_number").eq("id", carId).single();
  expect(car).toEqual({ insurance_expires_on: "2027-11-14", insurer: "Wafa Assurance", policy_number: "POL-555" });
  const { data: charges } = await admin().from("charges").select("category, amount").eq("vehicle_id", carId);
  expect(charges).toEqual([{ category: "assurance", amount: 4500 }]);

  // Entretien: the vidange is there; add new tyres
  await page.getByTestId("tab-upkeep").click();
  await expect(page.getByTestId("upkeep-row").filter({ hasText: "Vidange", visible: true })).toContainText("Courroie / chaîne");
  await page.getByTestId("add-upkeep").click();
  await dialog.getByRole("radio", { name: "Pneus" }).click();
  await dialog.getByLabel("Km").fill("52000");
  await dialog.getByLabel("Note").fill("4 pneus Michelin");
  await dialog.getByTestId("logbook-save").click();
  await expect(page.getByTestId("upkeep-row").filter({ hasText: "4 pneus Michelin", visible: true })).toContainText("52 000 km");

  // Staff: same cahier, no amounts, no delete
  await page.context().clearCookies();
  await login(page, staff.email, staff.password);
  await page.goto(`/fleet/${carId}/logbook`);
  await expect(page.getByTestId("paper-row").filter({ hasText: "POL-555", visible: true })).toBeVisible();
  await expect(page.getByTestId("logbook-admin")).not.toContainText("MAD");
  await expect(page.getByRole("button", { name: /^Supprimer/ })).toHaveCount(0);
});
