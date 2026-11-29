import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { addMember, addVehicle, admin, createTestAgency, expectNoHorizontalScroll, login } from "./helpers";

/** A fake Traccar platform: two boxes, one named with a car's plate, one known by its IMEI. */
function fakeTraccar(token: string): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${token}`) {
        res.writeHead(401).end();
        return;
      }
      res.setHeader("Content-Type", "application/json");
      const now = new Date().toISOString();
      if (req.url === "/api/devices") {
        res.end(JSON.stringify([
          { id: 1, name: "Logan 11111-A-6", uniqueId: "861000000000001", status: "online" },
          { id: 2, name: "Boîtier 2", uniqueId: "861000000000002", status: "online" },
          { id: 3, name: "Boîtier sans voiture", uniqueId: "861000000000003", status: "offline" },
        ]));
      } else if (req.url === "/api/positions") {
        res.end(JSON.stringify([
          { deviceId: 1, latitude: 33.5731, longitude: -7.5898, speed: 32.4, course: 90, fixTime: now },
          { deviceId: 2, latitude: 34.0209, longitude: -6.8416, speed: 0, course: 0, fixTime: now },
        ]));
      } else res.writeHead(404).end();
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
  });
}

test("GPS API: admins connect the platform (key never shown again), everyone sees the cars on the map", async ({ page }) => {
  const { server, url } = await fakeTraccar("test-token-123");
  try {
    const agency = await createTestAgency();
    const staff = await addMember(agency.agencyId, "staff");
    await addVehicle(agency.agencyId, { plate: "11111-A-6", brand_model: "Dacia Logan" });
    const clio = await addVehicle(agency.agencyId, { plate: "22222-B-6", brand_model: "Renault Clio" });
    await admin().from("vehicles").update({ gps_device_id: "861000000000002" }).eq("id", clio);

    await login(page, agency.email, agency.password);
    await page.goto("/settings?section=gps");
    const form = page.getByTestId("gps-api-form");
    await form.getByRole("radio", { name: /Traccar/ }).click();
    await form.getByLabel("Adresse de l'API").fill(url);
    // A wrong key: refused by the platform
    await form.getByLabel("Clé API").fill("wrong-key");
    await form.getByTestId("gps-api-save").click();
    await expect(form.getByTestId("gps-test-error")).toContainText("refuse la clé");
    // The right key
    await form.getByLabel("Clé API").fill("test-token-123");
    await form.getByTestId("gps-api-save").click();
    await expect(form.getByTestId("gps-test-ok")).toContainText("3 boîtiers trouvés, 2 reliés à vos voitures");
    await expect(form.getByTestId("gps-test-ok")).toContainText("Boîtier sans voiture");
    // The key is never sent back to the page
    await page.reload();
    await expect(page.getByTestId("gps-key-saved")).toBeVisible();
    await expect(page.getByLabel("Clé API")).toHaveValue("");
    expect(await page.content()).not.toContain("test-token-123");

    // Staff see both cars on the map
    await page.context().clearCookies();
    await login(page, staff.email, staff.password);
    await page.goto("/gps");
    const cars = page.getByTestId("gps-car");
    await expect(cars).toHaveCount(2);
    await expect(cars.filter({ hasText: "Dacia Logan" })).toContainText("En mouvement · 60 km/h");
    await expect(cars.filter({ hasText: "Renault Clio" })).toContainText("À l'arrêt");
    await expect(page.getByTestId("gps-map").locator(".leaflet-marker-icon")).toHaveCount(2);
    await expectNoHorizontalScroll(page);
    // Staff never reach the settings
    const res = await page.request.get("/api/gps/positions");
    expect(JSON.stringify(await res.json())).not.toContain("test-token-123");
  } finally {
    server.close();
  }
});
