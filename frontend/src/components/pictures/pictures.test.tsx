import { render, screen } from "@testing-library/react";

import { BrandMark } from "../Brand";
import { BlockSunrise, Bowl, Door, PageBand, ProvisionBag, Suitcase, Telephone } from ".";

const PICTURES = {
  "BlockSunrise in the morning": <BlockSunrise time="morning" className="sized" />,
  "BlockSunrise by day": <BlockSunrise time="day" className="sized" />,
  "BlockSunrise in the evening": <BlockSunrise time="evening" className="sized" />,
  Bowl: <Bowl className="sized" />,
  ProvisionBag: <ProvisionBag className="sized" />,
  Suitcase: <Suitcase className="sized" />,
  Door: <Door className="sized" />,
  Telephone: <Telephone className="sized" />,
};

test.each(Object.entries(PICTURES))("every picture is hidden from assistive technology: %s", (_name, picture) => {
  const { container } = render(picture);
  const svg = container.querySelector("svg")!;
  expect(svg).toHaveAttribute("aria-hidden", "true");
  expect(svg).toHaveAttribute("focusable", "false");
  expect(svg).toHaveClass("picture", "sized"); // sized by the page's own class, in rem
  expect(svg).not.toHaveAttribute("width"); // never by a pixel size of its own
  expect(svg).not.toHaveAttribute("tabindex");
  // No name, no text, no picture element of its own: nothing for a screen reader, nothing to translate.
  expect(container.querySelector("title, desc, text, image, a, [role], [aria-label]")).toBeNull();
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  expect(container.textContent).toBe("");
});

test("the brand mark is hidden from assistive technology at both of its sizes", () => {
  for (const size of [32, 64]) {
    const { container, unmount } = render(<BrandMark size={size} />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("focusable", "false");
    expect(svg).toHaveAttribute("width", String(size));
    expect(svg).toHaveAttribute("height", String(size));
    unmount();
  }
});

test("the scene draws the sun by morning and by day, and the moon with lit windows in the evening", () => {
  const drawn = (time: "morning" | "day" | "evening") => {
    const { container, unmount } = render(<BlockSunrise time={time} />);
    const svg = container.querySelector("svg")!;
    const found = {
      time: svg.getAttribute("data-time"),
      sun: svg.querySelectorAll("[data-part=sun]").length,
      moon: svg.querySelectorAll("[data-part=moon]").length,
      lights: svg.querySelectorAll("[data-part=light]").length,
    };
    unmount();
    return found;
  };
  expect(drawn("morning")).toEqual({ time: "morning", sun: 1, moon: 0, lights: 0 });
  expect(drawn("day")).toEqual({ time: "day", sun: 1, moon: 0, lights: 0 });
  const evening = drawn("evening");
  expect(evening).toMatchObject({ time: "evening", sun: 0, moon: 1 });
  expect(evening.lights).toBeGreaterThan(0);
});

test("the page band renders its title as the page's h1", () => {
  const { container } = render(
    <PageBand title="Order lunch" lead="Orders close at 10:30" tone="meal" picture={<Bowl />}>
      <a href="/senior">Back</a>
    </PageBand>,
  );
  const headings = screen.getAllByRole("heading");
  expect(headings).toHaveLength(1);
  expect(headings[0].tagName).toBe("H1");
  expect(headings[0]).toHaveTextContent("Order lunch");
  // The band is the page's header: its words in reading order, the picture after them and out of the way.
  const band = container.querySelector("header.page-band")!;
  expect(band).toHaveClass("page-band-meal");
  expect(band).toHaveTextContent(/^Order lunchOrders close at 10:30Back$/);
  expect(screen.getByText("Orders close at 10:30")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back" })).toBeInTheDocument();
  const picture = band.querySelector("svg.picture")!;
  expect(picture).toHaveAttribute("aria-hidden", "true");
  expect(headings[0].compareDocumentPosition(picture) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("a page band with a title alone has no empty lead, picture or extra", () => {
  const { container } = render(<PageBand title="My tasks" tone="visit" />);
  const band = container.querySelector("header.page-band")!;
  expect(band).toHaveClass("page-band-visit"); // the tone the page named
  expect(band.querySelectorAll("p, svg, .page-band-picture, .page-band-extra")).toHaveLength(0);
  expect(screen.getByRole("heading", { level: 1, name: "My tasks" })).toBeInTheDocument();
});

test("a page band has no tone of its own: every page names what it is about", () => {
  // @ts-expect-error `tone` is required, so a band never takes a service's tint (or the morning's) by accident
  const untoned = <PageBand title="My tasks" />;
  expect(untoned.props.tone).toBeUndefined();
});

/** Every colour a picture paints with: `none`, or a token from tokens.css. Never a colour of its own. */
test.each(Object.entries({ ...PICTURES, "BrandMark at 32": <BrandMark size={32} /> }))(
  "every fill and stroke in a picture is a token or none: %s",
  (_name, picture) => {
    const { container } = render(picture);
    const painted = Array.from(container.querySelectorAll("svg, svg *")).flatMap((el) =>
      ["fill", "stroke"].filter((a) => el.hasAttribute(a)).map((a) => `${el.tagName} ${a}=${el.getAttribute(a)}`),
    );
    expect(painted.length).toBeGreaterThan(0);
    expect(painted.filter((p) => !/=(none|var\(--[a-z0-9-]+\))$/.test(p))).toEqual([]);
  },
);

test("the telephone's keys sit on an even, square grid", () => {
  const { container } = render(<Telephone />);
  const keys = Array.from(container.querySelectorAll("circle"));
  const steps = (axis: "cx" | "cy") => {
    const at = [...new Set(keys.map((k) => Number(k.getAttribute(axis))))].sort((a, b) => a - b);
    return at.slice(1).map((v, i) => v - at[i]);
  };
  expect(keys).toHaveLength(9);
  expect(steps("cx")).toEqual([10, 10]);
  expect(steps("cy")).toEqual([10, 10]);
});
