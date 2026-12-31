import type { ReactNode } from "react";

type PageIntroProps = {
  eyebrow: string;
  title: ReactNode;
  description?: string;
  children?: ReactNode;
  visual?: ReactNode;
};

export function PageIntro({ eyebrow, title, description, children, visual }: PageIntroProps) {
  return (
    <header className={visual ? "page-heading page-heading-with-visual" : "page-heading"}>
      <div>
        <p className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{eyebrow}</p>
        <h1>{title}</h1>
        {description ? <p className="page-lead">{description}</p> : null}
        {children ? <div className="heading-links">{children}</div> : null}
      </div>
      {visual ? <div className="page-heading-visual" aria-hidden="true">{visual}</div> : null}
    </header>
  );
}
