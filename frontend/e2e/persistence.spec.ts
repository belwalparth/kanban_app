import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import type { BoardState } from "../lib/board-api";

test("retry after a lost creation response does not duplicate the card", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "One real API retry check.");
  const title = `Lost response check ${randomUUID()}`;
  await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
  const boards = await (await page.request.get("/api/boards")).json();
  const boardId = boards.find((board: { role: string }) => board.role === "owner").id;
  try {
    await page.goto("/");
    await page.locator('[data-column="backlog"]').getByRole("button", { name: /Add card/ }).click();
    await page.getByLabel("Title", { exact: true }).fill(title);
    let loseResponse = true;
    await page.route(`**/api/boards/${boardId}/operations`, async route => {
      if (!loseResponse) return route.continue();
      loseResponse = false;
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.abort("failed");
    });
    await page.getByRole("button", { name: "Create card", exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'New card' }).getByRole("alert")).toBeVisible();
    await page.getByRole("button", { name: "Create card", exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'New card' }).getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "Create card", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.getByRole("article", { name: title, exact: true })).toBeVisible();
    const saved = await (await page.request.get(`/api/boards/${boardId}`)).json() as BoardState;
    expect(saved.board.columns.flatMap(column => column.cards).filter(card => card.title === title)).toHaveLength(1);
  } finally {
    const saved = await (await page.request.get(`/api/boards/${boardId}`)).json() as BoardState;
    const operations = saved.board.columns.flatMap(column => column.cards.filter(card => card.title === title)
      .map(card => ({ type: "delete_card", id: card.id, expected_version: card.version ?? 0 })));
    if (operations.length) expect((await page.request.post(`/api/boards/${boardId}/operations`, { data: { operations } })).ok()).toBe(true);
  }
});

test("real API saves card creation, editing, movement, deletion, and reload/login persistence", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "One real-data check; responsive interactions are covered separately.");
  const title = `Persistence check ${randomUUID()}`;
  await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
  try {
    await page.goto("/");
    await page.locator('[data-column="backlog"]').getByRole("button", { name: /Add card/ }).click();
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Details", { exact: true }).fill("First saved details");
    await page.getByRole("button", { name: "Create card", exact: true }).click();
    await expect(page.getByRole("article", { name: title, exact: true })).toBeVisible();
    await expect(page.getByText('Your board is saved.', { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: `Edit ${title}`, exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill(`${title} edited`);
    await page.getByLabel("Details", { exact: true }).fill("Persisted through FastAPI and SQLite");
    await page.getByLabel("Column", { exact: true }).selectOption("done");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator('[data-column="done"]').getByRole("article", { name: `${title} edited`, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByLabel("Username", { exact: true }).fill("user");
    await page.getByLabel("Password", { exact: true }).fill("password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("article", { name: `${title} edited`, exact: true })).toContainText("Persisted through FastAPI and SQLite");
    await page.getByRole("button", { name: `Delete ${title} edited`, exact: true }).click();
    await expect(page.getByRole("article", { name: `${title} edited`, exact: true })).toHaveCount(0);
    await expect(page.getByText('Your board is saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("progressbar", { name: "Project progress" })).toBeVisible();
    await expect(page.getByRole("article", { name: `${title} edited`, exact: true })).toHaveCount(0);
  } finally {
    await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
    const boards = await (await page.request.get('/api/boards')).json();
    const boardId = boards.find((board: { role: string }) => board.role === 'owner').id;
    const state = await (await page.request.get(`/api/boards/${boardId}`)).json() as BoardState;
    const operations = state.board.columns.flatMap(column => column.cards.filter(card => card.title.startsWith(title))
      .map(card => ({ type: 'delete_card', id: card.id, expected_version: card.version ?? 0 })));
    if (operations.length) expect((await page.request.post(`/api/boards/${boardId}/operations`, { data: { operations } })).ok()).toBe(true);
  }
});
