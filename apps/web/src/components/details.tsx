'use client';
import { useParams } from 'next/navigation';
import React from 'react';
import useSWR from 'swr';
import {
  labelOf,
  approvalStageLabels,
  adminApiFetch,
  api,
  finishLabels,
  holePatternLabels,
  getApprovalOption,
  getRetouchOption,
  getItemPrice,
  getHolePrice,
  formatMinor,
  Material,
} from '@utils';
import { AssetThumb } from './asset-thumb';
import { UploadAsset } from './upload-assets';
import {
  AssetPair,
  fetchAssetPairs,
  removeAsset,
  startPhotoAi,
} from '../utils/assets-api';
import { useAppStore } from '@state';
import { Board } from './board';

const approvalStageLabel = labelOf<string>(approvalStageLabels);
const finishLabel = labelOf<string>(finishLabels);
const holePatternLabel = labelOf<string>(holePatternLabels);

export function OrderItemsDetails({
  itemId,
  userId,
}: {
  itemId: string;
  userId: string;
}) {
  const { id } = useParams<{ itemId: string; id: string }>();
  const queue = useAppStore((s) => s.queue);
  const { data, isLoading, mutate } = useSWR(
    `/api/admin/orders/${id}/items/${itemId}`,
    (u) => adminApiFetch(u).then((r) => r.json()),
  );
  const [pairs, setPairs] = React.useState<AssetPair[]>([]);
  const [photoAiBusy, setPhotoAiBusy] = React.useState(false);
  const [showPromptForm, setShowPromptForm] = React.useState(false);
  const [promptHint, setPromptHint] = React.useState('');
  const [photoAiError, setPhotoAiError] = React.useState<string | null>(null);
  const photoAiBaselineRef = React.useRef<Record<string, string[]>>({});

  const approvalSku = data?.approveNeeded
    ? getApprovalOption()?.skuCode
    : undefined;
  const retouchSku = data?.retouchNeeded
    ? getRetouchOption(data?.template?.material as Material | undefined)
        ?.skuCode
    : undefined;

  const { data: approvalAssortment } = useSWR(
    approvalSku ? `/moy-sklad/sku/${approvalSku}` : null,
    (u) => api<{ price?: number }>(u),
  );
  const { data: retouchAssortment } = useSWR(
    retouchSku ? `/moy-sklad/sku/${retouchSku}` : null,
    (u) => api<{ price?: number }>(u),
  );

  const reload = React.useCallback(async () => {
    if (!id || !itemId) return;
    const freshPairs = await fetchAssetPairs(id, itemId);
    setPairs(freshPairs);
    await mutate();
  }, [id, itemId, mutate]);

  React.useEffect(() => {
    reload();
  }, [reload]);

  React.useEffect(() => {
    const relevantJobs = queue.filter(
      (j) => j.orderId === id && j.itemId === itemId,
    );
    const allDone =
      relevantJobs.length > 0 && relevantJobs.every((j) => j.state === 'done');
    if (allDone) reload();
  }, [queue]);

  React.useEffect(() => {
    if (!photoAiBusy || !id || !itemId) return;

    let cancelled = false;
    const startedAt = Date.now();
    const TIMEOUT_MS = 15 * 60 * 1000;

    const tick = async () => {
      try {
        const fresh = await fetchAssetPairs(id, itemId);
        if (cancelled) return;
        setPairs(fresh);

        const hasNewUpscale = fresh.some((pair) => {
          const baseline = photoAiBaselineRef.current[pair.original.id] ?? [];
          return (pair.upscaled ?? []).some((u) => !baseline.includes(u.id));
        });

        if (hasNewUpscale) {
          setPhotoAiBusy(false);
          await mutate();
          return;
        }

        if (Date.now() - startedAt > TIMEOUT_MS) {
          setPhotoAiBusy(false);
          setPhotoAiError(
            'Обработка занимает слишком долго. Обновите страницу или запустите снова.',
          );
        }
      } catch {
        // keep polling; transient network errors should not stop the loader
      }
    };

    void tick();
    const interval = window.setInterval(tick, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [photoAiBusy, id, itemId, mutate]);

  if (isLoading) {
    return <div>Загрузка.....</div>;
  }

  if (!data) {
    return <div>нет</div>;
  }

  const renderDates = () => {
    if (data.dateOfBirth && data.dateOfDeath) {
      const dateOfBirth = new Date(data.dateOfBirth);
      const dateOfDeath = new Date(data.dateOfDeath);
      return (
        <>
          <div className="text-sm pl-[15px]">
            Дата рождения:&nbsp;
            {dateOfBirth.toLocaleString('ru-RU', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </div>
          <div className="text-sm pl-[15px]">
            Дата смерти:&nbsp;
            {dateOfDeath.toLocaleString('ru-RU', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </div>
        </>
      );
    } else return null;
  };

  const renderSecondDates = () => {
    if (data.dateOfBirthSecondPerson && data.dateOfDeathSecondPerson) {
      const dateOfBirthSecondPerson = new Date(data.dateOfBirthSecondPerson);
      const dateOfDeathSecondPerson = new Date(data.dateOfDeathSecondPerson);
      return (
        <>
          <div className="text-sm pl-[15px]">
            Дата рождения:&nbsp;
            {dateOfBirthSecondPerson.toLocaleString('ru-RU', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </div>
          <div className="text-sm pl-[15px]">
            Дата смерти:&nbsp;
            {dateOfDeathSecondPerson.toLocaleString('ru-RU', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </div>
        </>
      );
    } else return null;
  };

  const itemPrice = formatMinor(getItemPrice(data));

  const runPhotoAi = async (hint?: string) => {
    if (!id || !itemId || photoAiBusy) return;
    setPhotoAiBusy(true);
    setPhotoAiError(null);
    photoAiBaselineRef.current = Object.fromEntries(
      pairs.map((pair) => [
        pair.original.id,
        (pair.upscaled ?? []).map((u) => u.id),
      ]),
    );
    try {
      const result = await startPhotoAi(id, itemId, {
        promptHint: hint?.trim() || undefined,
      });
      if (!result.enqueued) {
        setPhotoAiBusy(false);
        setPhotoAiError(
          result.reason === 'active'
            ? 'Обработка уже выполняется'
            : result.reason === 'disabled'
              ? 'SpeShu отключён'
              : 'Не удалось поставить в очередь',
        );
        return;
      }
      setShowPromptForm(false);
      setPromptHint('');
    } catch (err) {
      setPhotoAiBusy(false);
      setPhotoAiError(
        err instanceof Error ? err.message : 'Ошибка запуска обработки',
      );
    }
  };

  return (
    <div className="p-3 my-2 flex justify-between" data-qa="details">
      <div className="mr-[20px]">
        <div className="text-sm">
          {data.templateFullTitle ? data.templateFullTitle : data.templateLabel}
        </div>
        {itemPrice && <div className="text-sm">Цена: {itemPrice}</div>}
        <div className="text-sm">Вид фона: {data.background?.name}</div>
        <div className="text-sm">Размер: {data.size?.label}</div>
        {data.frame && (
          <div className="text-sm">Вид рамки: {data.frame?.code}</div>
        )}
        {data.finish && (
          <div className="text-sm">Финиш: {finishLabel(data.finish)}</div>
        )}
        {data.holePattern && (
          <div className="text-sm">
            Отверстия: {holePatternLabel(data.holePattern)}
            {getHolePrice(data) > 0 && ` (${formatMinor(getHolePrice(data))})`}
          </div>
        )}
        {data.comment && (
          <div className="text-sm">Комментарий: {data.comment}</div>
        )}
        <div>
          {data.firstName ? (
            <>
              <div>Данные для надписи</div>
              {data.firstName && (
                <div className="text-sm pl-[15px]">Имя: {data.firstName}</div>
              )}
              {data.middleName && (
                <div className="text-sm pl-[15px]">
                  Отчество: {data.middleName}
                </div>
              )}
              {data.lastName && (
                <div className="text-sm pl-[15px]">
                  Фамилия: {data.lastName}
                </div>
              )}
            </>
          ) : (
            ''
          )}
          {renderDates()}
        </div>
        <div>
          {data.firstNameSecondPerson ? (
            <>
              <div>Данные для надписи второго человека</div>
              {data.firstNameSecondPerson && (
                <div className="text-sm pl-[15px]">
                  Имя: {data.firstNameSecondPerson}
                </div>
              )}
              {data.middleNameSecondPerson && (
                <div className="text-sm pl-[15px]">
                  Отчество: {data.middleNameSecondPerson}
                </div>
              )}
              {data.lastNameSecondPerson && (
                <div className="text-sm pl-[15px]">
                  Фамилия: {data.lastNameSecondPerson}
                </div>
              )}
            </>
          ) : (
            ''
          )}
          {renderSecondDates()}
        </div>

        {data.retouchNeeded && (
          <p>
            <b> Нужна ретушь!</b>&nbsp;
            {formatMinor(retouchAssortment?.price) &&
              `(${formatMinor(retouchAssortment?.price)})`}
          </p>
        )}
        {data.approveNeeded && (
          <p>
            <b className={`${data.approved ? 'line-through' : ''}`}>
              Нужно согласование!
            </b>
            &nbsp;
            {formatMinor(approvalAssortment?.price) &&
              `(${formatMinor(approvalAssortment?.price)})`}
            {data.approved && 'Согласовано'}
          </p>
        )}
        {data.userActionNeeded && !data.managerActionNeeded && (
          <span className="text-red-500">Ожидание пользователя</span>
        )}

        {!data.userActionNeeded && data.managerActionNeeded && (
          <span className="text-red-500">Ожидание ответа от менеджера</span>
        )}
        <>
          {pairs.map(({ original, upscaled = [], retouches }) => (
            <div key={original.id} className="rounded-2xl shadow p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="mb-2">Оригинал</div>
                  <AssetThumb
                    asset={{
                      id: original.id,
                      originalName: original.originalName,
                      contentType: original.contentType,
                    }}
                    size={180}
                    primary={original.primary}
                  />
                </div>
                {upscaled.length > 0 ? (
                  <div>
                    <div className="mb-2 font-medium">Для печати (апскейл)</div>
                    <div className="grid grid-cols-2 gap-3">
                      {upscaled.map((item) => (
                        <div key={item.id}>
                          {item.createdAt && (
                            <div className="text-xs text-gray-500 mb-1">
                              {new Date(item.createdAt).toLocaleString(
                                'ru-RU',
                                {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                  hour: 'numeric',
                                  minute: 'numeric',
                                },
                              )}
                            </div>
                          )}
                          <AssetThumb
                            asset={{
                              id: item.id,
                              originalName: item.originalName,
                              contentType: item.contentType,
                              thumbUrl: item.thumbUrl,
                              viewUrl: item.viewUrl,
                            }}
                            size={140}
                            primary={item.primary}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : photoAiBusy ? (
                  <div className="flex flex-col items-center justify-center gap-2 min-h-[180px]">
                    <div
                      className="w-10 h-10 rounded-full border-4 border-gray-200 border-t-gray-700 animate-spin"
                      aria-hidden
                    />
                    <div className="text-sm text-gray-600">Обработка фото…</div>
                  </div>
                ) : null}
              </div>
              {data.approveNeeded && data.approvalStage && (
                <p>{approvalStageLabel(data.approvalStage)}</p>
              )}
              {retouches.length > 0 && (
                <>
                  <div className="font-medium mt-3">Макет</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-2">
                    {retouches.map((retouch) => (
                      <div key={retouch.id}>
                        {retouch.createdAt && (
                          <div className="text-xs text-gray-500 mb-1">
                            {new Date(retouch.createdAt).toLocaleString(
                              'ru-RU',
                              {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                                hour: 'numeric',
                                minute: 'numeric',
                              },
                            )}
                          </div>
                        )}
                        <AssetThumb
                          asset={{
                            id: retouch.id,
                            originalName: retouch.originalName,
                            contentType: retouch.contentType,
                          }}
                          size={140}
                          primary={retouch.primary}
                          onDelete={async () => {
                            await removeAsset(id, itemId, retouch.id);
                            await reload();
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}
              {data.discussComment && !data.userActionNeeded && (
                <div>
                  <div>Комментарий по макету:</div>
                  <div>{data.discussComment}</div>
                </div>
              )}
              <div className="mt-3 flex flex-col gap-2">
                {photoAiBusy ? (
                  upscaled.length > 0 ? (
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <div
                        className="w-5 h-5 rounded-full border-2 border-gray-200 border-t-gray-700 animate-spin shrink-0"
                        aria-hidden
                      />
                      Обработка фото…
                    </div>
                  ) : null
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="px-3 py-1 border rounded-md cursor-pointer"
                        onClick={() => runPhotoAi()}
                      >
                        Обработать фото
                      </button>
                      <button
                        type="button"
                        className="px-3 py-1 border rounded-md cursor-pointer"
                        onClick={() => {
                          setShowPromptForm((v) => !v);
                          setPhotoAiError(null);
                        }}
                      >
                        С инструкцией
                      </button>
                    </div>
                    {showPromptForm && (
                      <div className="flex flex-col gap-2 max-w-md">
                        <textarea
                          className="border rounded-md p-2 text-sm min-h-[90px]"
                          placeholder="Дополнительные указания для обработки"
                          value={promptHint}
                          onChange={(e) => setPromptHint(e.target.value)}
                        />
                        <button
                          type="button"
                          className={`self-start px-3 py-1 border rounded-md ${!promptHint.trim() ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                          disabled={!promptHint.trim()}
                          onClick={() => runPhotoAi(promptHint)}
                        >
                          Запустить с инструкцией
                        </button>
                      </div>
                    )}
                  </>
                )}
                {photoAiError && (
                  <div className="text-sm text-red-600">{photoAiError}</div>
                )}
              </div>
              {data.approved ? (
                <p>
                  <b>Согласовано</b>
                </p>
              ) : (
                <div className="mt-3 flex items-center justify-between">
                  <UploadAsset
                    orderId={id}
                    itemId={itemId}
                    mode="retouch"
                    sourceAssetId={original.id}
                    onDone={reload}
                    userId={userId}
                  />
                </div>
              )}
            </div>
          ))}
        </>
      </div>
      <div className="w-[400px]">
        <Board itemId={itemId} orderId={id} userId={userId} />
      </div>
    </div>
  );
}
