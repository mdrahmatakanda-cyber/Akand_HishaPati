// ড্যাশবোর্ড আইকন সাজানোর ক্রম (2026-12-22, Hazrat-এর নির্দেশ):
// মোবাইল অ্যাপের মতো আইকন ধরে টেনে জায়গা বদলানো যাবে, সাজানো
// ক্রম এই ডিভাইসে (localStorage) থেকে যাবে — পরের বার খুললেও
// একই সাজানো দেখাবে। শুধু ক্রম বদলায়, কোনো হিসাব/অপশন নয়।

export interface OrderStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function defaultStorage(): OrderStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

// সংরক্ষিত ক্রমের সঙ্গে বর্তমান আইকন মেলানো: সংরক্ষিত ক্রমে থাকা
// আইকন সেই ক্রমেই, নতুন আইকন (আগে ছিল না) শেষে যোগ হবে,
// মুছে যাওয়া/অজানা key বাদ যাবে। ডুপ্লিকেটও থাকবে না।
export function mergeOrder(saved: string[], defaults: string[]): string[] {
  const known = new Set(defaults);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const key of saved) {
    if (known.has(key) && !seen.has(key)) {
      seen.add(key);
      merged.push(key);
    }
  }
  for (const key of defaults) {
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(key);
    }
  }
  return merged;
}

// একটি আইকনকে অন্য আইকনের জায়গায় বসানো (টেনে নেওয়ার হিসাব)।
export function moveKey(order: string[], dragKey: string, targetKey: string): string[] {
  const from = order.indexOf(dragKey);
  const to = order.indexOf(targetKey);
  if (from < 0 || to < 0 || from === to) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, dragKey);
  return next;
}

export function loadOrder(storageKey: string, defaults: string[], storage: OrderStorage | null = defaultStorage()): string[] {
  if (!storage) return [...defaults];
  try {
    const raw = storage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    const saved = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    return mergeOrder(saved, defaults);
  } catch {
    return [...defaults];
  }
}

// দৃশ্যমান আইকনের নতুন ক্রম সংরক্ষণ। লুকানো আইকন (এডিট প্যানেলে
// বন্ধ করা) এই তালিকায় না থাকলেও আগের সংরক্ষিত জায়গাতেই থেকে
// যাবে — আবার দেখালে আগের জায়গাতেই ফিরবে।
export function saveOrder(storageKey: string, visibleOrder: string[], storage: OrderStorage | null = defaultStorage()): string[] {
  if (!storage) return [...visibleOrder];
  let previous: string[] = [];
  try {
    const raw = storage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    previous = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    previous = [];
  }
  const visible = new Set(visibleOrder);
  const queue = [...visibleOrder];
  const merged: string[] = [];
  for (const key of previous) {
    if (visible.has(key)) {
      const next = queue.shift();
      if (next && !merged.includes(next)) merged.push(next);
    } else if (!merged.includes(key)) {
      merged.push(key);
    }
  }
  for (const key of queue) {
    if (!merged.includes(key)) merged.push(key);
  }
  try {
    storage.setItem(storageKey, JSON.stringify(merged));
  } catch {
    // সংরক্ষণ না হলেও এই সেশনে সাজানো থাকবে।
  }
  return merged;
}
