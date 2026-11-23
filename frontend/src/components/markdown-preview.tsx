import type { ComponentPropsWithoutRef, ElementType } from "react";
import type { Components, ExtraProps } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * GitHub Issue 본문 미리보기용 Markdown 렌더러.
 *
 * 안전 장치:
 * - react-markdown은 본문의 HTML을 해석하지 않고 글자로 둔다(rehype-raw를 쓰지 않는다).
 *   `<script>`나 `<img onerror>`를 적어도 요소로 만들어지지 않는다.
 * - 링크 주소는 기본 urlTransform이 http(s)·mailto 등만 남기고 `javascript:` 같은 주소는 비운다.
 * - 링크는 새 탭으로 열고 opener를 넘기지 않는다.
 * - 이미지는 불러오지 않고 링크로만 보여 준다. 미리보기를 여는 것만으로 외부 주소에 요청이 가지 않게 한다.
 *
 * remark-gfm으로 GitHub 문법(체크리스트, 표, 취소선, 자동 링크)을 지원한다.
 * 체크리스트의 체크박스는 remark-gfm이 disabled로 만들어 미리보기에서 눌러도 본문이 바뀌지 않는다.
 * 색은 디자인 토큰만 쓴다(AGENTS.md 디자인 시스템).
 */

/** react-markdown이 넘기는 node(hast)는 DOM 속성이 아니므로 빼고 클래스만 덧붙인다. */
function styled<T extends ElementType>(Tag: T, baseClassName: string) {
  function Styled({ node, className, ...props }: ComponentPropsWithoutRef<T> & ExtraProps) {
    void node;
    const Element = Tag as ElementType;
    return <Element className={cn(baseClassName, className)} {...props} />;
  }
  return Styled;
}

const components: Components = {
  // 대화 상자 안의 미리보기라 제목 크기는 섹션·카드·본문 토큰 안에서 단계만 나눈다(docs/typography.md).
  h1: styled("h1", "mt-4 mb-2 text-heading-section font-semibold first:mt-0"),
  h2: styled("h2", "mt-4 mb-2 text-heading-card font-semibold first:mt-0"),
  h3: styled("h3", "mt-3 mb-1.5 text-body font-semibold first:mt-0"),
  h4: styled("h4", "mt-3 mb-1.5 text-body font-medium first:mt-0"),
  h5: styled("h5", "mt-3 mb-1.5 text-body font-medium first:mt-0"),
  h6: styled("h6", "mt-3 mb-1.5 text-caption font-medium text-muted-foreground first:mt-0"),
  p: styled("p", "my-2 first:mt-0 last:mb-0"),
  // 체크리스트(remark-gfm이 contains-task-list 클래스를 붙인다)는 글머리표를 뺀다.
  ul: styled("ul", "my-2 list-disc pl-5 [&.contains-task-list]:list-none [&.contains-task-list]:pl-1"),
  ol: styled("ol", "my-2 list-decimal pl-5"),
  li: styled("li", "my-0.5 [&>input]:mr-1.5 [&>input]:align-middle"),
  blockquote: styled("blockquote", "my-2 border-l-2 border-border pl-3 text-muted-foreground"),
  hr: styled("hr", "my-3 border-border"),
  pre: styled(
    "pre",
    "my-2 overflow-x-auto rounded-md border border-border bg-secondary p-3 font-mono text-xs [&>code]:bg-transparent [&>code]:p-0",
  ),
  code: styled("code", "rounded bg-secondary px-1 py-0.5 font-mono text-xs"),
  th: styled("th", "border border-border px-2 py-1 text-left font-medium"),
  td: styled("td", "border border-border px-2 py-1"),
  table: ({ node, className, ...props }) => {
    void node;
    return (
      <div className="my-2 overflow-x-auto">
        <table className={cn("border-collapse text-sm", className)} {...props} />
      </div>
    );
  },
  a: ({ node, className, ...props }) => {
    void node;
    return (
      <a
        {...props}
        className={cn("text-primary underline underline-offset-4", className)}
        target="_blank"
        rel="noopener noreferrer"
      />
    );
  },
  img: ({ src, alt }) => {
    const label = `이미지${alt ? `: ${alt}` : ""}`;
    return typeof src === "string" && src ? (
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline underline-offset-4"
      >
        [{label}]
      </a>
    ) : (
      <span className="text-muted-foreground">[{label}]</span>
    );
  },
};

export function MarkdownPreview({
  source,
  className,
  ...props
}: { source: string } & Omit<ComponentPropsWithoutRef<"div">, "children">) {
  return (
    <div {...props} className={cn("break-words", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
