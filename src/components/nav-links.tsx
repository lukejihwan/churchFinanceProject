"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TREASURER_LINKS = [
  { href: "/", label: "장부" },
  { href: "/claims", label: "청구" },
  { href: "/categories", label: "항목" },
  { href: "/members", label: "구성원" },
  { href: "/stats", label: "통계" },
];
const MEMBER_LINKS = [{ href: "/claims", label: "청구" }];

export function NavLinks({ treasurer }: { treasurer: boolean }) {
  const links = treasurer ? TREASURER_LINKS : MEMBER_LINKS;
  const pathname = usePathname();
  return (
    <nav className="flex gap-0 px-1 text-sm sm:gap-1 sm:px-2" aria-label="메뉴">
      {links.map((link) => {
        const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`border-b-2 px-2.5 py-2 sm:px-3 ${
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
