import { describe, expect, it } from "vitest";
import { renderChatMarkdown } from "@/lib/chat/markdown";

describe("renderChatMarkdown", () => {
  it("renders the markdown models reply in", () => {
    const html = renderChatMarkdown(
      "1. **The Notorious B.I.G.** – *Juicy*\n2. `Nas` – N.Y. State of Mind"
    );
    expect(html).toContain("<ol>");
    expect(html).toContain("<strong>The Notorious B.I.G.</strong>");
    expect(html).toContain("<em>Juicy</em>");
    expect(html).toContain("<code>Nas</code>");
  });

  it("opens links in a new tab so the conversation and playback survive", () => {
    const html = renderChatMarkdown("[Discogs](https://www.discogs.com/)");
    const link = new DOMParser()
      .parseFromString(html, "text/html")
      .querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://www.discogs.com/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("strips anything active a reply could carry", () => {
    // Replies can quote text from web pages the model searched.
    const html = renderChatMarkdown(
      '<script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">x</a>\n\n[y](javascript:alert(4))'
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("onerror");
    const hrefs = Array.from(
      new DOMParser().parseFromString(html, "text/html").querySelectorAll("a")
    ).map((a) => a.getAttribute("href"));
    expect(hrefs.some((href) => href?.startsWith("javascript:"))).toBe(false);
  });
});
