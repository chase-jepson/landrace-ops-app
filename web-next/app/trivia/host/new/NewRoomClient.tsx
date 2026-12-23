"use client";

import { useRouter } from "next/navigation";
import { CreateRoomForm } from "@/components/trivia/CreateRoomForm";

export function NewRoomClient() {
  const router = useRouter();
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-12">
      <CreateRoomForm
        onCreated={(code) => {
          router.push(`/trivia/host/${code}`);
        }}
      />
    </main>
  );
}
