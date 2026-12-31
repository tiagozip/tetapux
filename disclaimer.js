(() => {
  const id = `disc-${Math.random().toString(36).slice(2, 10)}`;
  const root = document.createElement("div");
  root.className = `${id}-wrap`;
  root.innerHTML = `
    <a class="${id}" href="/tetapux/" title="Simulation only, click to return to Tetapux">
      <span class="${id}-tip" aria-hidden="true">Click to return to Tetapux index</span>
      <span class="${id}-text">Educational simulation only. Nothing is submitted.</span>
    </a>
    <style>
      .${id}-wrap {
        position: fixed;
        right: 12px;
        bottom: 0;
        z-index: 2147483647;
        pointer-events: none;
        font-family: ui-sans-serif, -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
      }

      .${id} {
        position: relative;
        display: inline-flex;
        flex-direction: column;
        align-items: flex-end;
        max-width: 248px;
        padding: 6px 10px;
        border-top-left-radius: 8px;
        border-top-right-radius: 8px;
        border: 1px solid rgba(0, 0, 0, 0.12);
        border-bottom: none;
        background-color: rgba(255, 255, 255, 0.78);
        color: #121212;
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        font-size: 11.5px;
        line-height: 1.35;
        text-align: right;
        text-decoration: none;
        pointer-events: auto;
        transform: translateY(16px);
        opacity: 0;
        transition:
          opacity 240ms ease-out,
          transform 240ms ease-out,
          background-color 200ms ease-out,
          border-color 200ms ease-out,
          color 200ms ease-out;
      }

      .${id}.${id}-visible {
        opacity: 0.82;
        transform: translateY(0);
      }

      .${id}.${id}-settled {
        opacity: 0.42;
        background-color: rgba(255, 255, 255, 0.35);
        border-color: rgba(0, 0, 0, 0.08);
      }

      .${id}.${id}-dark {
        background-color: rgba(18, 18, 18, 0.78);
        color: #f4f4f5;
        border-color: rgba(255, 255, 255, 0.16);
      }

      .${id}.${id}-dark.${id}-settled {
        background-color: rgba(18, 18, 18, 0.4);
        border-color: rgba(255, 255, 255, 0.1);
      }

      .${id}-tip {
        position: absolute;
        right: 0;
        bottom: calc(100% + 6px);
        white-space: nowrap;
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 11px;
        font-weight: 500;
        background: #121212;
        color: #ffffff;
        opacity: 0;
        transform: translateY(4px);
        pointer-events: none;
        transition: opacity 160ms ease-out, transform 160ms ease-out;
      }

      .${id}.${id}-dark .${id}-tip {
        background: #f4f4f5;
        color: #121212;
      }

      .${id}:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
        opacity: 0.96;
      }

      .${id}:focus-visible .${id}-tip {
        opacity: 1;
        transform: translateY(0);
      }

      @media (hover: hover) {
        .${id}:hover {
          opacity: 0.96;
          background-color: rgba(255, 255, 255, 0.92);
          border-color: rgba(0, 0, 0, 0.18);
        }

        .${id}.${id}-dark:hover {
          background-color: rgba(18, 18, 18, 0.92);
          border-color: rgba(255, 255, 255, 0.24);
        }

        .${id}:hover .${id}-tip {
          opacity: 1;
          transform: translateY(0);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .${id},
        .${id}-tip {
          transition: none;
          transform: none;
        }
      }
    </style>
  `;

  function parseRgba(colorStr) {
    if (!colorStr || colorStr === "transparent") return null;
    const match = colorStr.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/i);
    if (!match) return null;
    const alpha = match[4] === undefined ? 1 : Number(match[4]);
    if (Number.isNaN(alpha) || alpha <= 0.05) return null;
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: alpha,
    };
  }

  function isBackgroundDark() {
    const bodyColor = parseRgba(getComputedStyle(document.body).backgroundColor);
    const htmlColor = parseRgba(getComputedStyle(document.documentElement).backgroundColor);
    const rgb = bodyColor || htmlColor;
    if (!rgb) return false;
    const luminance = 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
    return luminance < 128;
  }

  function mount() {
    if (!document.body) return;
    document.body.appendChild(root);
    const badge = root.querySelector(`.${id}`);
    if (!badge) return;

    if (isBackgroundDark()) {
      badge.classList.add(`${id}-dark`);
    }

    requestAnimationFrame(() => {
      badge.classList.add(`${id}-visible`);
    });

    setTimeout(() => {
      badge.classList.add(`${id}-settled`);
    }, 3000);
  }

  if (document.body) {
    mount();
  } else {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  }
})();