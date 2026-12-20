import { useEffect, useRef, type ReactNode } from "react";

const paths = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  right: "m9 5 7 7-7 7",
  close: "M6 6l12 12M6 18 18 6",
  check: "m4 12 5 5L20 6",
  help: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9.3 9a2.8 2.8 0 1 1 4 2.5c-1 .5-1.3 1-1.3 2M12 17h.01",
  shield: "M12 2c-3 2-6 3-9 3 0 9 1 13 9 17 8-4 9-8 9-17-3 0-6-1-9-3Zm-4 10 3 3 5-6",
  clock: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 6v6l4 2",
  list: "M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 2h6l1 4H8l1-4ZM8 11h8m-8 5h6",
  lock: "M7 10V7a5 5 0 1 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14v3",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21c0-8 16-8 16 0",
  female: "M18.5 8.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M12 15v7m-3-3.5h6",
  male: "M16 14a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-1.5-4.5L21 3m-6 0h6v6",
  lose: "m3 6 7 7 4-4 7 8m-6 0h6v-6",
  maintain: "M3 9h18M3 15h18",
  gain: "m3 18 7-7 4 4 7-8m-6 0h6v6",
  goal: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0Zm-5 0a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM12 12h.01",
  pulse: "M1 12h5l4-9 4 18 4-9h5",
  refresh: "M4 10a8 8 0 1 1 1 7m-1-7V4m0 6h6",
  leaf: "M5 19C-1 5 16 6 21 2c2 15-5 20-13 17M3 22 15 10",
  chart: "M3 3v17h18M7 15l5-6 3 3 6-8",
  calendar:
    "M7 2v5m10-5v5M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <svg aria-hidden="true" width="42" height="40" viewBox="0 0 44 40" fill="none">
        <path
          d="M22 38C10 32 2 24 2 14 2 4 14 0 21 9c4 5 4 12 2 18-3-9-8-12-13-14 5 6 8 14 12 25Z"
          fill="#0b795c"
        />
        <path d="M25 34C24 18 30 8 43 7c0 14-6 22-18 27Z" fill="#69b58a" />
        <circle cx="27.6" cy="5" r="4" fill="#f39c54" />
      </svg>
      <span>健康测评</span>
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div className="dialog-inner">
        <button className="icon-btn close" aria-label="关闭" disabled={busy} onClick={close}>
          <Icon name="close" />
        </button>
        <h2 id="dialog-title">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
