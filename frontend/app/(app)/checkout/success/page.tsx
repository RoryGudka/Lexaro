import CheckoutReturn from "@/_components/pro/CheckoutReturn";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Payment successful · Lexaro", robots: { index: false, follow: false } };

export default function Page() {
  return <CheckoutReturn success />;
}
