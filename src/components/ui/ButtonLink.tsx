import type { AnchorHTMLAttributes } from "react";
import Link from "next/link";
import { buttonClasses, type ButtonSize, type ButtonVariant } from "@/components/ui/Button";

export type ButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
};

/** The visual Button, rendered as a real anchor for navigation. */
export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <Link href={href} className={buttonClasses({ variant, size, className })} {...props}>
      {children}
    </Link>
  );
}

export default ButtonLink;
