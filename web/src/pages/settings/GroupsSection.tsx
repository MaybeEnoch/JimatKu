import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type TxGroup } from "../../api/client";
import { Button, EmptyState, ErrorBanner, Field, Modal, SkeletonList, useConfirm, useToast } from "../../components/ui";
import { useLoad } from "../../lib/appState";
import { formatRM } from "../../lib/format";
import { AddButton, errorText, Row, RowList } from "./shared";

/** Groups label transactions that belong together: a trip, an event, a project. */
export default function GroupsSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const groups = useLoad(() => api.groups(true), []);
  const [editing, setEditing] = useState<{ group: TxGroup | null; n: number } | null>(null);
  const list = groups.data?.groups ?? [];

  const remove = async (g: TxGroup) => {
    if (!(await confirm({ title: t("groups.deleteTitle"), body: t("groups.deleteBody", { name: g.name }), confirmLabel: t("money.delete"), danger: true }))) return;
    await api.deleteGroup(g.id);
    toast.success(t("groups.deleted"));
    groups.refresh();
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{t("groups.hint")}</p>
      {groups.error && <ErrorBanner message={groups.error} onRetry={groups.refresh} />}
      {groups.loading && !groups.data && <SkeletonList rows={3} />}
      {groups.data && list.length === 0 && <EmptyState title={t("groups.emptyTitle")} body={t("groups.emptyBody")} />}
      {list.length > 0 && (
        <RowList>
          {list.map((g) => (
            <Row
              key={g.id}
              onClick={() => setEditing({ group: g, n: Date.now() })}
              title={
                <>
                  {g.name}
                  {g.archived && <span className="chip ml-2 bg-stone-100 text-ink-faint">{t("groups.archived")}</span>}
                </>
              }
              sub={t("groups.summary", { count: g.count, amount: formatRM(g.expenseSen) })}
            />
          ))}
        </RowList>
      )}
      <AddButton label={t("groups.add")} onClick={() => setEditing({ group: null, n: Date.now() })} />
      {editing && <GroupModal key={editing.n} group={editing.group} onClose={() => setEditing(null)} onSaved={groups.refresh} onDelete={remove} />}
      {dialog}
    </div>
  );
}

function GroupModal({ group, onClose, onSaved, onDelete }: { group: TxGroup | null; onClose: () => void; onSaved: () => void; onDelete: (g: TxGroup) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(group?.name ?? "");
  const [note, setNote] = useState(group?.note ?? "");
  const [archived, setArchived] = useState(group?.archived ?? false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) return setError(t("groups.needName"));
    try {
      if (group) await api.updateGroup(group.id, { name: name.trim(), note: note.trim() || null, archived });
      else await api.createGroup({ name: name.trim(), note: note.trim() || null });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t(group ? "groups.edit" : "groups.add")}
      footer={
        <>
          {group && (
            <Button
              variant="danger"
              className="mr-auto"
              onClick={() => {
                onClose();
                onDelete(group);
              }}
            >
              {t("money.delete")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t("money.cancel")}
          </Button>
          <Button onClick={save}>{t("money.save")}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("groups.name")} htmlFor="grp-name">
          <input id="grp-name" className="input-base" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t("groups.namePlaceholder")} autoFocus />
        </Field>
        <Field label={t("money.account.note")} htmlFor="grp-note">
          <input id="grp-note" className="input-base" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {group && (
          <label className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            {t("groups.archiveIt")}
          </label>
        )}
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}
