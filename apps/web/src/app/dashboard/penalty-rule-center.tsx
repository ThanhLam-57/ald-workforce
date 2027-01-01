"use client";

import type {
  PenaltyItemDto,
  PenaltyRuleComparisonDto,
  PenaltyRuleSetDto,
  PenaltyRuleVersionDto,
} from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { IntegerInput } from "./integer-input";
import { displayDate, PageToolbar } from "./page-ui";

type EditablePenaltyItem = Omit<PenaltyItemDto, "id" | "reminderPolicy" | "metadata">;

type ApiPayload = Readonly<{
  data?: unknown;
  error?: Readonly<{ message?: unknown }>;
}>;

const statusLabels = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Đã lên lịch",
  ACTIVE: "Đang hiệu lực",
  RETIRED: "Đã kết thúc",
} as const;

function payloadError(payload: ApiPayload): string {
  return typeof payload.error?.message === "string"
    ? payload.error.message
    : "Không thể xử lý quy định phạt.";
}

function emptyItem(order: number): EditablePenaltyItem {
  return {
    code: "",
    name: "",
    description: "",
    defaultAmount: "0",
    isActive: true,
    displayColor: "#EF4444",
    displayOrder: order,
  };
}

export function PenaltyRuleCenter() {
  const [ruleSets, setRuleSets] = useState<readonly PenaltyRuleSetDto[]>([]);
  const [selectedDraftId, setSelectedDraftId] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<readonly EditablePenaltyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [comparison, setComparison] = useState<PenaltyRuleComparisonDto | null>(null);
  const selectedDraftIdRef = useRef("");

  const selectDraft = useCallback((version: PenaltyRuleVersionDto | undefined) => {
    if (!version) {
      selectedDraftIdRef.current = "";
      setSelectedDraftId("");
      setNotes("");
      setItems([]);
      return;
    }
    selectedDraftIdRef.current = version.id;
    setSelectedDraftId(version.id);
    setNotes(version.notes ?? "");
    setItems(
      version.items.map((item) => ({
        code: item.code,
        name: item.name,
        description: item.description,
        defaultAmount: item.defaultAmount,
        isActive: item.isActive,
        displayColor: item.displayColor,
        displayOrder: item.displayOrder,
      })),
    );
  }, []);

  const loadRules = useCallback(
    async (preferredDraftId?: string) => {
      setLoading(true);
      const response = await fetch("/api/rules/penalty", { cache: "no-store" });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) {
        setMessage(payloadError(payload));
        setLoading(false);
        return;
      }
      const next = payload.data as readonly PenaltyRuleSetDto[];
      setRuleSets(next);
      const drafts = next.flatMap((ruleSet) =>
        ruleSet.versions.filter((version) => version.status === "DRAFT"),
      );
      const selected =
        drafts.find((version) => version.id === preferredDraftId) ??
        drafts.find((version) => version.id === selectedDraftIdRef.current) ??
        drafts[0];
      selectDraft(selected);
      setLoading(false);
    },
    [selectDraft],
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => void loadRules(), 0);
    return () => window.clearTimeout(timeout);
  }, [loadRules]);

  async function postJson(path: string, body: Record<string, unknown>) {
    const response = await fetch(path, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as ApiPayload;
    if (!response.ok) throw new Error(payloadError(payload));
    return payload.data;
  }

  async function createRuleSet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const created = (await postJson("/api/rules/penalty", {
        name: String(form.get("name") ?? ""),
      })) as PenaltyRuleSetDto;
      setMessage("Đã tạo bộ quy định và bản nháp đầu tiên.");
      event.currentTarget.reset();
      await loadRules(created.versions[0]?.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể tạo quy định.");
    }
  }

  async function cloneVersion(ruleSetId: string, versionId: string) {
    try {
      const created = (await postJson("/api/rules/penalty/drafts", {
        ruleSetId,
        cloneFromVersionId: versionId,
        notes: null,
      })) as PenaltyRuleVersionDto;
      setMessage(`Đã tạo bản nháp ${created.versionNo}.`);
      await loadRules(created.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể tạo bản nháp.");
    }
  }

  async function saveDraft() {
    const draft = ruleSets
      .flatMap((ruleSet) => ruleSet.versions)
      .find((version) => version.id === selectedDraftId);
    if (!draft) return;
    try {
      const response = await fetch(`/api/rules/penalty/versions/${draft.id}`, {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notes: notes || null,
          items,
          rowVersion: draft.rowVersion,
        }),
      });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(payloadError(payload));
      setMessage("Đã lưu bản nháp.");
      await loadRules(draft.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể lưu bản nháp.");
    }
  }

  async function publishDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = ruleSets
      .flatMap((ruleSet) => ruleSet.versions)
      .find((version) => version.id === selectedDraftId);
    if (!draft) return;
    const form = new FormData(event.currentTarget);
    try {
      await postJson(`/api/rules/penalty/versions/${draft.id}/publish`, {
        effectiveFrom: String(form.get("effectiveFrom") ?? ""),
        effectiveTo: String(form.get("effectiveTo") ?? "") || null,
        rowVersion: draft.rowVersion,
      });
      setMessage(`Đã áp dụng bản ${draft.versionNo}.`);
      await loadRules();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể áp dụng.");
    }
  }

  async function retireVersion(event: FormEvent<HTMLFormElement>, version: PenaltyRuleVersionDto) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await postJson(`/api/rules/penalty/versions/${version.id}/retire`, {
        effectiveTo: String(form.get("effectiveTo") ?? ""),
        rowVersion: version.rowVersion,
      });
      setMessage(`Đã đặt ngày ngừng cho bản ${version.versionNo}.`);
      await loadRules();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể ngừng áp dụng.");
    }
  }

  async function compareVersions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fromVersionId = String(form.get("fromVersionId") ?? "");
    const toVersionId = String(form.get("toVersionId") ?? "");
    const response = await fetch(
      `/api/rules/penalty/compare?fromVersionId=${encodeURIComponent(fromVersionId)}&toVersionId=${encodeURIComponent(toVersionId)}`,
      { cache: "no-store" },
    );
    const payload = (await response.json()) as ApiPayload;
    if (!response.ok) {
      setMessage(payloadError(payload));
      return;
    }
    setComparison(payload.data as PenaltyRuleComparisonDto);
  }

  function updateItem<K extends keyof EditablePenaltyItem>(
    index: number,
    field: K,
    value: EditablePenaltyItem[K],
  ) {
    setItems((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? { ...item, [field]: value } : item)),
    );
  }

  const allVersions = ruleSets.flatMap((ruleSet) => ruleSet.versions);
  const selectedDraft = allVersions.find((version) => version.id === selectedDraftId);

  return (
    <section className="min-w-0">
      <PageToolbar title="Quy định phạt nâng cao" />
      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
        Bản đã áp dụng không sửa trực tiếp. Muốn thay đổi, hãy tạo bản nháp, sửa rồi áp dụng.
      </p>
      {message ? (
        <p aria-live="polite" className="mt-3 text-sm text-slate-700">
          {message}
        </p>
      ) : null}

      {loading ? (
        <p className="mt-6 rounded-lg bg-slate-50 p-4">Đang tải quy định phạt…</p>
      ) : ruleSets.length === 0 ? (
        <p className="mt-6 rounded-lg bg-slate-50 p-4 text-slate-500">Chưa có quy định phạt.</p>
      ) : (
        <div className="mt-5 grid gap-x-10 gap-y-7 xl:grid-cols-[1fr_1.4fr]">
          <div className="space-y-4">
            {ruleSets.map((ruleSet) => (
              <div className="border-t-2 border-brand-700 pt-3" key={ruleSet.id}>
                <h3 className="text-lg font-semibold">{ruleSet.name}</h3>
                <div className="mt-2">
                  {ruleSet.versions.map((version) => (
                    <div className="border-b border-slate-200 py-2.5 text-sm" key={version.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong>Bản {version.versionNo}</strong>,{" "}
                          {statusLabels[version.effectiveStatus].toLowerCase()}
                        </span>
                        <span className="text-xs text-slate-500">
                          {version.effectiveFrom
                            ? `từ ${displayDate(version.effectiveFrom)}${version.effectiveTo ? ` đến trước ${displayDate(version.effectiveTo)}` : ""}`
                            : "chưa áp dụng"}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-3">
                        {version.status === "DRAFT" ? (
                          <button
                            className="text-brand-700 underline"
                            onClick={() => selectDraft(version)}
                            type="button"
                          >
                            Sửa bản nháp
                          </button>
                        ) : (
                          <button
                            className="text-brand-700 underline"
                            onClick={() => void cloneVersion(ruleSet.id, version.id)}
                            type="button"
                          >
                            Tạo bản nháp từ bản này
                          </button>
                        )}
                      </div>
                      {version.status === "ACTIVE" || version.status === "SCHEDULED" ? (
                        <form
                          className="mt-2 flex gap-2"
                          onSubmit={(event) => void retireVersion(event, version)}
                        >
                          <input
                            aria-label={`Ngày ngừng áp dụng bản ${version.versionNo}`}
                            name="effectiveTo"
                            required
                            type="date"
                          />
                          <button className="text-rose-700 underline" type="submit">
                            Ngừng áp dụng
                          </button>
                        </form>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {allVersions.length >= 2 ? (
              <form
                className="border-t-2 border-brand-700 pt-3"
                onSubmit={(event) => void compareVersions(event)}
              >
                <h3 className="text-lg font-semibold">So sánh hai bản</h3>
                <div className="mt-3 grid gap-2">
                  <select name="fromVersionId" required>
                    {allVersions.map((version) => (
                      <option key={version.id} value={version.id}>
                        Từ bản {version.versionNo}
                      </option>
                    ))}
                  </select>
                  <select name="toVersionId" required>
                    {allVersions
                      .slice()
                      .reverse()
                      .map((version) => (
                        <option key={version.id} value={version.id}>
                          Đến bản {version.versionNo}
                        </option>
                      ))}
                  </select>
                  <Button type="submit" variant="secondary">
                    So sánh
                  </Button>
                </div>
                {comparison ? (
                  <div className="mt-3 text-sm">
                    <p>Thêm: {comparison.addedCodes.join(", ") || "—"}</p>
                    <p>Bỏ: {comparison.removedCodes.join(", ") || "—"}</p>
                    <p>Đổi: {comparison.changedCodes.join(", ") || "—"}</p>
                  </div>
                ) : null}
              </form>
            ) : null}
          </div>

          <div className="border-t-2 border-brand-700 pt-3">
            <h3 className="text-lg font-semibold">
              {selectedDraft ? `Bản nháp ${selectedDraft.versionNo}` : "Chọn một bản nháp để sửa"}
            </h3>
            {selectedDraft ? (
              <>
                <label className="mt-3 grid gap-1 text-sm">
                  Ghi chú
                  <textarea
                    onChange={(event) => setNotes(event.target.value)}
                    rows={2}
                    value={notes}
                  />
                </label>
                <div className="mt-4 space-y-3">
                  {items.map((item, index) => (
                    <div
                      className="grid gap-3 border-b border-slate-200 pb-4 md:grid-cols-2"
                      key={`${index}-${item.code}`}
                    >
                      <input
                        aria-label={`Mã lỗi ${index + 1}`}
                        onChange={(event) => updateItem(index, "code", event.target.value)}
                        placeholder="Mã lỗi"
                        value={item.code}
                      />
                      <input
                        aria-label={`Tên lỗi ${index + 1}`}
                        onChange={(event) => updateItem(index, "name", event.target.value)}
                        placeholder="Tên lỗi"
                        value={item.name}
                      />
                      <textarea
                        aria-label={`Mô tả lỗi ${index + 1}`}
                        className="md:col-span-2"
                        onChange={(event) => updateItem(index, "description", event.target.value)}
                        placeholder="Mô tả mặc định"
                        value={item.description}
                      />
                      <IntegerInput
                        aria-label={`Mức phạt ${index + 1}`}
                        onValueChange={(next) => updateItem(index, "defaultAmount", next)}
                        placeholder="Mức phạt (đ)"
                        value={item.defaultAmount}
                      />
                      <input
                        aria-label={`Màu lỗi ${index + 1}`}
                        onChange={(event) => updateItem(index, "displayColor", event.target.value)}
                        type="color"
                        value={item.displayColor}
                      />
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          checked={item.isActive}
                          onChange={(event) => updateItem(index, "isActive", event.target.checked)}
                          type="checkbox"
                        />
                        Đang dùng
                      </label>
                      <button
                        className="text-left text-sm text-rose-700 underline"
                        onClick={() =>
                          setItems((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index),
                          )
                        }
                        type="button"
                      >
                        Xóa loại lỗi
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  <Button
                    onClick={() => setItems((current) => [...current, emptyItem(current.length)])}
                    type="button"
                    variant="secondary"
                  >
                    Thêm loại lỗi
                  </Button>
                  <Button onClick={() => void saveDraft()} type="button">
                    Lưu bản nháp
                  </Button>
                </div>
                <form
                  className="mt-6 grid gap-3 border-t border-slate-200 pt-4 md:grid-cols-2"
                  onSubmit={(event) => void publishDraft(event)}
                >
                  <label className="grid gap-1 text-sm">
                    Áp dụng từ ngày
                    <input name="effectiveFrom" required type="date" />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Đến trước ngày (trống là không giới hạn)
                    <input name="effectiveTo" type="date" />
                  </label>
                  <Button className="md:col-span-2" disabled={items.length === 0} type="submit">
                    Áp dụng bản này
                  </Button>
                </form>
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-500">
                Bấm “Tạo bản nháp từ bản này” ở danh sách bên cạnh.
              </p>
            )}
          </div>
        </div>
      )}
      <details className="mt-8 border-t border-slate-200 pt-3">
        <summary className="cursor-pointer py-1 font-semibold">Tạo bộ quy định phạt mới</summary>
        <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={createRuleSet}>
          <label className="grid min-w-64 gap-1 text-sm">
            Tên bộ quy định
            <input name="name" required />
          </label>
          <Button type="submit" variant="secondary">
            Tạo
          </Button>
        </form>
      </details>
    </section>
  );
}
