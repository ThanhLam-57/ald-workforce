import Image from "next/image";

import mark from "./ald-mark.png";

/** Import tĩnh để logo nằm trong .next/static, Docker image không cần thư mục public. */
export function BrandMark({ size = 34 }: Readonly<{ size?: number }>) {
  return <Image alt="ALD Group" className="h-auto shrink-0" src={mark} unoptimized width={size} />;
}
