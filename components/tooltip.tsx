import { ReactNode } from "react";

export function Tooltip({ children, content }: { children: ReactNode; content: string }) {
  return (
    <span className="tooltip-container">
      {children}
      <span className="tooltip-text">{content}</span>
    </span>
  );
}
