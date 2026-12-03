"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "장부" },
  { href: "/categories", label: "항목" },
  { href: "/members", label: "구성원" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 px-2 text-sm" aria-label="메뉴">
      {links.map((link) => {
        const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`border-b-2 px-3 py-2 ${
              active ? "border-accent font-semibold text-fg" : "border-transparent text-muted"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
