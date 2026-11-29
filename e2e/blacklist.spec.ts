import { expect, test } from "@playwright/test";
import { addMember, addVehicle, createTestAgency, expectNoHorizontalScroll, login, uid } from "./helpers";

test("liste noire: staff add someone, the reservation flags their CIN, only admins remove them", async ({ page }) => {
  const agency = await createTestAgency();
  const staff = await addMember(agency.agencyId, "staff");
  await addVehicle(agency.agencyId, { plate: `BL${uid().slice(-4).toUpperCase()}-A-6`, brand_model: "Dacia Logan" });
  const cin = `BL${Math.floor(100000 + Math.random() * 899999)}`;

  // Staff add the person from the Liste noire page
  await login(page, staff.email, staff.password);
  await page.goto("/blacklist");
  await expect(page.getByText("Personne sur la liste noire")).toBeVisible();
  await page.getByTestId("blacklist-add").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Numéro de CIN").fill(cin.toLowerCase());
  await dialog.getByLabel("Nom et prénom").fill("Client Problème");
  await dialog.getByRole("radio", { name: "Accident" }).click();
  await dialog.getByLabel("Ce qui s'est passé").fill("Accident, pare-chocs cassé, refus de payer.");
  await dialog.getByTestId("blacklist-save").click();
  await expect(page.getByText("Modifications enregistrées.")).toBeVisible();
  const row = page.getByTestId("blacklist-row").filter({ hasText: "Client Problème", visible: true });
  await expect(row).toContainText("Accident");
  await expect(row.getByTestId("blacklist-remove")).toHaveCount(0); // staff cannot remove
  await expectNoHorizontalScroll(page);

  // The reservation flags the CIN as soon as it is typed
  await page.goto("/reservations/new");
  await page.getByTestId("available-cars").getByRole("radio", { name: /Dacia Logan/ }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByLabel("Numéro de CIN").fill(cin);
  const alert = page.getByTestId("driver1-blacklisted");
  await expect(alert).toContainText("Client Problème est sur la liste noire");
  await expect(alert).toContainText("Accident");
  await expect(alert).toContainText("pare-chocs cassé");

  // Admins take them off the list
  await page.context().clearCookies();
  await login(page, agency.email, agency.password);
  await page.goto("/blacklist");
  await page.getByTestId("blacklist-row").filter({ hasText: "Client Problème", visible: true }).getByTestId("blacklist-remove").click();
  await page.getByRole("dialog").getByRole("button", { name: "Retirer de la liste" }).click();
  await expect(page.getByText("Personne sur la liste noire")).toBeVisible();
});
