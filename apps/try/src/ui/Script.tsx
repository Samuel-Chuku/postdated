import type { ReactNode } from "react";
import "./script.css";

export interface ScriptStep {
  id: string;
  title: string;
  state: "done" | "current" | "next";
  /** Done: the step's tx Id, or "refused ↗". */
  proof?: ReactNode;
  /** Current: who acts and what will happen, then the step's button and notices. */
  body?: ReactNode;
}

/** The try page's steps, read like a script. Replaces any dot or bar stepper. */
export function Script({ label, steps, foot }: { label: string; steps: ScriptStep[]; foot?: ReactNode }) {
  return (
    <nav className="pd-script" aria-label={label}>
      <ol className="pd-script__list">
        {steps.map((s, i) => (
          <li key={s.id} className={`pd-script__step pd-script__step--${s.state}`} aria-current={s.state === "current" ? "step" : undefined}>
            <span className="pd-script__n">{i + 1}</span>
            <div className="pd-script__content">
              <p className="pd-script__title">
                {s.title}
                {s.state === "done" && s.proof && <span className="pd-script__proof">{s.proof}</span>}
              </p>
              {s.state === "current" && s.body && <div className="pd-script__body">{s.body}</div>}
            </div>
          </li>
        ))}
      </ol>
      {foot && <div className="pd-script__foot">{foot}</div>}
    </nav>
  );
}
