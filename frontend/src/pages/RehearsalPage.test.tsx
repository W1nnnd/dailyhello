import { act, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";

import { postJson, REHEARSAL_CHANGE, TOKEN_KEY } from "../api/client";
import { renderAt, signedInAs } from "../test/app";
import { mockApi, reply } from "../test/mockApi";
import { testUser } from "../test/users";

// setupTests imports the default app before each file. Re-evaluate it with the opt-in flag enabled.
vi.hoisted(() => {
  vi.resetModules();
  vi.stubEnv("VITE_REHEARSAL", "true");
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});
afterAll(() => vi.unstubAllEnvs());

test("the five role links open isolated sign-ins with no credentials or sessions in their URLs", async () => {
  const { unmount } = renderAt("/demo");
  const links = await screen.findAllByRole("link", { name: /in a new tab/ });
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/login?cast=staff", "/login?cast=senior&mode=senior", "/login?cast=family", "/login?cast=volunteer", "/login?cast=donor",
  ]);
  for (const link of links) {
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener");
  }
  unmount();
  const senior = renderAt("/login?cast=senior&mode=senior");
  expect(await screen.findByLabelText("Phone number")).toHaveValue("80000001");
  expect(screen.getByLabelText("PIN")).toHaveValue("");
  senior.unmount();
  renderAt("/login?cast=family");
  expect(await screen.findByLabelText("Email")).toHaveValue("meiling@example.com");
  expect(screen.getByLabelText("Password")).toHaveValue("");
  expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
});

test("only successful business writes signal the other tabs and the signal carries only a timestamp", async () => {
  mockApi({
    "POST /api/auth/login": {},
    "POST /api/failed": reply(409, { message: "Conflict" }),
    "POST /api/me/checkin": {},
  });
  await postJson("/api/auth/login", {});
  await expect(postJson("/api/failed", {})).rejects.toThrow();
  expect(localStorage.getItem(REHEARSAL_CHANGE)).toBeNull();
  await postJson("/api/me/checkin", { mood: "good" });
  expect(localStorage.getItem(REHEARSAL_CHANGE)).toMatch(/^\d+$/);
});

test("a rehearsal update in another tab asks the server for this volunteer's own tasks again", async () => {
  let reads = 0;
  signedInAs(testUser({ id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1 }), {
    "GET /api/me/tasks": () => { reads++; return []; },
    "GET /api/me/messages": [],
  });
  renderAt("/volunteer");
  await screen.findByText("No tasks right now");
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "dh_lang" })); });
  expect(reads).toBe(1);
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: REHEARSAL_CHANGE })); });
  await waitFor(() => expect(reads).toBe(2));
});
