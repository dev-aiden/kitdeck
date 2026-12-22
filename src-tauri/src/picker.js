// Lets the user point at something on the page shown in Reynr's preview.
// Runs in every frame, and does nothing until the Reynr window right around this page asks.
(() => {
  // Only the page directly inside Reynr: a frame inside that page belongs to someone else.
  if (window.parent === window || window.parent !== window.top) return;

  const picked = new Map();
  let lastId = 0;
  let on = false;
  let shown = [];
  let host = null;
  let frame, label, layer;
  let target = null;

  const send = (message) => window.parent.postMessage({ reynrPicker: message }, "*");
  const cut = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

  const build = () => {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647";
    const root = host.attachShadow({ mode: "closed" });
    // Styles are set from script, because the page may forbid <style> elements.
    const make = (css) => {
      const el = document.createElement("div");
      el.style.cssText = css;
      root.appendChild(el);
      return el;
    };
    frame = make("position:fixed;display:none;box-sizing:border-box;border:2px solid #3b82f6;background:rgba(59,130,246,.12);border-radius:3px");
    label = make("position:fixed;display:none;font:12px/18px system-ui,sans-serif;color:#fff;background:#1d4ed8;padding:0 6px;border-radius:4px;white-space:nowrap");
    layer = make("position:fixed;inset:0");
    document.documentElement.appendChild(host);
  };

  const name = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const cls = !id && el.classList.length > 0 ? `.${el.classList[0]}` : "";
    return cut(`${el.localName}${id}${cls}`, 60);
  };

  const place = () => {
    if (!host) return;
    const box = on && target && target.isConnected ? target.getBoundingClientRect() : null;
    frame.style.display = label.style.display = box ? "block" : "none";
    if (box) {
      Object.assign(frame.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      label.textContent = `${name(target)}  ${Math.round(box.width)}×${Math.round(box.height)}`;
      label.style.left = `${Math.max(0, box.left)}px`;
      label.style.top = `${box.top >= 20 ? box.top - 20 : Math.min(innerHeight - 20, box.bottom + 2)}px`;
    }
    layer.replaceChildren(
      ...shown.flatMap((id, i) => {
        const el = picked.get(id);
        if (!el || !el.isConnected) return [];
        const at = el.getBoundingClientRect();
        const mark = document.createElement("div");
        mark.textContent = String(i + 1);
        mark.style.cssText = "position:fixed;width:20px;height:20px;border-radius:10px;font:600 12px/20px system-ui,sans-serif;text-align:center;color:#fff;background:#2563eb;box-shadow:0 0 0 2px #fff";
        mark.style.left = `${Math.max(2, Math.min(innerWidth - 22, at.left - 8))}px`;
        mark.style.top = `${at.top - 8}px`;
        return [mark];
      })
    );
  };
  let queued = false;
  const refresh = () => {
    if (queued || !host) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      place();
    });
  };

  /** A path that leads to this element only. */
  const selector = (el) => {
    const parts = [];
    for (let at = el; at && at.nodeType === 1 && parts.length < 8; at = at.parentElement) {
      if (at.id && document.querySelectorAll(`#${CSS.escape(at.id)}`).length === 1) {
        parts.unshift(`#${CSS.escape(at.id)}`);
        break;
      }
      let part = at.localName;
      const same = at.parentElement ? [...at.parentElement.children].filter((c) => c.localName === part) : [];
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(at) + 1})`;
      parts.unshift(part);
    }
    return parts.join(" > ");
  };

  /** Names of the components it comes from, when the page runs a development build. */
  const components = (el) => {
    const names = [];
    const add = (value) => {
      if (typeof value === "string" && /^[A-Z][\w.]*$/.test(value) && !names.includes(value)) names.push(value);
    };
    for (let at = el; at && names.length < 3; at = at.parentElement) {
      const key = Object.keys(at).find((k) => k.startsWith("__reactFiber$"));
      if (key) {
        for (let fiber = at[key]; fiber && names.length < 3; fiber = fiber.return) {
          const type = fiber.type;
          if (type && typeof type !== "string") add(type.displayName || type.name || type.render?.name);
        }
        break;
      }
      if (at.__vueParentComponent) {
        for (let c = at.__vueParentComponent; c && names.length < 3; c = c.parent) {
          add(c.type?.name || c.type?.__name);
        }
        break;
      }
      const file = at.__svelte_meta?.loc?.file;
      if (file) {
        names.push(cut(String(file), 200));
        break;
      }
    }
    return names;
  };

  const describe = (el) => {
    const css = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const copy = el.cloneNode(true);
    // What was typed into a form is nobody's business.
    for (const field of [copy, ...copy.querySelectorAll("input,textarea")]) field.removeAttribute("value");
    copy.querySelectorAll("script,style").forEach((n) => n.remove());
    return {
      id: lastId,
      name: name(el),
      selector: cut(selector(el), 400),
      text: cut(((el.matches("input,textarea,select") ? "" : el.innerText) || "").replace(/\s+/g, " ").trim(), 160),
      html: cut(copy.outerHTML.replace(/\s+/g, " "), 500),
      components: components(el),
      size: `${Math.round(box.width)}×${Math.round(box.height)}`,
      styles: ["color", "background-color", "font-size", "font-weight", "padding", "margin", "border-radius", "display"]
        .map((p) => `${p}: ${css.getPropertyValue(p)}`)
        .join("; "),
      page: location.pathname,
    };
  };

  const at = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return el && el !== host ? el : null;
  };
  const stop = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const listen = {
    pointermove: (e) => {
      target = at(e);
      refresh();
    },
    click: (e) => {
      stop(e);
      const el = at(e);
      if (!el || !e.isTrusted) return;
      lastId += 1;
      picked.set(lastId, el);
      send({ picked: describe(el) });
    },
    keydown: (e) => {
      if (e.key !== "Escape") return;
      stop(e);
      send({ cancelled: true });
    },
  };
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "touchstart", "touchend"]) {
    listen[type] = stop;
  }

  const turn = (next) => {
    if (next === on) return;
    on = next;
    target = null;
    for (const [type, handler] of Object.entries(listen)) {
      if (on) window.addEventListener(type, handler, { capture: true, passive: false });
      else window.removeEventListener(type, handler, { capture: true });
    }
    document.documentElement.style.cursor = on ? "crosshair" : "";
  };

  window.addEventListener("message", (e) => {
    const ask = e.source === window.parent ? e.data?.reynrPicker : null;
    if (!ask || typeof ask.on !== "boolean" || !Array.isArray(ask.marks)) return;
    if (ask.on || ask.marks.length > 0) build();
    turn(ask.on);
    shown = ask.marks;
    refresh();
  });
  window.addEventListener("scroll", refresh, { capture: true, passive: true });
  window.addEventListener("resize", refresh);
  window.addEventListener("load", () => {
    send({ ready: true });
    setInterval(() => shown.length > 0 && refresh(), 500);
  });
})();
