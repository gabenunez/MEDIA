import { CopyButton } from "@/components/copy-button";

export function CodeBlock({ code, label = "Copy" }: { code: string; label?: string }) {
  return (
    <div className="code-block">
      <pre><code>{code}</code></pre>
      <CopyButton text={code} label={label} />
    </div>
  );
}
