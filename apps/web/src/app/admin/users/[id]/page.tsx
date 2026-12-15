'use client';

import {
  useParams,
  useRouter,
  usePathname,
  useSearchParams,
} from 'next/navigation';
import useSWR from 'swr';
import { adminApiFetch } from '@utils';
import { CustomerOrder } from '@types';
import Link from 'next/link';
import { Suspense, useMemo, useState } from 'react';
import { Loader } from '../../../../components/loader';
import {
  labelOf,
  orderStatusLabels,
  holePatternLabels,
  roleLabels,
} from '@utils';
import { UserOrdersFilterBar } from '../../../../components/user-orders-filter-bar';

const orderLabel = labelOf<string>(orderStatusLabels);
const holePatternLabel = labelOf<string>(holePatternLabels);
const roleLabel = labelOf<string>(roleLabels);

function UserDetailsInner() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const ordersPage = Math.max(1, Number(sp.get('page') || '1'));
  const ordersPageSize = Math.max(1, Number(sp.get('pageSize') || '10'));

  const { data, mutate } = useSWR(`/api/admin/users/${id}`, (u) =>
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

  const { data: ordersData } = useSWR(ordersKey, (u) =>
    adminApiFetch(u).then((r) => r.json()),
  );

  const [loading, setLoading] = useState(false);
  const [remindPending, setRemindPending] = useState(false);
  const [remindError, setRemindError] = useState<string | null>(null);
  const [remindedPassword, setRemindedPassword] = useState<{
    password: string;
    email: string;
    emailSent: boolean;
  } | null>(null);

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

  if (loading) return <Loader />;

  const renderKontragent = () => {
    if (data?.user?.kontragentId) {
      return (
        <div className="flex flex-col items-end">
          <div>Можно выставлять счета </div>
          <div className="mt-[10px]">
            {data?.user?._count?.customerOrders > 0 && (
              <Link
                href={`/admin/users/${id}/invoice`}
                className="bg-[#f1f1f1] border rounded-md p-[10px] cursor-pointer inline-block"
              >
                Сформировать счет
              </Link>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-end">
        Добавить контрагентом для выставления счетов:
        <div
          onClick={syncContrAgent}
          className="bg-[#f1f1f1] border rounded-md p-[10px] cursor-pointer inline-block mt-[10px]"
        >
          Добавить
        </div>
      </div>
    );
  };

  async function syncContrAgent() {
    setLoading(true);
    const res = await adminApiFetch(`/api/sync/${data.user.inn}/${id}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
    if (res.ok) {
      setLoading(false);
      await mutate(
        await adminApiFetch(`/api/admin/users/${id}`).then((r) => r.json()),
        { revalidate: false },
      );
    }
  }

  async function remindPassword() {
    setRemindError(null);
    setRemindedPassword(null);
    setRemindPending(true);
    try {
      const res = await adminApiFetch(
        `/api/admin/users/${id}/remind-password`,
        { method: 'POST' },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = Array.isArray(body?.message)
          ? body.message.join('; ')
          : body?.message || 'Не удалось напомнить пароль';
        throw new Error(msg);
      }
      setRemindedPassword({
        password: body.password,
        email: body.email,
        emailSent: Boolean(body.emailSent),
      });
    } catch (err: unknown) {
      setRemindError(err instanceof Error ? err.message : 'Ошибка');
    } finally {
      setRemindPending(false);
    }
  }

  const renderOrders = () => {
    if (!data?.user?._count?.customerOrders) return null;

    const total: number = ordersData?.total ?? 0;
    const pageSize: number = ordersData?.pageSize ?? ordersPageSize;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = Math.max(1, ordersPage - 2);
    const end = Math.min(totalPages, ordersPage + 2);
    const pages = Array.from({ length: end - start + 1 }, (_, i) => start + i);

    return (
      <div>
        <div className="mb-[10px] font-medium">Заказы:</div>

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

        {ordersData?.items?.map((order: CustomerOrder) => {
          const createdAt = new Date(order.createdAt);
          return (
            <div
              key={order.id}
              className="border rounded-xl mb-[20px] p-[10px]"
            >
              <div className="flex w-96">
                <div className="w-1/2 text-right">Статус:</div>
                <div className="w-1/2 text-right">
                  {orderLabel(order.orderStatus)}
                </div>
              </div>
              <div className="flex w-96">
                <div className="w-1/2 text-right">Добавлен в счет:</div>
                <div className="w-1/2 text-right">
                  {order.includedInInvoice
                    ? `№${order.invoiceName}`
                    : 'Не добавлен'}
                </div>
              </div>
              <div className="flex w-96">
                <div className="w-1/2 text-right">Создан:</div>
                <div className="w-1/2 text-right">
                  {createdAt.toLocaleString('ru-RU')}
                </div>
              </div>
              <div className="flex w-96">
                <div className="w-1/2 text-right">Позиции:</div>
                <div className="w-1/2 text-right">
                  {order?.items && (
                    <div key={order.items.id}>
                      <p>{order.items.templateLabel}</p>
                      <p>Размер: {order.items.size.label}</p>
                      {order.items.frame && <p>{order.items.frame.name}</p>}
                      <p>{order.items.background.name}</p>
                      <p>
                        Отверстия:&nbsp;
                        {holePatternLabel(order.items.holePattern)}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (data && data.user) {
    const createdAt = new Date(data.user.createdAt);
    const updatedAt = new Date(data.user.updatedAt);
    return (
      <div data-qa="UserDetails">
        <div className="flex justify-between">
          <div>
            <div className="flex w-96">
              <div className="w-1/2">Создан</div>
              <div className="w-1/2">{createdAt.toLocaleString('ru-RU')}</div>
            </div>
            <div className="flex w-96">
              <div className="w-1/2">Email</div>
              <div className="w-1/2">{data.user.email}</div>
            </div>
            <div className="flex w-96">
              <div className="w-1/2">ID</div>
              <div className="w-1/2">{data.user.id}</div>
            </div>
            <div className="flex w-96">
              <div className="w-1/2">Имя</div>
              <div className="w-1/2">{data.user.name}</div>
            </div>
            <div className="flex w-96">
              <div className="w-1/2">Телефон</div>
              <div className="w-1/2">{data.user.phone}</div>
            </div>
            {data.user.legalName && (
              <div className="flex w-96">
                <div className="w-1/2">Организация</div>
                <div className="w-1/2">{data.user.legalName}</div>
              </div>
            )}
            {data.user.address && (
              <div className="flex w-96">
                <div className="w-1/2">Адрес</div>
                <div className="w-1/2">{data.user.address}</div>
              </div>
            )}
            {data.user.inn && (
              <div className="flex w-96">
                <div className="w-1/2">ИНН</div>
                <div className="w-1/2">{data.user.inn}</div>
              </div>
            )}
            <div className="flex w-96">
              <div className="w-1/2">Статус</div>
              <div className="w-1/2">{roleLabel(data.user.role)}</div>
            </div>
            <div className="flex w-96">
              <div className="w-1/2">Изменен</div>
              <div className="w-1/2">{updatedAt.toLocaleString('ru-RU')}</div>
            </div>
            <div className="mt-[10px] flex flex-wrap gap-2">
              <Link
                href={`/admin/users/${id}/update`}
                className="bg-[#f1f1f1] border rounded-md p-[10px] cursor-pointer inline-block"
              >
                Изменить
              </Link>
              <button
                type="button"
                onClick={remindPassword}
                disabled={remindPending}
                className="bg-[#f1f1f1] border rounded-md p-[10px] cursor-pointer disabled:opacity-50"
              >
                {remindPending ? 'Отправляем…' : 'Напомнить пароль'}
              </button>
            </div>
            {remindError && (
              <p className="mt-2 text-sm text-red-600">{remindError}</p>
            )}
            {remindedPassword && (
              <div className="mt-2 rounded-md border bg-[#f9f9f9] p-3 text-sm">
                <p>
                  Новый пароль для <b>{remindedPassword.email}</b>:{' '}
                  <code className="select-all">
                    {remindedPassword.password}
                  </code>
                </p>
                <p className="mt-1 text-gray-600">
                  {remindedPassword.emailSent
                    ? 'Письмо с паролем отправлено пользователю.'
                    : 'Пароль сохранён, но письмо отправить не удалось — передайте пароль вручную.'}
                </p>
              </div>
            )}
          </div>
          {renderKontragent()}
        </div>
        {renderOrders()}
      </div>
    );
  }
  return <div>...загрузка</div>;
}

export default function UserDetails() {
  return (
    <Suspense fallback={<div>...загрузка</div>}>
      <UserDetailsInner />
    </Suspense>
  );
}
