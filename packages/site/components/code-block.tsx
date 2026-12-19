import { CopyButton } from "@/components/copy-button";

export function CodeBlock({ code, label = "Copy", title }: { code: string; label?: string; title?: string }) {
  return (
    <div className="code-block">
      <div className="code-toolbar">
        {title && <span>{title}</span>}
        <CopyButton text={code} label={label} />
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}
