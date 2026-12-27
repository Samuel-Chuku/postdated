// /proofs (S1, no drawer): every public claim, the command that checks it and its evidence, then the
// deployments. Both tables are generated: claims.json from proofs.json, the deployments from testnet.json.
import { useEffect } from "react";
import claims from "../generated/claims.json";
import sources from "../content/sources.json";
import { AppFrame } from "../app/AppFrame.tsx";
import { Id } from "../ui/Id.tsx";
import { ProofsTable, type Claim } from "../ui/ProofsTable.tsx";
import { useI18n } from "../i18n/index.tsx";
import { deployments } from "../lib/net.ts";
import "./proofs-page.css";

export function ProofsPage() {
  const { t } = useI18n();
  useEffect(() => {
    document.title = `${t("proofsPage.title")} · Postdated`;
  }, [t]);
  const rows: { name: string; id: string; tx?: string }[] = [
    ...Object.entries(deployments.contracts).map(([name, c]) => ({
      name: (c as { kind?: string }).kind === "mock" ? `${name} (${t("proofsPage.mock")})` : name,
      id: c.id,
      tx: c.deploy_tx,
    })),
    { name: t("proofsPage.usdc"), id: deployments.usdc.contract },
  ];
  return (
    <AppFrame page="proofs" wide>
      <header className="pd-proofspage__head">
        <h1 className="pd-proofspage__title">{t("proofsPage.title")}</h1>
        <p className="pd-proofspage__lede">{t("proofsPage.lede")}</p>
      </header>
      <ProofsTable
        claims={claims as Claim[]}
        fileHref={(f) => `${sources.repo}/blob/main/${f}`}
        labels={{
          claim: t("proofs.claim"),
          network: t("proofs.network"),
          evidence: t("proofs.evidence"),
          command: t("proofs.command"),
          pending: t("proofs.pending"),
          testnet: t("proofs.testnet"),
          tests: t("proofs.tests"),
          file: t("proofs.file"),
        }}
      />
      <section className="pd-proofspage__dep" aria-label={t("proofsPage.deployments")}>
        <h2 className="pd-proofspage__h">{t("proofsPage.deployments")}</h2>
        <p className="pd-proofspage__lede">{t("proofsPage.depLede", { s: deployments.day_seconds })}</p>
        <div className="pd-proofs">
          <table className="pd-proofs__table">
            <thead>
              <tr>
                <th scope="col">{t("proofsPage.contract")}</th>
                <th scope="col">{t("proofsPage.id")}</th>
                <th scope="col">{t("proofs.network")}</th>
                <th scope="col">{t("proofsPage.deployedIn")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="pd-proofs__claim" data-label={t("proofsPage.contract")}>
                    {r.name}
                  </td>
                  <td className="pd-proofs__ev" data-label={t("proofsPage.id")}>
                    <Id value={r.id} kind="contract" />
                  </td>
                  <td className="pd-proofs__net" data-label={t("proofs.network")}>
                    {t("proofs.testnet")}
                  </td>
                  <td className="pd-proofs__ev" data-label={t("proofsPage.deployedIn")}>
                    {r.tx ? <Id value={r.tx} kind="tx" copy={false} /> : <span className="pd-proofs__pending">{t("proofsPage.circle")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppFrame>
  );
}
