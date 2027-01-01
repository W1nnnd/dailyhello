// Optional browser acceptance test. Run only against a freshly seeded ./rehearse.sh instance.
// No database access, resets, stored sessions or API mocks. All changes use the visible UI.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const base = "http://127.0.0.1:5175";
const seed = readFileSync(path.join(__dirname, "../services/core-api/app/seed/demo.py"), "utf8");
const password = seed.match(/^DEMO_PASSWORD = "([^"]+)"/m)[1];
const pin = seed.match(/^DEMO_PIN = "(\d+)"/m)[1];

const button = (p, name) => p.getByRole("button", { name, exact: true });
const text = (p, name) => p.getByText(name, { exact: true }).first();
const link = (p, name) => p.getByRole("link", { name, exact: true });
const row = (p, name) => p.locator("tbody tr").filter({ hasText: name }).first();
const tab = (p, name) => p.getByRole("tab", { name });

async function run(show = async () => {}, beforeClick = async () => {}) {
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ locale: "en-SG", timezoneId: "Asia/Singapore", viewport: { width: 1600, height: 900 } });
  context.setDefaultTimeout(12_000);
  const errors = [];
  context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  const click = async (locator) => {
    await locator.waitFor();
    await beforeClick(locator);
    await locator.click();
  };

  try {
    const demo = await context.newPage();
    await demo.goto(base + "/demo?lang=en");
    const roles = {};
    for (const role of ["staff", "senior", "family", "volunteer", "donor"]) {
      const newTab = context.waitForEvent("page");
      await demo.locator(`a[href*="cast=${role}"]`).click();
      const p = await newTab;
      await p.waitForURL(base + "/login?**");
      const secret = p.locator(role === "senior" ? "#pin" : "#password");
      assert.equal(await secret.inputValue(), "");
      await secret.fill(role === "senior" ? pin : password);
      await button(p, "Sign in").click();
      await p.waitForURL(base + "/" + role);
      roles[role] = p;
    }
    const { staff, senior, family, volunteer, donor } = roles;
    // Do not add orders, requests or duplicate visits to a used rehearsal.
    await button(senior, "I'm OK").waitFor();
    for (const who of ["Tan Ah Mei", "Lim Boon Huat"]) await text(row(staff, who), "Not yet").waitFor();
    await text(volunteer, "No tasks right now").waitFor();
    await show(demo, "DailyHello", "Who follows up when a senior misses a morning check-in?", 4);
    await show(staff, "Centre staff", "Two people have yet to check in. Rajan still has an open case from yesterday.", 4);
    await click(button(staff, "08:30"));
    await show(senior, "Senior", "Mdm Tan can check in with one tap.", 2);
    await click(button(senior, "I'm OK"));
    await senior.getByText(/You checked in at/).waitFor();
    const original = (await senior.getByText(/You checked in at/).innerText()).match(/\d\d:\d\d/)[0];
    await click(button(senior, "切换到中文"));
    await senior.getByText(/您已在/).waitFor();
    await show(senior, "Senior", "The same check-in appears in both languages.", 3);
    await click(button(senior, "Switch to English"));
    await click(text(senior, "Order lunch"));
    await senior.locator(".pick-row").first().waitFor();
    await show(senior, "Senior", "The directory lists nearby food centres that are open today.", 3);
    for (const title of ["Choose a food centre", "Choose a stall", "Choose your lunch"]) {
      await text(senior, title).waitFor();
      await click(senior.locator(".pick-row").first());
    }
    await button(senior, "Order this lunch").waitFor();
    await show(senior, "Senior", "Mdm Tan checks the price and the delivery window before ordering.", 3);
    await click(button(senior, "Order this lunch"));
    await senior.getByText(/Lunch ordered/).first().waitFor();
    await link(staff, "Tasks").click();
    const order = row(staff, "Tan Ah Mei");
    await order.locator("select").selectOption({ label: "Ahmad Ismail" });
    await show(staff, "Centre staff", "Priya assigns the lunch delivery to Ahmad.", 2);
    await click(button(order, "Assign"));
    await text(order, "Assigned").waitFor();
    await link(staff, "Today").click();
    await click(button(staff, "10:00"));
    await text(staff, "Family asked at 10:00").waitFor();
    await show(staff, "10:00", "Mr Lim has missed his check-in. The centre asks his daughter first.", 3);
    await click(link(staff, "Outbox"));
    await row(staff, "Lim Mei Ling").filter({ hasText: "10:00" }).waitFor();
    await show(staff, "Outbox", "The outbox records a simulated text. No message goes to a real phone.", 3);
    await family.getByText(/Can you reach them/).waitFor();
    await show(family, "Family", "Mei Ling can confirm contact or ask for help. This time she does not reply.", 4);
    await link(staff, "Today").click();
    await click(button(staff, "11:00"));
    await text(staff, "Centre alerted at 11:00").waitFor();
    await show(staff, "11:00", "An hour has passed since the first notice. Mr Lim moves to the top of the list.", 4);
    await link(staff, "Outbox").click();
    await click(button(staff, "My notices"));
    await row(staff, "Lim Boon Huat").filter({ hasText: "11:00" }).waitFor();
    await show(staff, "Centre staff", "The alert reaches Priya’s own in-app notices.", 3);
    await link(staff, "Today").click();
    await click(button(row(staff, "Lim Boon Huat"), "Follow up"));
    const send = staff.getByLabel("Send a visit", { exact: true });
    await send.selectOption({ label: "Ahmad Ismail" });
    await show(staff, "Centre staff", "Priya checks the case history and sends Ahmad to visit Mr Lim.", 4);
    await click(button(staff, "Send"));
    const finish = async (kind) => {
      const task = volunteer.locator(".task-card.task-" + kind);
      await task.waitFor();
      await task.scrollIntoViewIfNeeded();
      await show(volunteer, "Volunteer", kind === "visit" ? "Ahmad sees the visit instructions for his assigned task." : "At noon, Ahmad delivers lunch to Mdm Tan.", 3);
      await click(button(task, "Done"));
      await click(text(task, "Yes, I saw them and they were well"));
      await click(button(task, "Save"));
      await task.waitFor({ state: "detached" });
    };
    await finish("visit");
    await staff.getByText(/Case closed: a volunteer/).first().waitFor();
    await show(staff, "Centre staff", "One visit records a check-in and closes the linked case.", 4);
    await button(staff, "Done").click();
    await click(button(staff, "12:00"));
    await finish("meal");
    await text(row(staff, "Tan Ah Mei"), "Lunch delivered").waitFor();
    assert.ok((await row(staff, "Tan Ah Mei").innerText()).includes(original));
    assert.doesNotMatch(await volunteer.locator("main").innerText(), /Blk 118|Blk 120/);
    await link(staff, "Activity").click();
    await staff.getByRole("searchbox").fill("Lim Boon Huat");
    await staff.getByText(/Closed a case/).first().waitFor();
    await show(staff, "Activity", "The log links Mr Lim’s visit, check-in and closure to the same volunteer.", 4);
    await link(staff, "Stock").click();
    await tab(staff, /Requests/).click();
    await text(row(staff, "Milk powder"), "Waiting for stock").waitFor();
    await show(staff, "Stock", "Wong Siew Lan is waiting for one tin of milk powder.", 3);
    await tab(staff, /To receive/).click();
    await donor.locator("#pledge-item").selectOption({ label: "Milk powder (tin)" });
    await donor.locator("#pledge-qty").fill("2");
    const drop = await donor.locator("#pledge-drop").inputValue();
    const expiry = new Date(Date.parse(drop) + 60 * 86400000).toISOString().slice(0, 10);
    await donor.getByLabel("Expiry date", { exact: true }).fill(expiry);
    await show(donor, "Donor", "Grace pledges two tins, each with sixty days of shelf life.", 3);
    await click(button(donor, "Pledge these items"));
    await click(button(row(staff, "Milk powder"), "Receive"));
    assert.equal(await staff.getByLabel("How many arrived").inputValue(), "2");
    await show(staff, "Centre staff", "Priya confirms that both tins arrived.", 2);
    await click(button(staff, "Confirm"));
    await staff.getByText(/Received 2 × Milk powder/).waitFor();
    await tab(staff, /Requests/).click();
    await text(row(staff, "Milk powder"), "Set aside for delivery").waitFor();
    await show(staff, "Stock", "One tin is now set aside for Wong. Delivery is still pending.", 3);
    const donation = row(donor, "Milk powder");
    await text(donation, "Received").waitFor();
    const cells = await donation.locator("td .cell-value").allTextContents();
    assert.deepEqual(cells.slice(-4).map((n) => n.trim()), ["2", "1", "1", "0"]);
    assert.doesNotMatch(await donor.locator("main").innerText(), /Wong Siew Lan/);
    await donation.scrollIntoViewIfNeeded();
    await show(donor, "Donor", "Grace sees one tin allocated and one in stock. The recipient’s name stays private.", 4);
    await link(staff, "Today").click();
    await text(staff, "Open from an earlier day").first().waitFor();
    await show(staff, "Handover", "Mr Lim’s case is closed. Rajan’s earlier case and Mr Goh’s call remain visible.", 5);
    assert.deepEqual(errors, []);
    console.log("PASS · five roles, real directory, meal, escalation, visit, activity and stock");
  } finally {
    await browser.close();
  }
}

module.exports = run;
if (require.main === module) run().catch((e) => { console.error(e); process.exitCode = 1; });
