import createDOMPurify from "dompurify";
import { Marked } from "marked";

const marked = new Marked({ gfm: true, breaks: true });

// Its own instance, so the hook below doesn't touch the sanitizer the rest of
// the app uses for plugin html.
const purify = createDOMPurify(window);
purify.addHook("afterSanitizeAttributes", (node) => {
  // Links in a reply point off-site (an artist's page, a source); leaving the
  // app for them would lose the conversation and stop playback.
  if (node.tagName === "A" && node.getAttribute("href")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

/** A model reply as sanitized html. Imports no AI SDK code. */
export const renderChatMarkdown = (text: string): string =>
  purify.sanitize(marked.parse(text, { async: false }), {
    // A model's reply is never meant to embed media or forms.
    FORBID_TAGS: ["img", "video", "audio", "iframe", "form", "input", "style"],
  });
