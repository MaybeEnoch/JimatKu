import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, type Category } from "../../api/client";
import { Button, ErrorBanner, Field, Modal, SkeletonList, useToast } from "../../components/ui";
import { useLoad } from "../../lib/appState";
import { categoryLabel } from "../../lib/ledger";
import { AddButton, errorText, Row, RowList } from "./shared";

/** Your spending and income labels. Built-in ones can be hidden; your own can be renamed or deleted. */
export default function CategoriesSection() {
  const { t } = useTranslation();
  const data = useLoad(() => api.categories(true), []);
  const [editing, setEditing] = useState<{ category: Category | null; kind: "expense" | "income"; n: number } | null>(null);
  const all = data.data?.categories ?? [];

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft">{t("categoriesPage.hint")}</p>
      {data.error && <ErrorBanner message={data.error} onRetry={data.refresh} />}
      {data.loading && !data.data && <SkeletonList rows={4} />}
      {(["expense", "income"] as const).map((kind) => (
        <section key={kind}>
          <h3 className="mb-2 px-1 text-xs font-bold uppercase tracking-widest text-ink-faint">{t(`categoriesPage.${kind}`)}</h3>
          <RowList>
            {all
              .filter((c) => c.kind === kind)
              .map((c) => (
                <Row
                  key={c.id}
                  onClick={() => setEditing({ category: c, kind, n: Date.now() })}
                  title={
                    <>
                      {categoryLabel(t, c.key, all)}
                      {c.archived && <span className="chip ml-2 bg-stone-100 text-ink-faint">{t("categoriesPage.hidden")}</span>}
                    </>
                  }
                  sub={c.builtin ? t("categoriesPage.builtin") : t("categoriesPage.custom")}
                  trailing={<span className="text-xs tabular-nums text-ink-faint">{t("categoriesPage.used", { count: c.usedCount })}</span>}
                />
              ))}
          </RowList>
          <div className="mt-3">
            <AddButton label={t(`categoriesPage.add_${kind}`)} onClick={() => setEditing({ category: null, kind, n: Date.now() })} />
          </div>
        </section>
      ))}
      {editing && <CategoryModal key={editing.n} category={editing.category} kind={editing.kind} onClose={() => setEditing(null)} onSaved={data.refresh} />}
    </div>
  );
}

function CategoryModal({ category, kind, onClose, onSaved }: { category: Category | null; kind: "expense" | "income"; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState(category && !category.builtin ? category.name : "");
  const [error, setError] = useState<string | null>(null);
  const builtin = category?.builtin ?? false;

  const run = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast.success(message);
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError && e.code === "category_in_use" ? t("categoriesPage.inUse") : errorText(e));
    }
  };

  const save = () => {
    if (!builtin && !name.trim()) return setError(t("categoriesPage.needName"));
    return category ? run(() => api.updateCategory(category.id, builtin ? {} : { name: name.trim() }), t("money.tx.saved")) : run(() => api.createCategory({ name: name.trim(), kind }), t("money.tx.added"));
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={category ? categoryLabel(t, category.key, [category]) : t(`categoriesPage.add_${kind}`)}
      footer={
        <>
          {category && !builtin && (
            <Button variant="danger" className="mr-auto" onClick={() => run(() => api.deleteCategory(category.id), t("money.tx.deleted"))}>
              {t("money.delete")}
            </Button>
          )}
          {category && (
            <Button variant="secondary" onClick={() => run(() => api.updateCategory(category.id, { archived: !category.archived }), t("money.tx.saved"))}>
              {t(category.archived ? "categoriesPage.show" : "categoriesPage.hide")}
            </Button>
          )}
          {!builtin && <Button onClick={save}>{t("money.save")}</Button>}
        </>
      }
    >
      <div className="space-y-4">
        {builtin ? (
          <p className="text-sm text-ink-soft">{t("categoriesPage.builtinNote")}</p>
        ) : (
          <Field label={t("money.account.name")} htmlFor="cat-name">
            <input id="cat-name" className="input-base" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t("categoriesPage.namePlaceholder")} autoFocus />
          </Field>
        )}
        {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}
