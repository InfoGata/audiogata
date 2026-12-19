import React from "react";
import { renderChatMarkdown } from "@/lib/chat/markdown";

/**
 * A model reply. Rendered as markdown since every provider answers in it; it
 * is re-parsed as the reply streams in, which is cheap at chat lengths.
 */
const ChatMarkdown: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  const html = React.useMemo(() => renderChatMarkdown(text), [text]);
  return (
    <div
      className={`chat-markdown ${className ?? ""}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

export default ChatMarkdown;
