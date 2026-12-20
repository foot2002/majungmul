import "@testing-library/jest-dom/vitest";

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function storageWorks(name: "localStorage" | "sessionStorage") {
  try {
    const storage = (globalThis as unknown as Record<string, Storage | undefined>)[name];
    if (!storage || typeof storage.clear !== "function" || typeof storage.setItem !== "function")
      return false;
    const probe = `__probe_${name}`;
    storage.setItem(probe, "1");
    const ok = storage.getItem(probe) === "1";
    storage.removeItem(probe);
    return ok;
  } catch {
    return false;
  }
}

function installStorage(name: "localStorage" | "sessionStorage") {
  const storage = memoryStorage();
  for (const target of [globalThis, window]) {
    try {
      Object.defineProperty(target, name, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: storage,
      });
    } catch {
      try {
        (target as unknown as Record<string, Storage>)[name] = storage;
      } catch {
        /* leave an existing usable storage in place */
      }
    }
  }
}

if (typeof window !== "undefined") {
  if (!storageWorks("localStorage")) installStorage("localStorage");
  if (!storageWorks("sessionStorage")) installStorage("sessionStorage");

  const frame = (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 0) as unknown as number;
  Object.defineProperty(window, "requestAnimationFrame", {
    configurable: true,
    writable: true,
    value: frame,
  });
  Object.defineProperty(window, "cancelAnimationFrame", {
    configurable: true,
    writable: true,
    value: (id: number) => clearTimeout(id),
  });

  Object.defineProperty(window, "scrollTo", {
    writable: true,
    value: () => {},
  });

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}
