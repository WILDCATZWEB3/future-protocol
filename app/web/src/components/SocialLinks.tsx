import React from "react";

export const SOCIALS = {
  x: "https://x.com/futurelaunchxyz",
  telegram: "https://t.me/futureprotocols",
} as const;

export function XIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z" />
    </svg>
  );
}

export function TelegramIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M21.94 4.3 18.9 19.1c-.23 1.02-.83 1.27-1.69.79l-4.66-3.43-2.25 2.16c-.25.25-.46.46-.94.46l.33-4.75 8.64-7.8c.38-.33-.08-.52-.58-.18L6.07 13.7l-4.6-1.44c-1-.31-1.02-1 .21-1.48L20.64 3.5c.83-.3 1.56.19 1.3.8z" />
    </svg>
  );
}

const ITEMS = [
  { href: SOCIALS.x, label: "FUTURE Protocol on X", name: "X", Icon: XIcon },
  { href: SOCIALS.telegram, label: "FUTURE Protocol on Telegram", name: "Telegram", Icon: TelegramIcon },
];

/** Compact square icon buttons, styled like the navbar settings button. */
export function SocialIconLinks({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {ITEMS.map(({ href, label, Icon }) => (
        <a
          key={href}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          title={label}
          className="grid h-[38px] w-[38px] place-items-center rounded-[5px] border border-line text-slate transition hover:border-[#3a3f48] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60"
        >
          <Icon className="h-4 w-4" />
        </a>
      ))}
    </div>
  );
}

/** Labelled pill buttons, styled like the footer GitHub / API docs buttons. */
export function SocialButtonLinks({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-wrap gap-2.5 ${className}`}>
      {ITEMS.map(({ href, label, name, Icon }) => (
        <a
          key={href}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          className="btn-secondary btn-sm"
        >
          <Icon className="h-4 w-4" /> {name}
        </a>
      ))}
    </div>
  );
}

/** Labelled list links for the mobile menu. */
export function SocialMenuLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate">Community</p>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        {ITEMS.map(({ href, label, name, Icon }) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            onClick={onNavigate}
            className="btn-secondary btn-sm justify-center"
          >
            <Icon className="h-4 w-4" /> {name}
          </a>
        ))}
      </div>
    </div>
  );
}
