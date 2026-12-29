import { test, expect } from "./fixtures";

declare global {
  interface Window {
    cspViolations: string[];
    inlineScriptRan?: boolean;
  }
}

test("strict CSP permits hydration and blocks inline executable scripts", async ({ page }) => {
  await page.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.cspViolations.push(event.violatedDirective);
    });
  });
  await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("script-src 'self'");
  await expect(page.getByRole("article")).toHaveCount(6);
  expect(await page.locator("script:not([src]):not([type])").count()).toBe(0);
  expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.inlineScriptRan = true";
    document.head.append(script);
  });
  expect(await page.evaluate(() => window.inlineScriptRan)).toBeUndefined();
});

test("native inputs enforce card and column field caps", async ({ page }) => {
  await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
  await page.goto("/");
  const column = page.getByRole("textbox", { name: "Rename Backlog" });
  await column.fill("x".repeat(101));
  await expect(column).toHaveValue("x".repeat(100));
  await column.press("Escape");
  await page.getByRole("button", { name: "Add card to Backlog" }).click();
  const title = page.getByLabel("Title", { exact: true });
  const details = page.getByLabel("Details", { exact: true });
  await title.fill("x".repeat(201));
  await expect(title).toHaveValue("x".repeat(200));
  await details.fill("x".repeat(20_001));
  await expect(details).toHaveValue("x".repeat(20_000));
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
});
