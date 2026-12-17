import DictionaryApp from "@/_components/DictionaryApp";
import { Suspense } from "react";

export default function Page() {
  return (
    <Suspense>
      <DictionaryApp />
    </Suspense>
  );
}
