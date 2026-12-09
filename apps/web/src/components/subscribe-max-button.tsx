'use client';

export function SubscribeMaxButton({
  maxUserId,
  userId,
}: {
  userId?: string;
  maxUserId?: string;
}) {
  async function prepare() {
    const res = await fetch(`/api/max/subscribe-link?userId=${userId}`, {
      method: 'GET',
    });
    const { url } = await res.json();
    window.open(url, '_blank');
  }

  if (maxUserId) {
    return;
  }

  return (
    <button
      className="rounded-xl px-4 py-2 bg-black text-white"
      onClick={prepare}
    >
      Подписаться на уведомления Max
    </button>
  );
}
