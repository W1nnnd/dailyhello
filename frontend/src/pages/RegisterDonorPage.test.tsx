import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import App from "../App";
import { mockApi, reply, requestsTo } from "../test/mockApi";

const CENTRES = [
  { id: 1, name: "Demo Active Ageing Centre" },
  { id: 2, name: "Kampung Admiralty AAC" },
];
const DONOR = { id: 21, name: "Grace Ong", role: "donor", centre_id: 2 };
const GRACE_EMAIL = "grace@example.com"; // the seed's reserved domain (spec §11), taste-skill-ignore

function renderRegister() {
  window.history.pushState({}, "", "/register");
  render(<App />);
}

async function fillAndSubmit() {
  await userEvent.type(screen.getByLabelText("Your name"), "Grace Ong");
  await userEvent.type(screen.getByLabelText("Email"), GRACE_EMAIL);
  await userEvent.type(screen.getByLabelText("Password"), "give-rice-2026");
  await screen.findByRole("option", { name: "Kampung Admiralty AAC" }); // the centres have loaded
  await userEvent.selectOptions(screen.getByLabelText("Centre"), "Kampung Admiralty AAC");
  await userEvent.click(screen.getByRole("button", { name: "Create donor account" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test("a new donor registers, is signed in with the same details and lands on /donor", async () => {
  const fetchMock = mockApi({
    "GET /api/centres": CENTRES,
    "POST /api/auth/register-donor": reply(201, DONOR),
    "POST /api/auth/login": { access_token: "tok", token_type: "bearer", user: DONOR },
  });
  renderRegister();
  await fillAndSubmit();

  expect(await screen.findByRole("heading", { name: "My donations" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/donor");
  expect(requestsTo(fetchMock, "POST /api/auth/register-donor")).toEqual([
    { name: "Grace Ong", email: GRACE_EMAIL, password: "give-rice-2026", centre_id: 2 },
  ]);
  expect(requestsTo(fetchMock, "POST /api/auth/login")).toEqual([{ email: GRACE_EMAIL, password: "give-rice-2026" }]);
});

test("an email already in use is reported and the donor stays on the form", async () => {
  mockApi({
    "GET /api/centres": CENTRES,
    "POST /api/auth/register-donor": reply(409, { error: "email_taken", message: "An account with this email already exists" }),
  });
  renderRegister();
  await fillAndSubmit();
  expect(await screen.findByRole("alert")).toHaveTextContent("An account with this email already exists");
  expect(window.location.pathname).toBe("/register");
});
