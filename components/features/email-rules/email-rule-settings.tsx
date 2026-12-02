"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@/lib/action-result";
import type { EmailClassificationRule, EmailRuleSetKey } from "@/lib/email/inbox/rules";
import { getMailRuleSetAction, saveMailImportRulesAction } from "@/app/actions/admin/mail-import";
import { EmailRuleEditor } from "./rule-editor";

export function EmailRuleSettings({ ruleSetKey }: { ruleSetKey: EmailRuleSetKey }) {
  const queryClient = useQueryClient();
  const queryKey = ["mail-classification-rules", ruleSetKey] as const;
  const query = useQuery({
    queryKey,
    queryFn: async () => unwrap(await getMailRuleSetAction(ruleSetKey)),
  });

  if (query.isPending) return <p className="text-sm text-muted-foreground">Carregando regras…</p>;
  if (query.isError) return <p className="text-sm text-destructive">Não foi possível carregar as regras. Atualize a página para tentar novamente.</p>;

  return (
    <EmailRuleEditor
      ruleSetKey={ruleSetKey}
      initialRules={query.data.rules as EmailClassificationRule[]}
      onSave={async (rules) => {
        const result = unwrap(await saveMailImportRulesAction({ key: ruleSetKey, rules }));
        queryClient.setQueryData(queryKey, result);
      }}
    />
  );
}
