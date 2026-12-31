// Setting an agent up starts on its own computer, so the page hands over what to paste there: commands, or instructions
// for an assistant to follow.
import { useState } from "react";
import { Bot, Check, Terminal } from "lucide-react";
import { Button } from "../ui/Button.tsx";
import { useI18n } from "../i18n/index.tsx";
import { commands, instructions } from "./setup.ts";

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;
type For = "cli" | "agent";

export function Setup({ more }: { more: boolean }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<For | undefined>();
  /** The browser wouldn't copy: show the text instead. */
  const [shown, setShown] = useState<For | undefined>();
  const text = (f: For) => (f === "cli" ? commands(more) : instructions(more));
  const copy = async (f: For) => {
    try {
      await navigator.clipboard.writeText(text(f));
      setCopied(f);
      setShown(undefined);
    } catch {
      setCopied(undefined);
      setShown(f);
    }
  };
  const button = (f: For) => (
    <Button kind={f === "cli" ? "primary" : "outline"} onClick={() => void copy(f)}>
      <span className="pd-allow__pick">
        {copied === f ? <Check {...ICON} /> : f === "cli" ? <Terminal {...ICON} /> : <Bot {...ICON} />}
        {t(`allow.setup.${f}`)}
      </span>
    </Button>
  );
  return (
    <section className="pd-allow__setup" aria-label={t("allow.setup.title")}>
      <h2 className="pd-write__dtitle">{t("allow.setup.title")}</h2>
      <p>{t("allow.setup.text")}</p>
      <div className="pd-write__actions">
        {button("cli")}
        {button("agent")}
      </div>
      <p className="pd-allow__said" role="status">
        {t(copied ? `allow.setup.${copied}Copied` : shown ? "allow.setup.select" : "allow.setup.hint")}
      </p>
      {shown && <pre className="pd-allow__cmd" tabIndex={0}>{text(shown)}</pre>}
    </section>
  );
}
