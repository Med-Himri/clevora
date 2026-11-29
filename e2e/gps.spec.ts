import { expect, test } from "@playwright/test";
import { addMember, createTestAgency, expectNoHorizontalScroll, login } from "./helpers";

test("GPS: admins link the GPS platform (IP:port, never a password); everyone opens it from the GPS section", async ({ page }) => {
  const agency = await createTestAgency();
  const staff = await addMember(agency.agencyId, "staff");

  await login(page, agency.email, agency.password);
  await page.goto("/gps");
  await expect(page.getByText("Le GPS n'est pas encore relié")).toBeVisible();
  await page.getByRole("link", { name: "Relier le GPS" }).click();
  await page.waitForURL(/section=gps/);

  const form = page.getByTestId("settings-gps");
  await form.getByLabel("Nom de la plateforme").fill("GPS Master");
  // A login inside the address is refused
  await form.getByLabel("Adresse de la plateforme GPS").fill("http://admin:secret@41.92.3.4:8080");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form.getByText(/Adresse non valide/)).toBeVisible();
  // An IP with its port is fine (http added)
  await form.getByLabel("Adresse de la plateforme GPS").fill("41.92.3.4:8080");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Modifications enregistrées.")).toBeVisible();

  // Staff open it from the GPS section
  await page.context().clearCookies();
  await login(page, staff.email, staff.password);
  await page.goto("/gps");
  const open = page.getByTestId("gps-open");
  await expect(open).toHaveText(/Ouvrir GPS Master/);
  await expect(open).toHaveAttribute("href", "http://41.92.3.4:8080/");
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("rel", /noopener/);
  await expectNoHorizontalScroll(page);
});
