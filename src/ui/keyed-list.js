/**
 * Мінімальне оновлення списку за ключем: наявні DOM-вузли перевикористовуються,
 * нові створюються, зайві видаляються, порядок підтримується без повного перерендеру.
 */
export function patchKeyedList(container, items, { key, create, update }) {
  const existing = new Map();
  for (const child of Array.from(container.children)) {
    const k = child.dataset?.key;
    if (k != null) existing.set(k, child);
  }

  const used = new Set();
  let cursor = container.firstElementChild;

  for (const item of items) {
    const k = String(key(item));
    used.add(k);
    let el = existing.get(k);
    if (!el) {
      el = create(item);
      el.dataset.key = k;
    }
    update(el, item);

    if (el === cursor) {
      cursor = cursor.nextElementSibling;
    } else {
      container.insertBefore(el, cursor);
    }
  }

  // Видаляємо все, що не використано (включно зі станами list-state / skeleton)
  while (cursor) {
    const next = cursor.nextElementSibling;
    cursor.remove();
    cursor = next;
  }
  for (const el of Array.from(container.children)) {
    if (!used.has(el.dataset?.key)) el.remove();
  }
}
