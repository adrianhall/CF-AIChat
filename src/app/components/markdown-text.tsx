import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function MarkdownText({ text }: { text: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        // Open links in new tabs
        a: ({ children, ...props }) => (
          <a target="_blank" rel="noopener noreferrer" {...props}>
            {children}
          </a>
        ),
        // Style code blocks
        pre: ({ children, ...props }) => (
          <pre
            className="overflow-x-auto rounded-lg bg-[#282a2c] p-3 text-sm text-[#e3e3e3] dark:bg-[#0d0d0e]"
            {...props}
          >
            {children}
          </pre>
        ),
        code: ({ children, className, ...props }) => {
          // Inline code (no className) vs block code (has language class)
          if (!className) {
            return (
              <code
                className="rounded bg-[#e8eaed] px-1.5 py-0.5 text-sm dark:bg-[#3c4043]"
                {...props}
              >
                {children}
              </code>
            );
          }
          return (
            <code className={className} {...props}>
              {children}
            </code>
          );
        },
      }}
    >
      {text}
    </Markdown>
  );
}
