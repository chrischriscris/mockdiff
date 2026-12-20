// A compact outline of what's on a page (headings, controls, labelled regions, short text),
// each with its box, to help pick selectors for marks.
export async function outline(page) {
  return page.evaluate(() => {
    const rows = [];
    const seen = new Set();
    const roleOf = (el) =>
      el.getAttribute("role") ??
      ({ BUTTON: "button", A: "link", INPUT: el.type === "checkbox" ? "checkbox" : "textbox", SELECT: "combobox", TEXTAREA: "textbox", H1: "heading", H2: "heading", H3: "heading", H4: "heading", NAV: "navigation", MAIN: "main", HEADER: "banner", ASIDE: "complementary", TABLE: "table" })[el.tagName] ??
      null;
    const nameOf = (el) =>
      (el.getAttribute("aria-label") || (el.labels?.[0]?.textContent ?? "") || el.getAttribute("placeholder") || el.value || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const role = roleOf(el);
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
      if (!role && !own) continue;
      const name = role ? nameOf(el) : own.slice(0, 80);
      const key = `${role}|${name}|${Math.round(r.x)}|${Math.round(r.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const selector = role && name && !["navigation", "main", "banner", "table"].includes(role)
        ? `role=${role}[name="${name.replace(/"/g, '\\"')}"]`
        : `text="${own.slice(0, 60).replace(/"/g, '\\"')}"`;
      rows.push({ selector, tag: el.tagName.toLowerCase(), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] });
    }
    return rows;
  });
}
