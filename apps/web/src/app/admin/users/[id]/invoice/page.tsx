'use client';
import {
  useParams,
  useRouter,
  usePathname,
  useSearchParams,
} from 'next/navigation';
import useSWR from 'swr';
import {
  adminApiFetch,
  api,
  AdditionalSku,
  getAdditionalLabel,
  getAdditionalOptions,
  getApprovalOption,
  getRetouchOption,
  getItemPrice,
  getItemSku,
  Material,
  labelOf,
  holePatternLabels,
  getHolePrice,
  formatMinor,
} from '@utils';
import { CustomerOrder } from '@types';
import { Fragment, Suspense, useMemo, useState } from 'react';
import { UserOrdersFilterBar } from '../../../../../components/user-orders-filter-bar';

function getOrderPrice(order: CustomerOrder): number | undefined {
  return getItemPrice(order.items);
}

function getOrderSku(order: CustomerOrder): string | undefined {
  return getItemSku(order.items);
}

const APPROVAL_SKU = getApprovalOption()?.skuCode;
const RETOUCH_SKU_KERAMOGRANIT = getRetouchOption(
  'WHITE_CERAMIC_GRANITE',
)?.skuCode;
const RETOUCH_SKU_GLASS = getRetouchOption('GLASS')?.skuCode;
const RETOUCH_SKU_ENGRAVING = getRetouchOption('ENGRAVING')?.skuCode;
const RETOUCH_SKU_CERMET = getRetouchOption('CERMET')?.skuCode;

const holePatternLabel = labelOf<string>(holePatternLabels);

function InvoicePageInner() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const ordersPage = Math.max(1, Number(sp.get('page') || '1'));
  const ordersPageSize = Math.max(1, Number(sp.get('pageSize') || '10'));

  const { data } = useSWR(`/api/admin/users/${id}`, (u) =>
    adminApiFetch(u).then((r) => r.json()),
  );

  const ordersKey = useMemo(() => {
    const params = new URLSearchParams();
    [
      'status',
      'q',
      'dateFrom',
      'dateTo',
      'includedInInvoice',
      'invoiceStatus',
    ].forEach((k) => {
      const v = sp.get(k);
      if (v) params.set(k, v);
    });
    params.set('page', String(ordersPage));
    params.set('pageSize', String(ordersPageSize));
    return `/api/admin/users/${id}/orders?${params.toString()}`;
  }, [id, sp, ordersPage, ordersPageSize]);

  const { data: ordersData, mutate: mutateOrders } = useSWR(ordersKey, (u) =>
    adminApiFetch(u).then((r) => r.json()),
  );

  const fetchAssortmentPrice = (u: string) => api<{ price?: number }>(u);

  const { data: approvalAssortment } = useSWR(
    APPROVAL_SKU ? `/moy-sklad/sku/${APPROVAL_SKU}` : null,
    fetchAssortmentPrice,
  );
  const { data: retouchKeramogranitAssortment } = useSWR(
    RETOUCH_SKU_KERAMOGRANIT
      ? `/moy-sklad/sku/${RETOUCH_SKU_KERAMOGRANIT}`
      : null,
    fetchAssortmentPrice,
  );
  const { data: retouchGlassAssortment } = useSWR(
    RETOUCH_SKU_GLASS ? `/moy-sklad/sku/${RETOUCH_SKU_GLASS}` : null,
    fetchAssortmentPrice,
  );
  const { data: retouchEngravingAssortment } = useSWR(
    RETOUCH_SKU_ENGRAVING ? `/moy-sklad/sku/${RETOUCH_SKU_ENGRAVING}` : null,
    fetchAssortmentPrice,
  );
  const { data: retouchCermetAssortment } = useSWR(
    RETOUCH_SKU_CERMET ? `/moy-sklad/sku/${RETOUCH_SKU_CERMET}` : null,
    fetchAssortmentPrice,
  );

  const retouchAssortmentByMaterial: Partial<
    Record<Material, { price?: number } | undefined>
  > = {
    WHITE_CERAMIC_GRANITE: retouchKeramogranitAssortment,
    BLACK_CERAMIC_GRANITE: retouchKeramogranitAssortment,
    GROWTH_PHOTOCERAMICS: retouchKeramogranitAssortment,
    GLASS: retouchGlassAssortment,
    ENGRAVING: retouchEngravingAssortment,
    CERMET: retouchCermetAssortment,
  };

  const [extraByOrderId, setExtraByOrderId] = useState<
    Record<string, Record<AdditionalSku, number>>
  >({});
  const [selectValueByOrderId, setSelectValueByOrderId] = useState<
    Record<string, AdditionalSku | ''>
  >({});
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [positions, setPositions] = useState<
    { orderId: string; orderNumber: string; sku: string; priceMinor: number }[]
  >([]);
  const [ordersIds, setOrdersIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null);

  const user = data?.user;
  const orders: CustomerOrder[] = ordersData?.items ?? [];
  const counterpartyId =
    user?.kontragentId ?? user?.moyskladCounterpartyId ?? null;

  const activeInvoiceMeta = useMemo(() => {
    if (!activeInvoiceId) return null;
    const hit = orders.find((o) => o.invoiceId === activeInvoiceId);
    return hit?.invoice
      ? {
          id: activeInvoiceId,
          name: hit.invoice.name ?? hit.invoiceName ?? activeInvoiceId,
          status: hit.invoice.status,
          totalMinor: hit.invoice.totalMinor,
          paidMinor: hit.invoice.paidMinor,
        }
      : {
          id: activeInvoiceId,
          name: hit?.invoiceName ?? activeInvoiceId,
          status: 'UNPAID' as const,
          totalMinor: 0,
          paidMinor: 0,
        };
  }, [activeInvoiceId, orders]);

  const selectedFreeOrderIds = useMemo(
    () =>
      ordersIds.filter((id) => {
        const o = orders.find((x) => x.id === id);
        return o && !o.includedInInvoice;
      }),
    [ordersIds, orders],
  );

  const selectedInvoiceOrderIds = useMemo(
    () =>
      ordersIds.filter((id) => {
        const o = orders.find((x) => x.id === id);
        return (
          !!o?.includedInInvoice &&
          !!activeInvoiceId &&
          o.invoiceId === activeInvoiceId
        );
      }),
    [ordersIds, orders, activeInvoiceId],
  );

  function clearSelection() {
    setSelected({});
    setPositions([]);
    setOrdersIds([]);
    setExtraByOrderId({});
    setSelectValueByOrderId({});
  }

  function goToPage(page: number) {
    const params = new URLSearchParams(sp.toString());
    params.set('page', String(page));
    router.push(`${pathname}?${params.toString()}`);
  }

  function changePageSize(size: number) {
    const params = new URLSearchParams(sp.toString());
    params.set('pageSize', String(size));
    params.set('page', '1');
    router.push(`${pathname}?${params.toString()}`);
  }

  const toggleOrder = (order: CustomerOrder, checked: boolean) => {
    const orderId = order.id;
    const onActiveInvoice =
      !!activeInvoiceId && order.invoiceId === activeInvoiceId;

    if (order.includedInInvoice && !onActiveInvoice) {
      return;
    }

    if (onActiveInvoice) {
      setSelected((s) => ({ ...s, [orderId]: checked }));
      setOrdersIds((prev) =>
        checked
          ? prev.includes(orderId)
            ? prev
            : [...prev, orderId]
          : prev.filter((x) => x !== orderId),
      );
      return;
    }

    const sku = getOrderSku(order);
    const price = getOrderPrice(order);
    if (!sku || price == null) {
      if (checked) alert('Не удалось определить цену заказа');
      return;
    }
    setSelected((s) => ({ ...s, [orderId]: checked }));
    if (checked) {
      setPositions((prev) => [
        ...prev,
        {
          orderId,
          orderNumber: order.orderNumber ?? orderId,
          sku,
          priceMinor: price,
        },
      ]);
      setOrdersIds((prev) => [...prev, orderId]);
    } else {
      setPositions((prev) => prev.filter((p) => p.orderId !== orderId));
      setOrdersIds((prev) => prev.filter((x) => x !== orderId));
      setExtraByOrderId((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    }
  };

  function addExtra(orderId: string) {
    const sku = selectValueByOrderId[orderId];
    if (!sku) return;
    setExtraByOrderId((prev) => {
      const cur = prev[orderId] ?? {};
      return { ...prev, [orderId]: { ...cur, [sku]: (cur[sku] ?? 0) + 1 } };
    });
    setSelectValueByOrderId((prev) => ({ ...prev, [orderId]: '' }));
  }

  function removeExtra(orderId: string, sku: AdditionalSku) {
    setExtraByOrderId((prev) => {
      const cur = prev[orderId] ?? {};
      const qty = cur[sku] ?? 0;
      if (qty <= 1) {
        const { [sku]: _, ...rest } = cur;
        const out = { ...prev, [orderId]: rest };
        if (Object.keys(rest).length === 0) delete out[orderId];
        return out;
      }
      return { ...prev, [orderId]: { ...cur, [sku]: qty - 1 } };
    });
  }

  const orderNumberById = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of orders) m.set(o.id, (o as any).orderNumber ?? o.id);
    return m;
  }, [orders]);

  const extraPositions = useMemo(() => {
    return ordersIds.flatMap((orderId) => {
      const extras = extraByOrderId[orderId] ?? {};
      const orderNumber = orderNumberById.get(orderId) ?? orderId;
      return Object.entries(extras).map(([sku, qty]) => ({
        sku,
        qty,
        orderId,
        orderNumber,
      }));
    });
  }, [ordersIds, extraByOrderId, orderNumberById]);

  async function getDownloadUrl(orderId: string) {
    const templateId = 'dae3ba0e-2d11-11ed-a261-0242ac120002';
    try {
      const res = await api<{ url: string }>(
        `/moy-sklad/orders/${orderId}/invoice-publication-url?templateId=${templateId}`,
        { method: 'GET', cache: 'no-store' },
      );
      if (!res?.url) {
        alert('Ссылка на счёт не получена');
        return;
      }
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      console.error(e);
      alert('Ошибка получения ссылки');
    }
  }

  function buildPositionsPayload(orderIdList: string[]) {
    const freePositions = positions.filter((p) =>
      orderIdList.includes(p.orderId),
    );
    const extras = extraPositions.filter((p) =>
      orderIdList.includes(p.orderId),
    );
    return [
      ...freePositions.map((p) => ({
        sku: p.sku,
        qty: 1,
        priceMinor: p.priceMinor,
        orderId: p.orderId,
        orderNumber: p.orderNumber,
        description: `Заказ ${p.orderNumber}`,
        label: `Заказ ${p.orderNumber}`,
      })),
      ...extras.map((p) => ({
        sku: p.sku,
        qty: p.qty,
        orderId: p.orderId,
        orderNumber: p.orderNumber,
        description: `Заказ ${p.orderNumber}`,
        label: `Заказ ${p.orderNumber}`,
      })),
    ];
  }

  async function parseApiError(res: Response, fallback: string) {
    const text = await res.text();
    const json = text ? safeJson(text) : null;
    const msg =
      (json as any)?.message ??
      (json as any)?.details?.message ??
      text ??
      fallback;
    return Array.isArray(msg) ? msg.join(', ') : String(msg);
  }

  const createInvoice = async () => {
    if (!counterpartyId) {
      alert(
        'Нет kontragentId/moyskladCounterpartyId у пользователя. Сначала сделай sync по ИНН.',
      );
      return;
    }
    if (selectedFreeOrderIds.length === 0) {
      alert('Выберите заказы без счёта');
      return;
    }
    const payloadPositions = buildPositionsPayload(selectedFreeOrderIds);
    if (!payloadPositions.length) {
      alert('Ничего не выбрано');
      return;
    }
    setBusy(true);
    const selectedOrderNumbers = selectedFreeOrderIds
      .map((oid) => orderNumberById.get(oid) ?? oid)
      .filter(Boolean);
    try {
      const res = await adminApiFetch('/api/moy-sklad/invoiceout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          counterpartyId,
          orderIds: selectedFreeOrderIds,
          invoiceDescription: `Заказы: ${selectedOrderNumbers.join(', ')}`,
          positions: payloadPositions,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseApiError(res, 'invoiceout failed'));
      }
      const json = safeJson(await res.text());
      const createdId = (json as any)?.id as string | undefined;
      alert(
        `Счёт создан: ${(json as any)?.name ?? (json as any)?.number ?? createdId ?? ''}`,
      );
      if (createdId) setActiveInvoiceId(createdId);
      await mutateOrders();
      clearSelection();
    } catch (e: any) {
      console.error(e);
      alert(e?.message ?? 'Ошибка создания счёта');
    } finally {
      setBusy(false);
    }
  };

  const addToActiveInvoice = async () => {
    if (!activeInvoiceId) {
      alert('Сначала выберите счёт для редактирования');
      return;
    }
    if (activeInvoiceMeta?.status === 'PAID') {
      alert('Оплаченный счёт нельзя редактировать');
      return;
    }
    if (selectedFreeOrderIds.length === 0) {
      alert('Выберите заказы без счёта');
      return;
    }
    const payloadPositions = buildPositionsPayload(selectedFreeOrderIds);
    if (!payloadPositions.length) {
      alert('Нет позиций для добавления');
      return;
    }
    setBusy(true);
    try {
      const res = await adminApiFetch(
        `/api/moy-sklad/invoiceout/${activeInvoiceId}/add-orders`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderIds: selectedFreeOrderIds,
            positions: payloadPositions,
          }),
        },
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, 'add-orders failed'));
      }
      const json = safeJson(await res.text());
      alert(
        `Добавлено в счёт №${(json as any)?.name ?? activeInvoiceMeta?.name ?? ''}`,
      );
      await mutateOrders();
      clearSelection();
    } catch (e: any) {
      console.error(e);
      alert(e?.message ?? 'Ошибка добавления в счёт');
    } finally {
      setBusy(false);
    }
  };

  const removeFromActiveInvoice = async () => {
    if (!activeInvoiceId) {
      alert('Сначала выберите счёт для редактирования');
      return;
    }
    if (activeInvoiceMeta?.status !== 'UNPAID') {
      alert('Убирать заказы можно только из неоплаченного счёта');
      return;
    }
    if (selectedInvoiceOrderIds.length === 0) {
      alert('Выберите заказы этого счёта');
      return;
    }
    if (
      !confirm(`Убрать из счёта ${selectedInvoiceOrderIds.length} заказ(ов)?`)
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await adminApiFetch(
        `/api/moy-sklad/invoiceout/${activeInvoiceId}/remove-orders`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderIds: selectedInvoiceOrderIds }),
        },
      );
      if (!res.ok) {
        throw new Error(await parseApiError(res, 'remove-orders failed'));
      }
      alert('Заказы убраны из счёта');
      await mutateOrders();
      clearSelection();
    } catch (e: any) {
      console.error(e);
      alert(e?.message ?? 'Ошибка удаления из счёта');
    } finally {
      setBusy(false);
    }
  };

  if (!ordersData) return null;
  if (!ordersData.total && !ordersData.items?.length) return null;

  const total: number = ordersData.total ?? 0;
  const pageSize: number = ordersData.pageSize ?? ordersPageSize;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = Math.max(1, ordersPage - 2);
  const end = Math.min(totalPages, ordersPage + 2);
  const pages = Array.from({ length: end - start + 1 }, (_, i) => start + i);

  return (
    <div data-qa="InvoicePage">
      <UserOrdersFilterBar />

      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-sm text-gray-600">
            Всего заказов: {total}. Страница {ordersPage} из {totalPages}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-600">На странице:</span>
            <select
              className="border rounded-lg px-3 py-2"
              value={ordersPageSize}
              onChange={(e) => changePageSize(Number(e.target.value))}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="rounded-lg border px-3 py-2 disabled:opacity-50"
              disabled={ordersPage <= 1}
              onClick={() => goToPage(ordersPage - 1)}
            >
              Назад
            </button>

            {pages[0] > 1 && (
              <>
                <button
                  className="rounded-lg border px-3 py-2"
                  onClick={() => goToPage(1)}
                >
                  1
                </button>
                {pages[0] > 2 && <span className="px-1">…</span>}
              </>
            )}

            {pages.map((p) => (
              <button
                key={p}
                className={`rounded-lg border px-3 py-2 ${p === ordersPage ? 'bg-black text-white' : ''}`}
                onClick={() => goToPage(p)}
              >
                {p}
              </button>
            ))}

            {pages[pages.length - 1] < totalPages && (
              <>
                {pages[pages.length - 1] < totalPages - 1 && (
                  <span className="px-1">…</span>
                )}
                <button
                  className="rounded-lg border px-3 py-2"
                  onClick={() => goToPage(totalPages)}
                >
                  {totalPages}
                </button>
              </>
            )}

            <button
              className="rounded-lg border px-3 py-2 disabled:opacity-50"
              disabled={ordersPage >= totalPages}
              onClick={() => goToPage(ordersPage + 1)}
            >
              Вперёд
            </button>
          </div>
        )}
      </div>

      {activeInvoiceMeta && (
        <div className="mb-4 border rounded-md px-4 py-3 bg-[#f8f8f8]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold">
                Редактирование счёта №{activeInvoiceMeta.name}
              </div>
              <div className="text-sm text-gray-600">
                Статус: {activeInvoiceMeta.status}
                {activeInvoiceMeta.totalMinor > 0 &&
                  ` · ${(activeInvoiceMeta.totalMinor / 100).toLocaleString('ru-RU')} руб`}
              </div>
            </div>
            <button
              type="button"
              className="border rounded-md px-3 py-2 bg-white cursor-pointer"
              onClick={() => {
                setActiveInvoiceId(null);
                clearSelection();
              }}
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <button
          onClick={createInvoice}
          disabled={busy || selectedFreeOrderIds.length === 0}
          className="px-4 py-2 rounded-lg bg-black text-white disabled:opacity-50"
        >
          {busy ? 'Создаю…' : `Создать счёт (${selectedFreeOrderIds.length})`}
        </button>
        <button
          onClick={addToActiveInvoice}
          disabled={
            busy ||
            !activeInvoiceId ||
            activeInvoiceMeta?.status === 'PAID' ||
            selectedFreeOrderIds.length === 0
          }
          className="px-4 py-2 rounded-lg border bg-white disabled:opacity-50"
        >
          Добавить в счёт
          {activeInvoiceMeta ? ` №${activeInvoiceMeta.name}` : ''} (
          {selectedFreeOrderIds.length})
        </button>
        <button
          onClick={removeFromActiveInvoice}
          disabled={
            busy ||
            !activeInvoiceId ||
            activeInvoiceMeta?.status !== 'UNPAID' ||
            selectedInvoiceOrderIds.length === 0
          }
          className="px-4 py-2 rounded-lg border bg-white disabled:opacity-50"
        >
          Убрать из счёта ({selectedInvoiceOrderIds.length})
        </button>
      </div>

      {orders.map((order: CustomerOrder) => {
        const createdAt = new Date(order.createdAt);
        const price = getOrderPrice(order) ?? 0;
        const title = order.items?.template?.fullTitle;
        const orderNumber = order.orderNumber;
        const includedInInvoice = order.includedInInvoice;
        const invoiceId = order.invoiceId;
        const invoiceName = order.invoiceName;
        const invoiceStatus = order.invoice?.status;
        const selectedExtras = extraByOrderId[order.id] ?? {};
        const onActiveInvoice =
          !!activeInvoiceId && invoiceId === activeInvoiceId;
        const canSelect =
          !includedInInvoice || (onActiveInvoice && invoiceStatus === 'UNPAID');
        const isChecked = !!selected[order.id] && canSelect;
        const material = order.items?.template?.material as
          | Material
          | undefined;
        const additionalOptions = getAdditionalOptions(material);
        const retouchPrice =
          retouchAssortmentByMaterial[material as Material]?.price;
        return (
          <Fragment key={order.id}>
            <div
              className={`border rounded-md px-4 py-3 mb-[10px] flex items-start justify-between gap-4 ${
                onActiveInvoice ? 'border-black' : ''
              }`}
            >
              <div className="min-w-0">
                <div className="font-semibold">{title}</div>
                <div>
                  Цена:{' '}
                  {Number.isFinite(price)
                    ? (price / 100).toLocaleString('ru-RU')
                    : 0}
                  &nbsp;руб
                </div>
                <div>Номер №{orderNumber}</div>
                <div>Создан: {createdAt.toLocaleString('ru-RU')}</div>
                <div>
                  Согласование:&nbsp;
                  {order.items?.approveNeeded ? 'Нужно' : 'Не нужно'}
                  {order.items?.approveNeeded &&
                    formatMinor(approvalAssortment?.price) &&
                    ` (${formatMinor(approvalAssortment?.price)})`}
                </div>
                {order.items?.retouchNeeded && (
                  <div>
                    Ретушь:&nbsp;Есть
                    {formatMinor(retouchPrice) &&
                      ` (${formatMinor(retouchPrice)})`}
                  </div>
                )}
                {order.items?.approveNeeded && (
                  <div>
                    Согласование получено:&nbsp;
                    {order.items?.approved ? 'Да' : 'Нет'}
                  </div>
                )}
                {order.items?.holePattern &&
                  order.items?.holePattern !== 'NONE' && (
                    <div>
                      Отверстия:&nbsp;
                      {holePatternLabel(order.items.holePattern)}
                      {getHolePrice(order.items) > 0 &&
                        ` (${formatMinor(getHolePrice(order.items))})`}
                    </div>
                  )}
              </div>
              <div className="flex flex-col items-end gap-2">
                {includedInInvoice && (
                  <p>
                    Добавлен в счет №{invoiceName}
                    {invoiceStatus ? ` (${invoiceStatus})` : ''}
                  </p>
                )}
                {invoiceId ? (
                  <>
                    <button
                      type="button"
                      onClick={() => getDownloadUrl(order.id!)}
                      className="border rounded-md px-3 py-2 bg-[#f1f1f1] cursor-pointer"
                    >
                      Открыть счет
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveInvoiceId(invoiceId);
                        clearSelection();
                      }}
                      disabled={invoiceStatus === 'PAID'}
                      className="border rounded-md px-3 py-2 bg-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {onActiveInvoice ? 'Редактируется' : 'Редактировать счёт'}
                    </button>
                    {onActiveInvoice && invoiceStatus === 'UNPAID' && (
                      <input
                        type="checkbox"
                        className="mt-1 h-6 w-6 accent-black cursor-pointer"
                        checked={!!selected[order.id]}
                        onChange={(e) => toggleOrder(order, e.target.checked)}
                      />
                    )}
                  </>
                ) : (
                  <input
                    type="checkbox"
                    className="mt-2 h-6 w-6 accent-black cursor-pointer"
                    checked={selected[order.id] || false}
                    onChange={(e) => toggleOrder(order, e.target.checked)}
                  />
                )}
              </div>
            </div>
            {!includedInInvoice && (
              <div className="mt-2 mb-4 flex flex-col items-end gap-2">
                <div className="text-sm opacity-80">
                  Доп. услуги для этого заказа:
                </div>
                <div className="flex items-center gap-2">
                  <select
                    className="border rounded-md p-2 bg-white disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    disabled={!isChecked}
                    value={selectValueByOrderId[order.id] ?? ''}
                    onChange={(e) =>
                      setSelectValueByOrderId((prev) => ({
                        ...prev,
                        [order.id]: e.target.value as AdditionalSku | '',
                      }))
                    }
                  >
                    <option value="">— выбрать —</option>
                    {additionalOptions.map((s) => (
                      <option key={s.skuCode} value={s.skuCode}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addExtra(order.id)}
                    className="border rounded-md px-3 py-2 bg-[#f1f1f1] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={!isChecked || !selectValueByOrderId[order.id]}
                  >
                    Добавить
                  </button>
                </div>
                {Object.keys(selectedExtras).length > 0 && (
                  <div className="flex flex-wrap gap-2 justify-end">
                    {Object.entries(selectedExtras).map(([sku, qty]) => {
                      const label = getAdditionalLabel(material, sku);
                      return (
                        <div
                          key={sku}
                          className="flex items-center gap-2 border rounded-full px-3 py-1 bg-white"
                        >
                          <span className="text-sm">
                            {label} × {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              removeExtra(order.id, sku as AdditionalSku)
                            }
                            className="text-sm opacity-70 hover:opacity-100 cursor-pointer"
                          >
                            −
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExtraByOrderId((prev) => ({
                                ...prev,
                                [order.id]: {
                                  ...(prev[order.id] ?? {}),
                                  [sku]:
                                    (prev[order.id]?.[sku as AdditionalSku] ??
                                      0) + 1,
                                },
                              }))
                            }
                            className="text-sm opacity-70 hover:opacity-100 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

export default function InvoicePage() {
  return (
    <Suspense fallback={null}>
      <InvoicePageInner />
    </Suspense>
  );
}

function safeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
