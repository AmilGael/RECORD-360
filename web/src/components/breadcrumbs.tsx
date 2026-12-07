import Link from "next/link";
import { ChevronRight } from "@/components/icons";

export type BreadcrumbItem = {
  label: string;
  href?: string;
};

type BreadcrumbsProps = {
  items: BreadcrumbItem[];
  ariaLabel: string;
};

export function Breadcrumbs({ items, ariaLabel }: BreadcrumbsProps) {
  return (
    <nav aria-label={ariaLabel} className="breadcrumbs">
      <ol className="breadcrumbs-list">
        {items.map((item, i) => {
          const isLast = i === items.length - 1;
          return (
            <li key={i} className="breadcrumbs-item">
              {i > 0 && (
                <span aria-hidden="true" className="breadcrumbs-sep">
                  <ChevronRight size={11} />
                </span>
              )}
              {isLast ? (
                <span className="breadcrumbs-current" aria-current="page">
                  {item.label}
                </span>
              ) : item.href ? (
                <Link href={item.href} className="breadcrumbs-link">
                  {item.label}
                </Link>
              ) : (
                <span className="breadcrumbs-link">{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
